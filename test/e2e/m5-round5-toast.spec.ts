import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

const SHOTS_DIR =
  process.env.M5_R5_SHOTS_DIR ??
  '/Users/jove/.gemini/antigravity/brain/c419b30a-b29a-4ada-ac83-eaaee361a2a8/scratch/m5-round5-screenshots';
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
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[y * (width * 3 + 1) + 1 + x * 3] = 60;
      raw[y * (width * 3 + 1) + 2 + x * 3] = 110;
      raw[y * (width * 3 + 1) + 3 + x * 3] = 200;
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
  await page.getByLabel('账号').fill(ADMIN.username);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

interface ToastMeasure {
  viewportW: number;
  viewportH: number;
  toastRect: { top: number; bottom: number; left: number; right: number; height: number; width: number };
  cssTop: string;
  bottomGap: number;
  rightGap: number;
  overlaps: Array<{ selector: string; rect: { top: number; bottom: number; left: number; right: number } }>;
}

async function measureToast(page: Page, label: string, obstacleSelectors: string[]): Promise<ToastMeasure> {
  await expect(page.locator('.toast-stack .toast').first()).toBeVisible();
  await page.waitForTimeout(450);
  const m = await page.evaluate((sels) => {
    const stack = document.querySelector<HTMLElement>('.toast-stack')!;
    const cs = getComputedStyle(stack);
    const tr = stack.getBoundingClientRect();
    const overlaps: Array<{ selector: string; rect: { top: number; bottom: number; left: number; right: number } }> = [];
    for (const sel of sels) {
      document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        const hOverlap = tr.right > r.left && tr.left < r.right;
        const vOverlap = tr.bottom > r.top && tr.top < r.bottom;
        if (hOverlap && vOverlap) {
          overlaps.push({
            selector: sel,
            rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) },
          });
        }
      });
    }
    return {
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      toastRect: {
        top: Math.round(tr.top),
        bottom: Math.round(tr.bottom),
        left: Math.round(tr.left),
        right: Math.round(tr.right),
        height: Math.round(tr.height),
        width: Math.round(tr.width),
      },
      cssTop: cs.top,
      bottomGap: Math.round(window.innerHeight - tr.bottom),
      rightGap: Math.round(window.innerWidth - tr.right),
      overlaps,
    };
  }, obstacleSelectors);
  console.log(`[TOAST] ${label}:`, JSON.stringify(m));
  // Must stay bottom-right (lower half of viewport, not pinned to top)
  expect(m.bottomGap).toBeGreaterThanOrEqual(18);
  expect(m.bottomGap).toBeLessThanOrEqual(Math.ceil(m.viewportH * 0.4) + 2);
  expect(m.rightGap).toBeLessThanOrEqual(24);
  expect(m.toastRect.top).toBeGreaterThan(m.viewportH * 0.35);
  expect(m.overlaps).toHaveLength(0);
  return m;
}

