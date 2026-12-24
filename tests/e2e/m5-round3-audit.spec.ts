import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

const SHOTS_DIR =
  process.env.M5_R3_SHOTS_DIR ??
  '/Users/jove/.gemini/antigravity/brain/c419b30a-b29a-4ada-ac83-eaaee361a2a8/scratch/m5-round3-screenshots';
mkdirSync(SHOTS_DIR, { recursive: true });
const shot = (name: string) => join(SHOTS_DIR, name);

const ADMIN = { username: 'admin', password: 'secret123' };

function makePng(width: number, height: number): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const typeBuf = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crc]);
  };
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[rowStart + 1 + x * 3] = (x * 7 + y * 3) & 0xff;
      raw[rowStart + 2 + x * 3] = 96;
      raw[rowStart + 3 + x * 3] = 190;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function loginAs(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

interface ControlFinding {
  page: string;
  viewport: string;
  desc: string;
  cls: string;
  height: number;
  expected: number;
}

const allFindings: ControlFinding[] = [];
const allMeasurements: Array<{ page: string; viewport: string; total: number; ok: number; off: number }> = [];

async function auditControls36(page: Page, pageLabel: string, viewport: string, scope = 'body'): Promise<ControlFinding[]> {
  const result = await page.evaluate((sel) => {
    const root = document.querySelector(sel) ?? document.body;
    const targets = new Set<HTMLElement>();
    const query = [
      'button.btn',
      'a.btn',
      'input.input',
      'select.select',
      '.r-select-trigger',
      '.search-box',
      '.hero-search',
      '.seg-filter',
      '.mast-icon-btn',
      '.mast-basket-btn',
      '.mast-account',
      '.tool-icon-btn',
      '.layout-switch button',
      '.layout-switch',
    ].join(',');
    root.querySelectorAll<HTMLElement>(query).forEach((el) => {
      // Skip explicit xs micro buttons and nested search input inside .search-box / .hero-search
      if (el.classList.contains('btn-xs')) return;
      if (el.tagName === 'INPUT' && el.closest('.search-box, .hero-search')) return;
      // Skip hidden inputs / elements
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) return;
      if (el.getAttribute('aria-hidden') === 'true') return;
      targets.add(el);
    });
    const rows: Array<{ desc: string; cls: string; h: number; w: number }> = [];
    for (const el of targets) {
      const r = el.getBoundingClientRect();
      const text = (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent || el.tagName)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 28);
      rows.push({
        desc: `${el.tagName.toLowerCase()}[${text}]`,
        cls: (el.className && typeof el.className === 'string' ? el.className : '').trim().slice(0, 60),
        h: Number(r.height.toFixed(2)),
        w: Number(r.width.toFixed(2)),
      });
    }
    return rows;
  }, scope);

  const off: ControlFinding[] = [];
  for (const row of result) {
    if (Math.abs(row.h - 36) > 0.5) {
      off.push({ page: pageLabel, viewport, desc: row.desc, cls: row.cls, height: row.h, expected: 36 });
    }
  }
  allMeasurements.push({
    page: pageLabel,
    viewport,
    total: result.length,
    ok: result.length - off.length,
    off: off.length,
  });
  allFindings.push(...off);
  console.log(`[M05-UI-01] ${pageLabel} @ ${viewport}: total=${result.length}, 36px=${result.length - off.length}, off=${off.length}`);
  for (const f of off) {
    console.log(`  [OFF] ${f.desc} class="${f.cls}" height=${f.height}px`);
  }
  return off;
}

async function auditRowAlignment(page: Page, label: string, containerSel: string, itemSel: string): Promise<void> {
  const rows = await page.evaluate(
    ({ cSel, iSel }) => {
      const container = document.querySelector(cSel);
      if (!container) return [];
      const els = Array.from(container.querySelectorAll<HTMLElement>(iSel)).filter((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      });
      // Group items sharing approximate vertical center (same row)
      const groups: Array<Array<{ txt: string; top: number; bottom: number; h: number }>> = [];
      for (const el of els) {
        const r = el.getBoundingClientRect();
        const cy = (r.top + r.bottom) / 2;
        const txt = (el.getAttribute('aria-label') || el.textContent || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 20);
        const hit = groups.find((g) => Math.abs(((g[0]!.top + g[0]!.bottom) / 2) - cy) < 12);
        if (hit) hit.push({ txt, top: Number(r.top.toFixed(1)), bottom: Number(r.bottom.toFixed(1)), h: Number(r.height.toFixed(1)) });
        else groups.push([{ txt, top: Number(r.top.toFixed(1)), bottom: Number(r.bottom.toFixed(1)), h: Number(r.height.toFixed(1)) }]);
      }
      return groups.map((g) => {
        const minTop = Math.min(...g.map((x) => x.top));
        const maxTop = Math.max(...g.map((x) => x.top));
        const minBot = Math.min(...g.map((x) => x.bottom));
        const maxBot = Math.max(...g.map((x) => x.bottom));
        return {
          items: g.map((x) => `${x.txt}(${x.h})`).join(', '),
          topDelta: Number((maxTop - minTop).toFixed(2)),
          bottomDelta: Number((maxBot - minBot).toFixed(2)),
        };
      });
    },
    { cSel: containerSel, iSel: itemSel },
  );
  for (const row of rows) {
    console.log(`[ALIGN] ${label}: topΔ=${row.topDelta}px botΔ=${row.bottomDelta}px | ${row.items}`);
  }
}