test('R5-01 全站 Toast 固定右下角且动态避让底部工具栏（普通页/多选/图标篮/弹窗/AI工作区）', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page);

  const projectsRes = await page.request.get('/api/projects');
  const projectsData = (await projectsRes.json()) as { projects: Array<{ id: string; releaseCount: number }> };
  const pubProj = projectsData.projects.find((p) => p.releaseCount > 0) ?? projectsData.projects[0]!;
  const draftProj = projectsData.projects.find((p) => p.releaseCount === 0) ?? pubProj;

  // 1. Plain page (/home) desktop: bottom-right ~20px
  const homeMeasure = await measureToast(page, '/home 1440', []);
  expect(homeMeasure.bottomGap).toBeLessThanOrEqual(24);
  await page.screenshot({ path: shot('r5-toast-home-1440.png') });

  // 2. SelectionDock multi-select (/use/:id) desktop 1440 & mobile 390
  await page.goto(`/use/${pubProj.id}`);
  await expect(page.locator('.specimen-tile').first()).toBeVisible();
  await page.getByRole('button', { name: '多选' }).click();
  await page.locator('[data-icon-slug="glyph-2"] .specimen-tile').click();
  await expect(page.locator('.selection-dock.dock')).toBeVisible();
  // Copy/basket action inside SelectionDock triggers real toast while dock is visible
  await page.locator('.selection-dock.dock').getByRole('button', { name: /加入图标篮|导出/ }).first().click();
  await measureToast(page, 'SelectionDock 1440', ['.selection-dock.dock']);
  await page.screenshot({ path: shot('r5-toast-dock-1440.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  if (!(await page.locator('.selection-dock.dock').isVisible().catch(() => false))) {
    await page.getByRole('button', { name: '多选' }).click().catch(() => {});
    await page.locator('[data-icon-slug="glyph-3"] .specimen-tile').click();
  }
  await page.locator('.selection-dock.dock').getByRole('button', { name: /加入图标篮/ }).first().click();
  await measureToast(page, 'SelectionDock 390', ['.selection-dock.dock']);
  await page.screenshot({ path: shot('r5-toast-dock-390.png') });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });

  // 3. IconBasketDrawer desktop 1440 (select icon inside drawer so .basket-foot is rendered while toast is visible!)
  await page.getByTestId('basket-trigger').click();
  const drawer = page.getByTestId('icon-basket-drawer');
  await expect(drawer).toBeVisible();
  await drawer.locator('.basket-tile, .basket-item button, .basket-grid button').first().click();
  await expect(drawer.locator('.basket-foot').first()).toBeVisible();
  await measureToast(page, 'IconBasketDrawer 1440', ['.basket-drawer .basket-foot']);
  await page.screenshot({ path: shot('r5-toast-basket-1440.png') });
  await page.keyboard.press('Escape');

  // 4. ExternalLibraryModal desktop 1440 & mobile 390 (bottom-right above .modal-foot, NOT top!)
  await page.goto(`/workbench/${draftProj.id}/draft`);
  await expect(page.getByTestId('wb-add-icon-btn')).toBeVisible();
  // Trigger a real toast by importing a local custom JSON lib, then open ExternalLibraryModal right away
  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(3).click();
  const customDialog = page.getByRole('dialog', { name: '自定义图库' });
  await expect(customDialog).toBeVisible();
  await page.getByTestId('custom-tab-json').click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'r5-toast-lib.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        name: `R5提示库${Date.now()}`,
        author: 'Tester',
        license: 'MIT',
        icons: [{ key: 'r5-dot', displayName: '圆点', body: '<circle cx="12" cy="12" r="8"/>', width: 24, height: 24 }],
      }),
    ),
  });
  await page.getByTestId('custom-lib-submit').click();
  await expect(customDialog).toBeHidden();
  await expect(page.locator('.toast-stack .toast').first()).toBeVisible();

  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(1).click();
  const extDialog = page.getByRole('dialog', { name: '外部图库' });
  await expect(extDialog).toBeVisible();
  await expect(extDialog.locator('.ext-tile').first()).toBeVisible({ timeout: 8000 });
  await measureToast(page, 'ExternalLibraryModal 1440', ['.modal-mask .modal-foot']);
  await page.screenshot({ path: shot('r5-toast-ext-modal-1440.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await measureToast(page, 'ExternalLibraryModal 390', ['.modal-mask .modal-foot']);
  await page.screenshot({ path: shot('r5-toast-ext-modal-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await extDialog.getByRole('button', { name: '关闭' }).first().click();

  // 5. AvatarCropModal desktop 1440 (invalid SVG triggers toast right before opening valid PNG crop modal!)
  await page.goto('/profile');
  await page.getByTestId('profile-avatar-input').setInputFiles({
    name: 'bad.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  });
  await expect(page.locator('.toast-stack .toast').first()).toBeVisible();
  await page.getByTestId('profile-avatar-input').setInputFiles({
    name: 'ok.png',
    mimeType: 'image/png',
    buffer: makePng(240, 240),
  });
  const cropDialog = page.getByRole('dialog', { name: '裁剪头像' });
  await expect(cropDialog).toBeVisible();
  await measureToast(page, 'AvatarCropModal 1440', ['.modal-mask .modal-foot']);
  await page.screenshot({ path: shot('r5-toast-crop-modal-1440.png') });
  await cropDialog.getByRole('button', { name: '取消' }).click();

  // 6. AI Studio desktop 1440 & mobile 390: trigger real toast inside AI studio by copying/selecting or using custom error
  await page.goto(`/workbench/${draftProj.id}/draft`);
  const aiBtn = page.getByTestId('wb-ai-create-btn');
  await expect(aiBtn).toBeVisible();
  await aiBtn.click();
  await expect(page.getByTestId('wb-creator-back-btn')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/\bai-studio-active\b/);
  await page.getByLabel('图标描述').fill('测试提示');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  // Real toast appears in AI studio (e.g. failure notice if mock offline or completion toast if online)
  await page.waitForTimeout(1500);
  const hasToast = await page.locator('.toast-stack .toast').first().isVisible().catch(() => false);
  if (hasToast) {
    await measureToast(page, 'AiStudio 1440', ['.studio .samples', '.studio .pick-tools', '.studio .bottom']);
    await page.screenshot({ path: shot('r5-toast-ai-1440.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('ai-tab-talk').click();
    await measureToast(page, 'AiStudio 390', ['.studio .composer']);
    await page.screenshot({ path: shot('r5-toast-ai-390.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
  } else {
    // Check live CSS + trigger a real toast while staying inside AI Studio (switch palette is silent; verify via basket remove/empty toast or CSS)
    const aiCss = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.toast-stack')!;
      const cs = getComputedStyle(el);
      return { top: cs.top, bottom: cs.bottom, right: cs.right };
    });
    console.log('[TOAST] AiStudio CSS desktop:', JSON.stringify(aiCss));
    expect(aiCss.bottom).toBe('84px');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('ai-tab-talk').click();
    await page.waitForTimeout(200);
    const aiMobileCss = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.toast-stack')!;
      const cs = getComputedStyle(el);
      return { top: cs.top, bottom: cs.bottom, right: cs.right };
    });
    console.log('[TOAST] AiStudio CSS mobile:', JSON.stringify(aiMobileCss));
    expect(parseFloat(aiMobileCss.bottom)).toBeGreaterThanOrEqual(120);
  }
});