test('R3-01 全站 36px 控件高度与同排对齐实测 + 交互态校验（M05-UI-01）', async ({ page }) => {
  // /login light + dark + error
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await expect(page.getByLabel('登录名')).toBeVisible();
  await auditControls36(page, '/login', '1440x900');
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill('wrong');
  const pwInput = page.getByLabel('密码');
  const hDefault = await pwInput.evaluate((el) => el.getBoundingClientRect().height);
  await pwInput.hover();
  const hHover = await pwInput.evaluate((el) => el.getBoundingClientRect().height);
  await pwInput.focus();
  const hFocus = await pwInput.evaluate((el) => el.getBoundingClientRect().height);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  const hError = await pwInput.evaluate((el) => el.getBoundingClientRect().height);
  console.log(`[STATES] login password input: default=${hDefault} hover=${hHover} focus=${hFocus} error=${hError}`);
  await auditControls36(page, '/login(error)', '1440x900');

  await page.setViewportSize({ width: 390, height: 844 });
  await auditControls36(page, '/login', '390x844');

  // Login and lookup seeded projects
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);

  const projectsRes = await page.request.get('/api/projects');
  expect(projectsRes.status()).toBe(200);
  const projectsData = (await projectsRes.json()) as { projects: Array<{ id: string; name: string; releaseCount: number }> };
  const pubProj = projectsData.projects.find((p) => p.releaseCount > 0) ?? projectsData.projects[0]!;
  const draftProj = projectsData.projects.find((p) => p.releaseCount === 0) ?? projectsData.projects[0]!;

  // /home 1440 & 390
  await auditControls36(page, '/home', '1440x900');
  await page.screenshot({ path: shot('r3-home-1440.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await auditControls36(page, '/home', '390x844');
  await page.screenshot({ path: shot('r3-home-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  // /projects
  await page.goto('/projects');
  await page.waitForTimeout(250);
  await auditControls36(page, '/projects', '1440x900');

  // /use/:id 1440 & 390 + interactive search/dropdown states
  await page.goto(`/use/${pubProj.id}`);
  await expect(page.locator('.specimen-tile').first()).toBeVisible();
  await auditControls36(page, '/use/:id', '1440x900');
  await auditRowAlignment(page, '/use .collection-tools 1440', '.collection-tools', '.search-box, .r-select-trigger, button.btn');
  await page.screenshot({ path: shot('r3-usage-1440.png') });

  // Interactive dropdown open/close height stability
  const sizeSel = page.locator('.collection-tools .r-select-trigger');
  const selBefore = await sizeSel.evaluate((el) => el.getBoundingClientRect().height);
  await sizeSel.click();
  await expect(page.getByRole('listbox')).toBeVisible();
  const selOpen = await sizeSel.evaluate((el) => el.getBoundingClientRect().height);
  await page.keyboard.press('Escape');
  const selAfter = await sizeSel.evaluate((el) => el.getBoundingClientRect().height);
  console.log(`[STATES] size RSelect: before=${selBefore} open=${selOpen} after=${selAfter}`);

  // Input & clear search height stability
  const searchBox = page.locator('.collection-tools .search-box');
  const sBefore = await searchBox.evaluate((el) => el.getBoundingClientRect().height);
  await searchBox.locator('input').fill('glyph');
  const sFilled = await searchBox.evaluate((el) => el.getBoundingClientRect().height);
  await searchBox.locator('button').click();
  const sCleared = await searchBox.evaluate((el) => el.getBoundingClientRect().height);
  console.log(`[STATES] search-box: before=${sBefore} filled=${sFilled} cleared=${sCleared}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await auditControls36(page, '/use/:id', '390x844');
  await page.screenshot({ path: shot('r3-usage-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  // Basket drawer 1440
  await page.getByTestId('basket-trigger').click();
  await expect(page.getByTestId('icon-basket-drawer')).toBeVisible();
  await page.waitForTimeout(350);
  await auditControls36(page, 'IconBasketDrawer', '1440x900', '[data-testid="icon-basket-drawer"]');
  await page.keyboard.press('Escape');

  // Workbench draft 1440 & 390 + AI Studio 1440 & 390
  await page.goto(`/workbench/${draftProj.id}/draft`);
  await expect(page.locator('.specimen-tile').first()).toBeVisible();
  await auditControls36(page, '/workbench/draft', '1440x900');
  await auditRowAlignment(page, '/wb .collection-tools 1440', '.collection-tools', '.search-box, .r-select-trigger, button.btn');

  // AI Studio (if enabled)
  const aiBtn = page.getByTestId('wb-ai-create-btn');
  if (await aiBtn.isVisible().catch(() => false)) {
    await aiBtn.click();
    await expect(page.getByTestId('wb-creator-back-btn')).toBeVisible();
    await page.waitForTimeout(200);
    await auditControls36(page, 'AiStudio', '1440x900');
    const aiOtherHeights = await page.evaluate(() => {
      const sels = ['.studio button', '.studio input', '.studio .r-select-trigger', '.composer button', '.composer .r-select-trigger'];
      const seen = new Set<HTMLElement>();
      const out: string[] = [];
      for (const s of sels) {
        document.querySelectorAll<HTMLElement>(s).forEach((el) => {
          if (seen.has(el)) return;
          seen.add(el);
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          const lbl = (el.getAttribute('aria-label') || el.textContent || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 20);
          if (Math.abs(r.height - 36) > 0.5) out.push(`${el.tagName}[${lbl}](${r.height.toFixed(1)}px)`);
        });
      }
      return out;
    });
    console.log('[M05-UI-01 AiStudio extra @1440]', aiOtherHeights.join(', ') || 'ALL 36px');
    await page.screenshot({ path: shot('r3-ai-studio-1440.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await auditControls36(page, 'AiStudio', '390x844');
    await page.screenshot({ path: shot('r3-ai-studio-390.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('wb-creator-back-btn').click();
  }

  // Admin 4 tabs 1440 & 390
  await page.goto('/admin?tab=members');
  await expect(page.getByTestId('admin-add-member-btn')).toBeVisible();
  await auditControls36(page, '/admin?tab=members', '1440x900');
  await auditRowAlignment(page, '/admin .members-toolbar', '.members-toolbar', '.search-box, .seg-filter, button.btn');
  await page.setViewportSize({ width: 390, height: 844 });
  await auditControls36(page, '/admin?tab=members', '390x844');
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByTestId('admin-tab-backup').click();
  await page.waitForTimeout(200);
  await auditControls36(page, '/admin?tab=backup', '1440x900');
  await page.getByTestId('admin-tab-offline-sync').click();
  await page.waitForTimeout(200);
  await auditControls36(page, '/admin?tab=offline-sync', '1440x900');
  await page.getByTestId('admin-tab-ai').click();
  await page.waitForTimeout(200);
  await auditControls36(page, '/admin?tab=ai', '1440x900');

  // Profile 4 tabs 1440
  await page.goto('/profile');
  await auditControls36(page, '/profile(info)', '1440x900');
  await page.getByTestId('profile-tab-devices').click();
  await auditControls36(page, '/profile(devices)', '1440x900');
  await page.getByTestId('profile-tab-password').click();
  await auditControls36(page, '/profile(password)', '1440x900');
  await page.getByTestId('profile-tab-tokens').click();
  await auditControls36(page, '/profile(tokens)', '1440x900');

  console.log('[M05-UI-01 SUMMARY]', JSON.stringify(allMeasurements));
});

test('R3-02 平台管理去重标题、成员头像展示与降级', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page);

  // Upload avatar for admin first & check concise toast ('头像已更新' without bytes!)
  await page.goto('/profile');
  const pngBuf = makePng(240, 240);
  await page.getByTestId('profile-avatar-input').setInputFiles({
    name: 'admin-avatar.png',
    mimeType: 'image/png',
    buffer: pngBuf,
  });
  const cropDialog = page.getByRole('dialog', { name: '裁剪头像' });
  await expect(cropDialog).toBeVisible();
  await cropDialog.getByTestId('avatar-crop-confirm').click();
  await expect(cropDialog).toBeHidden({ timeout: 10000 });
  const toastEl = page.locator('.toast').first();
  await expect(toastEl).toContainText('头像已更新');
  const toastText = (await toastEl.textContent()) ?? '';
  console.log('[R3-02] avatar toast text:', JSON.stringify(toastText.trim()));
  expect(toastText).not.toContain('字节');

  // Check /admin 4 tabs have NO duplicate <h2> matching nav labels
  await page.goto('/admin?tab=members');
  await expect(page.getByTestId('admin-add-member-btn')).toBeVisible();
  const tabChecks = [
    { tab: 'members', dupText: '成员账号', shotName: 'r3-admin-members-avatar-1440.png' },
    { tab: 'backup', dupText: '备份与恢复', shotName: 'r3-admin-backup-1440.png' },
    { tab: 'offline-sync', dupText: '离线同步', shotName: 'r3-admin-sync-1440.png' },
    { tab: 'ai', dupText: 'AI 服务', shotName: 'r3-admin-ai-1440.png' },
  ];
  for (const item of tabChecks) {
    if (item.tab !== 'members') {
      await page.getByTestId(`admin-tab-${item.tab}`).click();
      await page.waitForTimeout(200);
    }
    const h2Texts = await page.locator('.admin-pane h2, .ai-admin h2').allTextContents();
    console.log(`[R3-02] /admin?tab=${item.tab} h2:`, JSON.stringify(h2Texts));
    expect(h2Texts.filter((t) => t.trim() === item.dupText || t.trim() === 'AI 图标服务')).toHaveLength(0);
    await page.screenshot({ path: shot(item.shotName) });
  }

  // Members table avatar renders real <img> + keeps displayName & @admin
  await page.getByTestId('admin-tab-members').click();
  const adminRow = page.locator('tbody tr', { hasText: '@admin' });
  await expect(adminRow).toContainText('管理员');
  await expect(adminRow).toContainText('@admin');
  const avatarImg = adminRow.locator('img').first();
  await expect(avatarImg).toBeVisible();
  await expect.poll(() => avatarImg.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);

  // Mobile 390 member card avatar + displayName + @admin
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: shot('r3-admin-members-avatar-390.png') });
  const mobileCardImg = page.locator('.adm-card', { hasText: '@admin' }).locator('img').first();
  await expect(mobileCardImg).toBeVisible();

  // Broken avatar URL fallback to initial avatar
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/avatars/**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.reload();
  await expect(page.getByTestId('admin-add-member-btn')).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: '@admin' }).locator('img')).toHaveCount(0);
  await page.unroute('**/api/avatars/**');
});

test('R3-03 访问令牌「名称」更名、安全复制与 ManualCopyModal 加固', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page);
  await page.goto('/profile?tab=tokens');
  await expect(page.getByTestId('profile-mcp-tokens')).toBeVisible();
  const bodyText = await page.locator('.profile-pane').innerText();
  expect(bodyText).not.toContain('备注名');
  await expect(page.getByLabel('名称')).toBeVisible();
  await page.screenshot({ path: shot('r3-profile-tokens-1440.png') });

  // Empty submit validation mentions '名称'
  await page.getByRole('button', { name: '创建令牌' }).click();
  await expect(page.locator('.profile-pane')).toContainText(/名称/);

  // Force clipboard API missing -> test ephemeral textarea copy leaves NO textarea in DOM!
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const orig = document.execCommand?.bind(document);
    (window as unknown as Record<string, unknown>).__execCopyCalled = false;
    document.execCommand = (cmd: string, ...args: unknown[]) => {
      if (cmd === 'copy') {
        (window as unknown as Record<string, unknown>).__execCopyCalled = true;
        return true;
      }
      return orig ? orig(cmd, ...(args as [boolean?, string?])) : false;
    };
  });

  await page.getByLabel('名称').fill(`R3-安全复制验证-${Date.now()}`);
  await page.getByRole('button', { name: '创建令牌' }).click();
  const createdModal = page.getByRole('dialog', { name: '只读访问令牌已创建' });
  await expect(createdModal).toBeVisible();
  const createdPlainToken = ((await createdModal.locator('.pf-secret-code').textContent()) ?? '').trim();
  expect(createdPlainToken.length).toBeGreaterThan(10);
  await page.waitForTimeout(250);
  await page.screenshot({ path: shot('r3-token-created-1440.png') });
  await createdModal.getByRole('button', { name: '复制令牌' }).click();
  await expect(createdModal.getByRole('button', { name: '已复制令牌' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__execCopyCalled)).toBe(true);
  expect(await page.locator('textarea[aria-hidden="true"]').count()).toBe(0);

  // Now force execCommand copy to return false -> ManualCopyModal opens hardened & Esc closes ONLY top modal
  await page.evaluate(() => {
    document.execCommand = () => false;
  });
  await createdModal.getByRole('button', { name: '已复制令牌' }).click();
  const manualModal = page.getByRole('dialog', { name: '访问令牌', exact: true });
  await expect(manualModal).toBeVisible();
  const manualTextarea = manualModal.locator('textarea');
  await expect(manualTextarea).toHaveAttribute('autocomplete', 'off');
  await expect(manualTextarea).toHaveAttribute('autocapitalize', 'off');
  await expect(manualTextarea).toHaveAttribute('autocorrect', 'off');
  await expect(manualTextarea).toHaveAttribute('spellcheck', 'false');
  await page.waitForTimeout(250);
  await page.screenshot({ path: shot('r3-manual-copy-1440.png') });

  // 1st Esc closes ManualCopyModal ONLY; underlying closable=false modal stays open & body keeps no-scroll
  await page.keyboard.press('Escape');
  await expect(manualModal).toBeHidden();
  await expect(createdModal).toBeVisible();
  expect(await page.evaluate(() => document.body.classList.contains('no-scroll'))).toBe(true);

  // 2nd Esc is blocked by closable=false underlying modal
  await page.keyboard.press('Escape');
  await expect(createdModal).toBeVisible();
  expect(await page.evaluate(() => document.body.classList.contains('no-scroll'))).toBe(true);

  // Confirm saved clears plaintext and releases no-scroll
  await createdModal.getByTestId('token-saved-confirm-btn').click();
  await expect(createdModal).toBeHidden();
  await expect(page.locator('body')).not.toContainText(createdPlainToken);
  expect(await page.evaluate(() => document.body.classList.contains('no-scroll'))).toBe(false);
});

test('R3-04 版本管理数量展示优化、Google SVG 滤镜兼容与四项导入弹窗收口', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page);

  const projectsRes = await page.request.get('/api/projects');
  const projectsData = (await projectsRes.json()) as { projects: Array<{ id: string; name: string; releaseCount: number }> };
  const pubProj = projectsData.projects.find((p) => p.releaseCount > 0)!;
  const draftProj = projectsData.projects.find((p) => p.releaseCount === 0) ?? pubProj;

  // Versions tab structured counts
  await page.goto(`/workbench/${pubProj.id}/versions`);
  await expect(page.locator('.subtab-count').nth(1)).toBeVisible();
  await expect(page.locator('.rail-count')).toBeVisible();
  await expect(page.locator('body')).toContainText(/字体\s*\d+\s*·\s*纯 SVG\s*\d+/);
  await page.screenshot({ path: shot('r3-versions-1440.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: shot('r3-versions-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  // Google-style SVG with <filter> and xlink:href="#g0" accepted; <feImage> rejected!
  await page.goto(`/workbench/${draftProj.id}/draft`);
  await expect(page.getByTestId('wb-add-icon-btn')).toBeVisible();
  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(0).click();
  const svgDialog = page.getByRole('dialog', { name: '导入 SVG' });
  await expect(svgDialog).toBeVisible();
  await page.waitForTimeout(350);
  await auditControls36(page, 'ImportSvgModal(settled)', '1440x900', '[role="dialog"]');
  await svgDialog.getByRole('tab', { name: '粘贴 SVG 源码' }).click();
  const googleSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
    '<defs><filter id="f1"><feFlood flood-opacity="0" result="bg"/><feGaussianBlur stdDeviation="0.4"/><feBlend in="SourceGraphic" in2="bg"/></filter>' +
    '<linearGradient id="g0"><stop offset="0" stop-color="#4285f4"/></linearGradient>' +
    '<linearGradient id="g1" xlink:href="#g0"/></defs>' +
    '<g filter="url(#f1)"><path d="M3 3h18v18H3z" fill="url(#g1)"/></g></svg>';
  await svgDialog.locator('textarea').fill(googleSvg);
  await svgDialog.getByRole('button', { name: '校验并预览' }).click();
  await expect(svgDialog).not.toContainText(/UNSAFE_SVG_CONTENT|不安全|外部资源/);
  await page.waitForTimeout(250);
  await page.screenshot({ path: shot('r3-import-svg-filter-1440.png') });

  // <feImage> external resource MUST still be rejected!
  await svgDialog.locator('textarea').fill(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><filter id="f"><feImage href="https://example.com/evil.png"/></filter></defs><path d="M3 3h18v18H3z"/></svg>',
  );
  await svgDialog.getByRole('button', { name: '校验并预览' }).click();
  await expect(svgDialog).toContainText(/不安全|外部资源|不允许/);
  await svgDialog.getByRole('button', { name: '取消' }).click();

  // CustomLibraryModal drag/drop styling + 36px audit
  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(3).click();
  const customDialog = page.getByRole('dialog', { name: '自定义图库' });
  await expect(customDialog).toBeVisible();
  await page.getByTestId('custom-tab-zip').click();
  await auditControls36(page, 'CustomLibraryModal', '1440x900', '[role="dialog"]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: shot('r3-custom-lib-zip-1440.png') });
  await customDialog.getByRole('button', { name: '取消' }).click();

  // ExternalLibraryModal 1440 & 390 + CrossProjectImportModal 1440 36px audit
  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(1).click();
  const extDialog = page.getByRole('dialog', { name: '外部图库' });
  await expect(extDialog).toBeVisible();
  await expect(extDialog.locator('.ext-tile').first()).toBeVisible({ timeout: 8000 });
  await auditControls36(page, 'ExternalLibraryModal', '1440x900', '[role="dialog"]');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  await auditControls36(page, 'ExternalLibraryModal', '390x844', '[role="dialog"]');
  await page.screenshot({ path: shot('r3-external-lib-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await extDialog.getByRole('button', { name: '关闭' }).first().click();

  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(2).click();
  const crossDialog = page.getByRole('dialog', { name: '从其他项目导入' });
  await expect(crossDialog).toBeVisible();
  await page.waitForTimeout(350);
  await auditControls36(page, 'CrossProjectImportModal(settled)', '1440x900', '[role="dialog"]');
  await crossDialog.getByRole('button', { name: '取消' }).click();
});
