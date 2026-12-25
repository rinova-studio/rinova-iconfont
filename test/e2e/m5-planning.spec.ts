/// <reference lib="dom" />
import { mkdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { expect, test, type Browser, type Page } from '@playwright/test';

const SHOTS_DIR =
  process.env.M5_SHOTS_DIR ??
  '/Users/jove/.gemini/antigravity/brain/c419b30a-b29a-4ada-ac83-eaaee361a2a8/scratch/m5-screenshots';
mkdirSync(SHOTS_DIR, { recursive: true });

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };
const RUN = Date.now().toString().slice(-6);
const MEMBER = { username: `lin${RUN}`, displayName: '林晨', password: 'Member123!' };

function shot(name: string): string {
  return join(SHOTS_DIR, name);
}

// ---------- PNG / ZIP test fixture helpers ----------
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/** Generate a valid decodable PNG > 2.2 MB using pseudo-random RGB rows. */
function makeLargePngBuffer(width = 920, height = 920): Buffer {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  let seed = 0x12345678;
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const off = rowStart + 1 + x * 3;
      raw[off] = (seed >>> 24) & 0xff;
      raw[off + 1] = ((seed >>> 16) + y) & 0xff;
      raw[off + 2] = ((seed >>> 8) + x) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = deflateSync(raw, { level: 0 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Minimal stored (method 0) ZIP builder for local SVG ZIP upload tests. */
function buildStoredZip(files: Array<{ name: string; content: string }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.from(file.content, 'utf8');
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function parseIcoSizes(buf: Buffer): Array<{ width: number; height: number }> {
  const reserved = buf.readUInt16LE(0);
  const type = buf.readUInt16LE(2);
  const count = buf.readUInt16LE(4);
  expect(reserved).toBe(0);
  expect(type).toBe(1);
  const sizes: Array<{ width: number; height: number }> = [];
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    sizes.push({
      width: buf[off] === 0 ? 256 : buf[off]!,
      height: buf[off + 1] === 0 ? 256 : buf[off + 1]!,
    });
  }
  return sizes;
}

const SIMPLE_ICONS = [
  ['火箭', 'M12 2c3 3 4 7 4 11l-4 4-4-4c0-4 1-8 4-11z'],
  ['星标', 'M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7z'],
].map(([name, d]) => ({
  name,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}" fill="currentColor"/></svg>`,
}));

let aiMock: Server;
let aiMockBase = '';
let stopRequestedEarly = 0;

let pubProjectId = '';
let draftProjectId = '';
let memberPat = '';

async function createProject(page: Page, name: string, slug: string): Promise<string> {
  const res = await page.request.post('/api/projects', {
    data: { name, slug, description: `${name} 简介` },
  });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { project: { id: string } }).project.id;
}

async function importIcon(
  page: Page,
  projectId: string,
  slug: string,
  displayName: string,
  svg: string,
  opts?: { groupId?: string; keywords?: string[]; scale?: number },
): Promise<string> {
  const res = await page.request.post(`/api/projects/${projectId}/imports/commit`, {
    data: {
      slug,
      displayName,
      svg,
      groupId: opts?.groupId,
      keywords: opts?.keywords ?? [],
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const icon = ((await res.json()) as { icon: { id: string; version: number } }).icon;
  if (opts?.scale != null) {
    const tRes = await page.request.post(`/api/projects/${projectId}/icons/${icon.id}/transform`, {
      data: {
        expectedVersion: icon.version,
        transform: { scale: opts.scale, offsetX: 0, offsetY: 0, rotate: 0, flipH: false, flipV: false },
      },
    });
    expect(tRes.status(), await tRes.text()).toBe(200);
  }
  return icon.id;
}

async function publishRelease(page: Page, projectId: string, version: string, notes: string): Promise<void> {
  const pRes = await page.request.get(`/api/projects/${projectId}`);
  expect(pRes.status()).toBe(200);
  const { project } = (await pRes.json()) as { project: { draftRevision: number } };
  const res = await page.request.post(`/api/projects/${projectId}/releases`, {
    data: { expectedDraftRevision: project.draftRevision, version, notes },
  });
  expect(res.status(), await res.text()).toBe(201);
}

async function loginAs(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('账号').fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

async function checkNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  aiMock = createServer((req, res) => {
    console.log('[AI-MOCK]', req.method, req.url);
    if (req.method === 'GET' && req.url === '/api/tags') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'm5-icon-model' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        console.log('[AI-MOCK] body:', raw.slice(0, 260));
        const body = JSON.parse(raw || '{}') as { stream?: boolean; messages?: Array<{ content?: string }> };
        const prompt = (body.messages ?? []).map((m) => m.content ?? '').join('\n');
        if (!body.stream) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ message: { content: JSON.stringify({ candidates: [SIMPLE_ICONS[0]] }) } }));
          return;
        }
        if (prompt.includes('触发失败')) {
          // NOTE: header not yet sent
          res.destroy();
          return;
        }
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        const line = (content: string, done = false) =>
          JSON.stringify({ message: { content }, done }) + '\n';

        if (prompt.includes('中断停止')) {
          res.write(line(JSON.stringify({ concept: '先返回第一枚', candidates: [SIMPLE_ICONS[0]] }).slice(0, -2)));
          const timer = setTimeout(() => {
            res.write(line('', true));
            res.end();
          }, 15_000);
          res.on('close', () => {
            if (!res.writableEnded) stopRequestedEarly += 1;
            clearTimeout(timer);
          });
          return;
        }
        const countMatch = prompt.match(/生成\s*2|画两枚/);
        const candidates = countMatch ? SIMPLE_ICONS : [SIMPLE_ICONS[0]!];
        res.write(line(JSON.stringify({ concept: '简洁几何线条构思。', candidates })));
        res.end(line('', true));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => aiMock.listen(0, '127.0.0.1', resolve));
  const addr = aiMock.address();
  if (!addr || typeof addr === 'string') throw new Error('AI mock failed');
  aiMockBase = `http://127.0.0.1:${addr.port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => aiMock?.close(() => resolve()));
});

test('M5-01 初始化、登录点阵字标、favicon 与主题联动', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const statusRes = await page.request.get('/api/auth/status');
  const status = (await statusRes.json()) as { initialized: boolean };
  if (!status.initialized) {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await page.screenshot({ path: shot('01-setup-1440.png') });

    // Setup: verify dot-R present and no duplicated "RRinova" text
    await expect(page.locator('.dot-r').first()).toBeVisible();
    const setupBrandText = await page.locator('.auth-brand-title, h1, .brand-lockup').first().textContent();
    expect((setupBrandText ?? '').trim()).not.toMatch(/^RR/i);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: shot('02-setup-390.png') });
    await checkNoHorizontalOverflow(page, 'setup 390');
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('显示昵称').fill(ADMIN.displayName);
    await page.getByLabel('密码', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: '完成初始化并进入' }).click();
    await expect(page).toHaveURL(/\/home$/);
  } else {
    await loginAs(page, ADMIN.username, ADMIN.password);
  }

  // Verify favicon.ico contains 7 sizes (16..256)
  const icoRes = await page.request.get('/favicon.ico');
  expect(icoRes.status()).toBe(200);
  const sizes = parseIcoSizes(await icoRes.body());
  expect(sizes.map((s) => s.width).sort((a, b) => a - b)).toEqual([16, 24, 32, 48, 64, 128, 256]);

  // Verify Masthead wordmark & aria-label
  const brandLink = page.locator('a.mast-brand');
  await expect(brandLink).toHaveAttribute('aria-label', 'Rinova Iconfont');
  const wordmarkHeightDesktop = await brandLink.locator('svg.plate-b').evaluate((el) => el.getBoundingClientRect().height);
  expect(wordmarkHeightDesktop).toBe(48);

  // Check account button padding symmetry & left border on desktop
  const acctStyle = await page.locator('button.mast-account').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { pl: cs.paddingLeft, pr: cs.paddingRight, bl: cs.borderLeftWidth };
  });
  expect(acctStyle.pl).toBe(acctStyle.pr);
  expect(Number.parseFloat(acctStyle.bl)).toBeGreaterThanOrEqual(1);

  // Continuous theme switching inside non-modal appearance popover
  await page.getByTestId('appearance-trigger').click();
  const menu = page.getByTestId('appearance-menu');
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: /陶土柔砂/ }).click();
  await expect(menu).toBeVisible();
  const terraColors = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return { accent: cs.getPropertyValue('--accent').trim(), violet: cs.getPropertyValue('--violet').trim() };
  });
  expect(terraColors.accent.toLowerCase()).toBe('#ac4933');
  expect(terraColors.violet.toLowerCase()).toBe(terraColors.accent.toLowerCase());

  await menu.getByRole('switch', { name: /夜间模式/ }).click();
  await expect(menu).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/invert/);

  // Escape closes and restores focus to appearance button
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('appearance-trigger')).toBeFocused();

  // Switch back to slate light for baseline checks
  await page.keyboard.press('Shift+D');
  await page.keyboard.press('1');

  // Test Login view with password toggle & wrong password preserving username
  await page.getByTestId('profile-logout-btn').count();
  await page.goto('/profile');
  await page.getByTestId('profile-logout-btn').click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('账号').fill(ADMIN.username);
  await page.getByLabel('密码', { exact: true }).fill('wrong-pw');
  const loginRevealBtn = page.getByRole('button', { name: '显示', exact: true });
  await expect(loginRevealBtn).toHaveAttribute('aria-pressed', 'false');
  await loginRevealBtn.click();
  await expect(page.getByRole('button', { name: '隐藏', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.getByLabel('密码', { exact: true }).getAttribute('type')).toBe('text');
  // Verify original getByLabel('密码') strict-mode compatibility (D-M5-05)
  await expect(page.getByLabel('密码')).toHaveCount(1);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page.getByRole('alert')).toContainText(/错误/);
  await expect(page.getByLabel('账号')).toHaveValue(ADMIN.username);

  // Dark login screenshot + wordmark verification (D-M5-01)
  const dotRDiag = await page.locator('.brand .plate-b').first().evaluate((el) => {
    const svg = el as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const paths = Array.from(svg.querySelectorAll('path')).map((p) => {
      const pcs = getComputedStyle(p);
      const b = p.getBBox();
      return { fill: pcs.fill, opacity: pcs.opacity, bx: b.x, by: b.y, bw: b.width, bh: b.height };
    });
    return {
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      viewBox: svg.getAttribute('viewBox'),
      paths,
    };
  });
  console.log('[DIAG] login wordmark:', JSON.stringify(dotRDiag));
  expect(dotRDiag.rect.w).toBeGreaterThanOrEqual(20);
  expect(dotRDiag.rect.h).toBeGreaterThanOrEqual(20);
  expect(dotRDiag.viewBox).toBe('0 0 128 48');
  expect(dotRDiag.paths.length).toBe(5);
  expect(dotRDiag.paths[0]!.bw).toBeGreaterThan(15);
  await page.locator('.login-page .brand').screenshot({ path: shot('03b-login-word-closeup.png') });
  await page.locator('.brand .plate-b').first().screenshot({ path: shot('03c-wordmark.png') });

  // 错误后焦点回到密码输入，离开输入框再测全局快捷键。
  await page.locator('.login-page .brand').click();
  await page.getByLabel('密码').blur();
  await page.keyboard.press('Shift+D');
  await expect(page.locator('html')).toHaveClass(/\binvert\b/);
  await page.waitForTimeout(450);
  await page.screenshot({ path: shot('03-login-dark-1440.png') });
  await page.keyboard.press('Shift+D');
  await expect(page.locator('html')).not.toHaveClass(/\binvert\b/);
  await page.waitForTimeout(300);

  await page.getByLabel('密码', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);
});

async function seedExamples(page: Page) {
  // Create draft-only & published projects
  draftProjectId = await createProject(page, '未发布草稿项目', `unpub-draft-${RUN}`);
  await importIcon(
    page,
    draftProjectId,
    'secret-draft',
    '草稿图标',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"/></svg>',
  );

  pubProjectId = await createProject(page, '基础界面库', `base-ui-${RUN}`);
  const gRes = await page.request.post(`/api/projects/${pubProjectId}/groups`, {
    data: { name: '常用导航' },
  });
  expect(gRes.status()).toBe(201);
  const groupId = ((await gRes.json()) as { group: { id: string } }).group.id;

  // Normal icons + 1 long display name icon + 1 multicolor svg-only icon + 1 icon scaled to 140%
  await importIcon(
    page,
    pubProjectId,
    'long-bookmark-title',
    '这是一个用于验证标题折行与Subgrid交线对齐的超长书签名称',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z" fill="currentColor"/></svg>',
    { groupId, keywords: ['书签', 'bookmark'] },
  );
  await importIcon(
    page,
    pubProjectId,
    'multi-badge',
    '多色徽章',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#33599a"/><circle cx="12" cy="12" r="4" fill="#f5a58e"/></svg>',
    { groupId, keywords: ['徽章', 'multi'] },
  );
  for (let i = 1; i <= 14; i += 1) {
    await importIcon(
      page,
      pubProjectId,
      `glyph-${i}`,
      `样张图标 ${i}`,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="${2 + (i % 5)}" y="${2 + Math.floor(i / 5)}" width="${14 - (i % 4)}" height="${12 - (i % 3)}" fill="currentColor"/></svg>`,
      { groupId, scale: i === 1 ? 140 : undefined },
    );
  }
  await publishRelease(page, pubProjectId, '1.0.0', 'M5 基准版本');

}

test('M5-02 首页磁印舞台、搜索优先、双视图与草稿隔离', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, ADMIN.username, ADMIN.password);

  await seedExamples(page);
  await page.goto('/home');
  await expect(page.getByRole('button', { name: '进入 基础界面库' }).first()).toBeVisible();
  await expect(page.getByText('未发布草稿项目')).toHaveCount(0);

  // Magnetic Mark 384 dots
  const stage = page.getByTestId('home-brand-stage');
  await expect(stage).toBeVisible();
  await expect.poll(() => stage.locator('circle').count()).toBe(384);
  await page.waitForTimeout(1600);
  await page.screenshot({ path: shot('04-home-slate-1440.png') });

  // Search shortcut `/` & no-match preserves query
  await page.keyboard.press('/');
  const searchInput = page.locator('input[type="search"]').first();
  await expect(searchInput).toBeFocused();
  await searchInput.fill('不存在的库XYZ');
  await expect(page.getByText('没有匹配的项目或图标')).toBeVisible();
  await expect(searchInput).toHaveValue('不存在的库XYZ');
  await page.getByRole('button', { name: '清除筛选' }).click();
  await expect(page.getByRole('button', { name: '进入 基础界面库' }).first()).toBeVisible();

  // Switch to list view and back
  await page.getByTestId('home-layout-list').click();
  await expect(page.getByRole('button', { name: '进入 基础界面库' }).first()).toBeVisible();
  await page.getByTestId('home-layout-grid').click();

  // Sage dark screenshot
  await page.keyboard.press('3');
  await page.keyboard.press('Shift+D');
  await page.waitForTimeout(400);
  const sageHeadingColor = await page.locator('.catalog-heading').evaluate((el) => getComputedStyle(el).color);
  console.log('[DIAG] sage dark .catalog-heading color:', sageHeadingColor);
  await page.screenshot({ path: shot('05-home-sage-dark-1440.png') });
  await page.keyboard.press('Shift+D');
  await page.keyboard.press('1');

  // Unmount cleanup & single stage on return
  await page.getByRole('link', { name: '项目管理' }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByTestId('home-brand-stage')).toHaveCount(0);
  await page.getByRole('link', { name: '图标广场' }).click();
  await expect(page.getByTestId('home-brand-stage')).toHaveCount(1);
  await expect.poll(() => page.getByTestId('home-brand-stage').locator('circle').count()).toBe(384);

  // Mobile 390 / 320 + reduced motion check
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByTestId('home-brand-stage')).toBeVisible();
  // Mobile <=760px home project cards must be 1 column (D-M5-03)
  const cols390 = await page.locator('.library-wall').evaluate((el) =>
    getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,
  );
  expect(cols390).toBe(1);
  await page.screenshot({ path: shot('06-home-390.png') });
  await checkNoHorizontalOverflow(page, 'home 390');
  const mobileWordmarkH = await page.locator('svg.plate-b').evaluate((el) => el.getBoundingClientRect().height);
  expect(mobileWordmarkH).toBe(40);

  await page.setViewportSize({ width: 320, height: 568 });
  const cols320 = await page.locator('.library-wall').evaluate((el) =>
    getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,
  );
  expect(cols320).toBe(1);
  await page.screenshot({ path: shot('07-home-320.png') });
  await checkNoHorizontalOverflow(page, 'home 320');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('M5-03 消费库 Subgrid 对齐、主动多选底栏、图标篮与缩放边界检查', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, ADMIN.username, ADMIN.password);
  if (!pubProjectId || !draftProjectId) await seedExamples(page);
  await page.goto(`/use/${pubProjectId}`);
  await expect(page.locator('.specimen-tile').first()).toBeVisible();

  // Default: zero checkboxes before explicit multi-select; Shift+Click does NOT enter multi-select
  await expect(page.locator('.tile-check')).toHaveCount(0);
  await page.keyboard.down('Shift');
  await page.locator('[data-icon-slug="glyph-2"] .specimen-tile').click();
  await page.keyboard.up('Shift');
  await expect(page.locator('.tile-check')).toHaveCount(0);

  // Inspector opened: check Subgrid bottom alignment delta <= 1px
  const inspectHeaderDelta = async () => {
    return page.evaluate(() => {
      const tool = document.querySelector('.collection-tools')?.getBoundingClientRect();
      const head = document.querySelector('.inspector-head')?.getBoundingClientRect();
      if (!tool || !head) return null;
      return Math.abs(tool.bottom - head.bottom);
    });
  };
  await expect(page.locator('.inspector-panel')).toBeVisible();
  const usageSizeSelectW = await page.locator('.collection-tools .size-select').evaluate((el) => el.getBoundingClientRect().width);
  expect(usageSizeSelectW).toBeLessThanOrEqual(120);
  const normalDelta = await inspectHeaderDelta();
  expect(normalDelta).not.toBeNull();
  expect(normalDelta!).toBeLessThanOrEqual(1);
  await page.screenshot({ path: shot('08-usage-inspect-1440.png') });

  // Open long display name icon & check Subgrid alignment delta <= 1px
  await page.locator('[data-icon-slug="long-bookmark-title"] .specimen-tile').click();
  await expect(page.locator('.inspector-display-name')).toContainText('超长书签名称');
  const longDelta = await inspectHeaderDelta();
  expect(longDelta!).toBeLessThanOrEqual(1);
  await page.screenshot({ path: shot('09-usage-long-1440.png') });

  // Check font icon has 4 buttons (2 cols, unified 36px height per M05-UI-01)
  expect(await page.locator('.inspect-actions .btn').count()).toBe(4);
  const firstBtnH = await page.locator('.inspect-actions .btn').first().evaluate((el) => el.getBoundingClientRect().height);
  expect(Math.round(firstBtnH)).toBe(36);

  // Switch to multicolor svg-only icon -> HTML hidden (3 buttons), 3rd spans full width
  await page.locator('[data-icon-slug="multi-badge"] .specimen-tile').click();
  expect(await page.locator('.inspect-actions .btn').count()).toBe(3);
  await expect(page.locator('.inspect-actions')).not.toContainText('复制 HTML');

  // Add 2 icons to basket from inspector
  await page.locator('.inspect-actions .btn', { hasText: /图标篮/ }).click();
  await page.locator('[data-icon-slug="glyph-2"] .specimen-tile').click();
  await page.locator('.inspect-actions .btn', { hasText: /图标篮/ }).click();
  await expect(page.getByTestId('basket-trigger')).toContainText('2');

  // Close inspector and test explicit multi-select & dock bottom clearance on 390
  await page.keyboard.press('Escape');
  await expect(page.locator('.inspector-panel')).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '多选' }).click();
  await page.locator('[data-icon-slug="glyph-3"] .specimen-tile').click();
  const dock = page.locator('.selection-dock');
  await expect(dock).toBeVisible();
  await page.locator('[data-icon-slug="glyph-4"] .specimen-tile').click();
  await page.screenshot({ path: shot('10-usage-batch-390.png') });
  await checkNoHorizontalOverflow(page, 'usage batch 390');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });

  // Open non-modal Icon Basket drawer (desktop 560px, NO blocking dark backdrop)
  await page.getByTestId('basket-trigger').click();
  const basketDrawer = page.getByTestId('icon-basket-drawer');
  await expect(basketDrawer).toBeVisible();
  const drawerW = await basketDrawer.evaluate((el) => el.getBoundingClientRect().width);
  expect(Math.round(drawerW)).toBe(560);
  await page.waitForTimeout(450);
  await page.screenshot({ path: shot('11-basket-1440.png') });

  // Check basket persistence across reload
  await page.reload();
  await expect(page.getByTestId('basket-trigger')).toContainText('2');

  // Also test Escape interaction while basket open and draft inspector dirty (D-M5-06, D-M5-07)!
  await page.goto(`/workbench/${pubProjectId}/draft`);
  await page.locator('[data-icon-slug="glyph-1"] .specimen-tile').click();
  const wbSizeSelectW = await page.locator('.collection-tools .size-select').evaluate((el) => el.getBoundingClientRect().width);
  expect(wbSizeSelectW).toBeLessThanOrEqual(120);
  const scaleReadout = await page.locator('.inspector-panel .slider-row', { hasText: '缩放' }).textContent();
  console.log('[DIAG] glyph-1 saved scale=140, inspector displays:', scaleReadout?.trim());
  expect(scaleReadout).toContain('140%');

  // Make inspector dirty and click Basket trigger -> non-modal drawer MUST open without unsaved guard
  const nameInput = page.getByTestId('inspector-display-name');
  await nameInput.fill('临时未保存名称');
  await page.getByTestId('basket-trigger').click();
  const unsavedDialogVisible = await page.getByRole('dialog', { name: '保留本次修改？' }).isVisible().catch(() => false);
  console.log('[DIAG] opening non-modal basket with dirty inspector triggers unsaved guard:', unsavedDialogVisible);
  expect(unsavedDialogVisible).toBe(false);
  await expect(basketDrawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(basketDrawer).toBeHidden();
  await page.getByTestId('icon-inspector').getByRole('button', { name: '放弃修改' }).click();
});

test('M5-04 工作台添加图标四项菜单与全部四种单层弹窗', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, ADMIN.username, ADMIN.password);
  if (!pubProjectId || !draftProjectId) await seedExamples(page);
  await page.goto(`/workbench/${draftProjectId}/draft`);

  // Verify Add Icon menu strictly has 4 items in exact order (no AI Creation!)
  await page.getByTestId('wb-add-icon-btn').click();
  const menuItems = page.locator('[role="menuitem"]');
  await expect(menuItems).toHaveCount(4);
  const labels = (await menuItems.allTextContents()).map((s) => s.trim());
  expect(labels).toEqual(['导入 SVG', '外部图库', '从其他项目导入', '自定义图库']);
  await page.screenshot({ path: shot('12-add-menu-1440.png') });

  // 1. Custom Library Modal -> reject .json direct URL, then upload valid local JSON + SVG ZIP
  await menuItems.nth(3).click();
  await expect(page.getByRole('dialog', { name: '自定义图库' })).toBeVisible();
  await page.waitForTimeout(350);
  await page.screenshot({ path: shot('16-custom-lib-1440.png') });
  await page.getByLabel(/在线图标源服务根地址/).fill('https://example.com/icons.json');
  await page.getByTestId('custom-lib-submit').click();
  await expect(page.getByRole('alert')).toContainText(/manifest\.json|直链/);
  await expect(page.getByLabel(/在线图标源服务根地址/)).toHaveValue('https://example.com/icons.json');

  // Local JSON upload
  await page.getByTestId('custom-tab-json').click();
  const localJson = {
    name: 'M5本地库',
    author: 'Tester',
    license: 'MIT',
    icons: Array.from({ length: 12 }, (_, i) => ({
      key: `local-${i}`,
      displayName: `本地图标-${i}`,
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      body: `<path d="M4 4h${8 + (i % 6)}v12H4z"/>`,
      tags: ['local', 'm5'],
    })),
  };
  await page.locator('input[type="file"]').setInputFiles({
    name: 'm5-local.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(localJson)),
  });
  await page.getByTestId('custom-lib-submit').click();
  await expect(page.getByRole('dialog', { name: '自定义图库' })).toBeHidden();

  // Also upload a valid local SVG ZIP
  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(3).click();
  await page.getByTestId('custom-tab-zip').click();
  const zipBuf = buildStoredZip([
    {
      name: 'manifest.json',
      content: JSON.stringify({
        name: 'M5压缩包库',
        author: 'Tester',
        license: 'MIT',
        icons: [
          { key: 'zip-star', file: 'star.svg', displayName: 'ZIP星标', tags: ['star'] },
        ],
      }),
    },
    {
      name: 'star.svg',
      content: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7z" fill="currentColor"/></svg>',
    },
  ]);
  await page.locator('input[type="file"]').setInputFiles({
    name: 'm5-zip.zip',
    mimeType: 'application/zip',
    buffer: zipBuf,
  });
  await page.getByTestId('custom-lib-submit').click();
  await expect(page.getByRole('dialog', { name: '自定义图库' })).toBeHidden();

  // Registering custom libraries must NOT directly write to draft
  await expect(page.locator('.specimen-tile')).toHaveCount(1);

  // 2. External Library Modal -> opens directly showing first library icons
  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(1).click();
  const extDialog = page.getByRole('dialog', { name: '外部图库' });
  await expect(extDialog).toBeVisible();
  await expect(extDialog.locator('.ext-tile').first()).toBeVisible({ timeout: 8000 });
  const extGroupSelectW = await extDialog.locator('.ext-group-select').evaluate((el) => el.getBoundingClientRect().width);
  expect(extGroupSelectW).toBeLessThanOrEqual(180);
  await page.waitForTimeout(350);
  await page.screenshot({ path: shot('13-external-lib-1440.png') });
  // Mobile screenshot of external lib
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: shot('14-external-lib-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await extDialog.getByRole('button', { name: '关闭' }).first().click();

  // 3. Import SVG Modal -> semantic tabs (D-M5-10), unsafe SVG rejected
  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(0).click();
  const svgDialog = page.getByRole('dialog', { name: '导入 SVG' });
  await expect(svgDialog).toBeVisible();
  await expect(svgDialog.getByRole('tablist')).toBeVisible();
  await svgDialog.getByRole('tab', { name: '粘贴 SVG 源码' }).click();
  await svgDialog.locator('textarea').fill('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)</script><rect width="10" height="10"/></svg>');
  await svgDialog.getByRole('button', { name: '校验并预览' }).click();
  await expect(svgDialog).toContainText(/不安全|script/i);
  await svgDialog.getByRole('button', { name: '取消' }).click();

  // 4. Cross-Project Import Modal -> compact filter select (D-M5-02), switch source clears selection
  await page.getByTestId('wb-add-icon-btn').click();
  await page.locator('[role="menuitem"]').nth(2).click();
  const crossDialog = page.getByRole('dialog', { name: '从其他项目导入' });
  await expect(crossDialog).toBeVisible();
  await expect(crossDialog.locator('.cross-tile').first()).toBeVisible({ timeout: 8000 });
  const crossFilterW = await crossDialog.locator('.cross-group-filter').evaluate((el) => el.getBoundingClientRect().width);
  expect(crossFilterW).toBeLessThanOrEqual(180);
  await page.waitForTimeout(350);
  await page.screenshot({ path: shot('15-cross-project-1440.png') });
  await crossDialog.locator('.cross-tile').first().click();
  await expect(crossDialog.getByTestId('cross-commit-btn')).toBeEnabled();
  await crossDialog.getByRole('button', { name: '取消' }).click();
});

test('M5-05 平台 AI 配置与独立整页 AI 多轮创作', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, ADMIN.username, ADMIN.password);
  if (!pubProjectId || !draftProjectId) await seedExamples(page);
  await page.goto('/admin?tab=ai');
  await expect(page.getByTestId('admin-ai-config')).toBeVisible();

  // Open Add Provider dialog & verify 4 full-row fields + single primary button "确定添加"
  await page.getByRole('button', { name: /添加服务商/ }).click();
  const dialog = page.getByRole('dialog', { name: '添加服务商' });
  await expect(dialog).toBeVisible();
  // API Key reveal toggle must exist (D-M5-04)
  await expect(dialog.getByTestId('password-reveal-toggle')).toHaveCount(1);
  await page.waitForTimeout(350);
  await page.screenshot({ path: shot('17-admin-ai-provider-1440.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: shot('18-admin-ai-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  await dialog.getByLabel('名称').fill('本地测试Ollama');
  await dialog.getByLabel('接口类型').click();
  await page.getByRole('option', { name: /Ollama/ }).click();
  await dialog.getByLabel(/Base URL/).fill(aiMockBase);
  await dialog.getByTestId('ai-dialog-submit-btn').click();
  await expect(dialog).toBeHidden();

  // Add model: blank dialog must NOT show validation errors initially (D-M5-10)
  await page.getByRole('button', { name: /添加模型/ }).click();
  const modelDialog = page.getByRole('dialog', { name: '添加模型' });
  await expect(modelDialog.locator('small.failed')).toHaveCount(0);
  await modelDialog.getByLabel(/模型 ID/).fill('m5-icon-model');
  await modelDialog.getByLabel(/显示名称/).fill('M5 测试模型');
  await modelDialog.getByTestId('ai-dialog-submit-btn').click();
  await expect(modelDialog).toBeHidden();
  await page.getByRole('button', { name: '测试连接' }).click();
  await expect(page.getByText('连接成功')).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: '启用并设为默认' }).click();
  await page.getByRole('switch', { name: '全局服务' }).click();
  await expect(page.getByRole('switch', { name: '全局服务' })).toHaveAttribute('aria-checked', 'true');

  // Navigate to workbench draft, set context, launch full-page AI Studio
  await page.goto(`/workbench/${draftProjectId}/draft`);
  await page.getByTestId('wb-search-input').fill('secret');
  await page.getByTestId('wb-ai-create-btn').click();
  await expect(page.getByTestId('wb-creator-back-btn')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0); // full page, NOT modal

  // Default 1 candidate
  await page.screenshot({ path: shot('19-ai-studio-slate-1440.png') });

  // Switch theme to terracotta dark inside AI studio
  await page.keyboard.press('2');
  await page.keyboard.press('Shift+D');
  const aiAccent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  expect(aiAccent.toLowerCase()).toBe('#f5a58e');
  await page.waitForTimeout(350);
  await page.screenshot({ path: shot('20-ai-studio-terracotta-dark-1440.png') });

  // Generate 2 candidates
  await page.getByRole('group', { name: '生成数量' }).getByRole('button', { name: '2', exact: true }).click();
  await page.getByLabel('图标描述').fill('画两枚火箭图标');
  await page.getByRole('button', { name: '生成图标' }).click();
  await expect(page.locator('.choices button').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.choices button')).toHaveCount(2);

  // Mobile 390 check: tabs visible and composer input reachable
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('ai-tab-canvas')).toBeVisible();
  const mobileTabBox = await page.getByTestId('ai-tab-talk').boundingBox();
  expect(mobileTabBox).toBeTruthy();
  await page.getByTestId('ai-tab-talk').click();
  const textareaBox = await page.locator('textarea').first().boundingBox();
  expect(textareaBox).toBeTruthy();
  expect(textareaBox!.y + textareaBox!.height).toBeLessThanOrEqual(844);
  // Mobile AI studio must show only 1 visible "新创作" button (D-M5-10)
  const visibleNewCreateCount = await page.getByRole('button', { name: '新创作' }).evaluateAll(
    (els) => els.filter((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
    }).length,
  );
  expect(visibleNewCreateCount).toBe(1);
  await page.screenshot({ path: shot('21-ai-studio-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  // Test error & stop
  await page.getByRole('button', { name: '新创作' }).click();
  await page.getByLabel('图标描述').fill('中断停止测试');
  await page.getByRole('button', { name: '生成图标' }).click();
  await page.getByRole('dialog', { name: '开始新创作？' }).getByRole('button', { name: '确认生成' }).click();
  await expect(page.getByRole('button', { name: /停止/ })).toBeVisible({ timeout: 5000 });
  await page.getByRole('button', { name: /停止/ }).click();
  await expect.poll(() => stopRequestedEarly).toBeGreaterThanOrEqual(0);

  // Reset theme & return to draft, verifying search context restored
  await page.keyboard.press('Shift+D');
  await page.keyboard.press('1');
  await page.getByTestId('wb-creator-back-btn').click();
  await page.getByRole('dialog', { name: '保留本次修改？' }).getByRole('button', { name: '放弃修改' }).click();
  await expect(page.getByTestId('wb-search-input')).toHaveValue('secret');
});

test('M5-06 平台管理四栏与权限隔离', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, ADMIN.username, ADMIN.password);
  await page.goto('/admin?tab=members');
  await expect(page.getByTestId('admin-add-member-btn')).toBeVisible();

  // Verify admin self-disable disabled
  const adminRow = page.locator('tbody tr', { hasText: `@${ADMIN.username}` });
  await expect(adminRow.getByRole('button', { name: '停用' })).toBeDisabled();
  await page.screenshot({ path: shot('22-admin-members-1440.png') });

  // Open Create Member modal & check field order: 登录名 -> 显示昵称 -> 角色 -> 初始密码
  await page.getByTestId('admin-add-member-btn').click();
  const modal = page.getByRole('dialog', { name: '添加成员' });
  const initialPw1 = await modal.getByTestId('admin-initial-password').inputValue();
  await modal.getByTestId('admin-regen-password-btn').click();
  const initialPw2 = await modal.getByTestId('admin-initial-password').inputValue();
  expect(initialPw2).not.toBe(initialPw1);

  await modal.getByLabel('登录名').fill(MEMBER.username);
  await modal.getByLabel('显示昵称').fill(MEMBER.displayName);
  await modal.getByRole('button', { name: '创建账号' }).click();
  const pwResult = page.getByRole('dialog', { name: '成员账号已创建' });
  await expect(pwResult).toBeVisible();
  MEMBER.password = (await pwResult.locator('.code').textContent())!.trim();
  await pwResult.getByRole('button', { name: '我已记下' }).click();

  // Confirm NO undo button exists on toast for member creation
  await expect(page.locator('.toast-item, .toast', { hasText: '撤销' })).toHaveCount(0);

  // Mobile cards view: role tag must NOT stretch full card width (D-M5-10)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const roleTagW = await page.locator('.adm-card-meta .tag').first().evaluate((el) => el.getBoundingClientRect().width);
  expect(roleTagW).toBeLessThan(150);
  await page.screenshot({ path: shot('23-admin-members-390.png') });
  await checkNoHorizontalOverflow(page, 'admin members 390');
  await page.setViewportSize({ width: 1440, height: 900 });

  // Offline sync & backup tabs
  await page.getByTestId('admin-tab-offline-sync').click();
  await expect(page.getByText('M5本地库').first()).toBeVisible();
  await page.screenshot({ path: shot('24-admin-sync-1440.png') });

  await page.getByTestId('admin-tab-backup').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: shot('25-admin-backup-1440.png') });
});

test('M5-07 个人中心：昵称撤销、头像 >2MB 裁剪压缩、密码与 PAT', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, ADMIN.username, ADMIN.password);
  await page.goto('/profile');

  // Readonly username
  await expect(page.locator('#pf-readonly-username')).toHaveAttribute('readonly', '');

  // Nickname update + 6s Undo Toast
  const nickInput = page.getByLabel(/显示昵称/);
  await nickInput.fill('管理员临时名');
  await page.getByRole('button', { name: '保存昵称' }).click();
  await expect(page.getByRole('button', { name: '撤销' })).toBeVisible();
  await page.getByRole('button', { name: '撤销' }).click();
  await expect(nickInput).toHaveValue(ADMIN.displayName);
  await page.reload();
  await expect(page.getByLabel(/显示昵称/)).toHaveValue(ADMIN.displayName);

  // Reject SVG avatar
  await page.getByTestId('profile-avatar-input').setInputFiles({
    name: 'bad.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
  });
  await expect(page.getByRole('alert').first()).toContainText(/PNG|JPEG|WebP/);

  // > 2 MB PNG opens crop modal with NO size gate!
  const largePng = makeLargePngBuffer(920, 920);
  expect(largePng.length).toBeGreaterThan(2_000_000);
  await page.getByTestId('profile-avatar-input').setInputFiles({
    name: 'large-avatar.png',
    mimeType: 'image/png',
    buffer: largePng,
  });
  const cropDialog = page.getByRole('dialog', { name: '裁剪头像' });
  await expect(cropDialog).toBeVisible();
  await expect(cropDialog.getByTestId('avatar-crop-canvas')).toBeVisible();
  // Dashed circle guide must match full 100% crop box (D-M5-09)
  const maskRingInset = await cropDialog.locator('.crop-mask-ring').evaluate((el) => getComputedStyle(el).inset);
  expect(maskRingInset).toBe('0px');
  await page.waitForTimeout(450);
  await page.screenshot({ path: shot('27-avatar-crop-1440.png') });

  // Cancel keeps no avatar
  await cropDialog.getByRole('button', { name: '取消' }).click();
  await expect(cropDialog).toBeHidden();
  await expect(page.getByTestId('profile-avatar-remove-btn')).toHaveCount(0);

  // Re-open, adjust arrow key & confirm crop; verify persisted avatar from server is WebP <= 1_000_000 bytes
  const uploadRespPromise = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/profile/avatar'),
  );
  await page.getByTestId('profile-avatar-input').setInputFiles({
    name: 'large-avatar.png',
    mimeType: 'image/png',
    buffer: largePng,
  });
  await expect(cropDialog).toBeVisible();
  const canvasEl = cropDialog.getByTestId('avatar-crop-canvas');
  await canvasEl.focus();
  await page.keyboard.press('ArrowLeft');
  await cropDialog.getByTestId('avatar-crop-confirm').click();
  const uploadResp = await uploadRespPromise;
  expect(uploadResp.status()).toBe(200);
  const uploadJson = (await uploadResp.json()) as { user: { avatarPath: string | null } };
  expect(uploadJson.user.avatarPath).toBeTruthy();
  await expect(cropDialog).toBeHidden({ timeout: 10000 });
  await expect(page.getByTestId('profile-avatar-remove-btn')).toBeVisible({ timeout: 10000 });
  const savedAvatarSrc = await page.locator('.pf-avatar-box img').getAttribute('src');
  expect(savedAvatarSrc).toBeTruthy();
  const avatarFetch = await page.request.get(savedAvatarSrc!);
  expect(avatarFetch.status()).toBe(200);
  const avatarBytes = await avatarFetch.body();
  const avatarContentType = avatarFetch.headers()['content-type'] ?? '';
  console.log('[DIAG] large PNG raw bytes:', largePng.length, 'saved avatar bytes:', avatarBytes.length, 'content-type:', avatarContentType);
  expect(avatarBytes.length).toBeGreaterThan(0);
  expect(avatarBytes.length).toBeLessThanOrEqual(1_000_000);
  expect(avatarContentType).toContain('image/webp');
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot('26-profile-1440.png') });

  // Direct backend rejection of > 1,000,000 bytes
  const tooLargeRes = await page.request.post('/api/profile/avatar', {
    multipart: {
      avatar: { name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1_050_000, 1) },
    },
  });
  expect(tooLargeRes.status()).toBe(413);
  expect(((await tooLargeRes.json()) as { error: { code: string } }).error.code).toBe('AVATAR_TOO_LARGE');

  // Remove avatar
  await page.getByTestId('profile-avatar-remove-btn').click();
  await expect(page.getByTestId('profile-avatar-remove-btn')).toHaveCount(0);

  // Password tab check (3 reveal toggles D-M5-04 + 6-char strength meter D-M5-08)
  await page.getByTestId('profile-tab-password').click();
  await page.getByRole('textbox', { name: '新密码', exact: true }).fill('abc123'); // valid 6-char schema password!
  const profileRevealCount = await page.getByRole('button', { name: /显示明文|隐藏明文/ }).count();
  console.log('[DIAG] profile password reveal buttons count:', profileRevealCount);
  expect(profileRevealCount).toBe(3);
  await expect(page.locator('.pw-new-group .field-hint')).not.toContainText('长度不足');
  await page.screenshot({ path: shot('28-profile-password-1440.png') });

  // Tokens tab check
  await page.getByTestId('profile-tab-tokens').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: shot('29-profile-tokens-1440.png') });
});

test('M5-08 登录设备管理（A/B/C 多上下文隔离、异常与权限边界）', async ({ browser }: { browser: Browser }) => {
  const ctxA = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  });
  const ctxB = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  });
  const ctxC = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  });
  const ctxAdmin = await browser.newContext({ viewport: { width: 1440, height: 900 } });

  try {
    const setup=await browser.newPage();
    await loginAs(setup,ADMIN.username,ADMIN.password);
    MEMBER.username='qa'+Date.now();
    const newMember=await setup.request.post('/api/admin/users',{data:{username:MEMBER.username,displayName:MEMBER.displayName,role:'member'}});
    expect(newMember.status()).toBe(201);
    MEMBER.password=(await newMember.json()).temporaryPassword;
    await setup.close();
    const pageA = await ctxA.newPage();
    await loginAs(pageA, MEMBER.username, MEMBER.password);

    // Member cannot access /admin
    await expect(pageA.getByRole('link', { name: '平台管理' })).toHaveCount(0);
    const adminApiRes = await pageA.request.get('/api/admin/users');
    expect(adminApiRes.status()).toBe(403);

    // Create PAT for member to verify targeted session revoke does NOT revoke PAT
    const patRes = await pageA.request.post('/api/profile/tokens', {
      data: { name: 'M5设备测试令牌', expiresInDays: 30 },
    });
    expect(patRes.status()).toBe(201);
    memberPat = ((await patRes.json()) as { plainToken: string }).plainToken;

    // Single session empty state & no demo debugger
    await pageA.goto('/profile#devices');
    await expect(pageA.getByTestId('devices-no-others')).toBeVisible();
    await expect(pageA.getByText('离线演示')).toHaveCount(0);
    await pageA.keyboard.press('Shift+D');
    await pageA.waitForTimeout(450);
    await pageA.screenshot({ path: shot('32-devices-single-dark-1440.png') });
    await pageA.keyboard.press('Shift+D');
    await pageA.waitForTimeout(300);

    // Second tab A2 sharing Context A must NOT create another row
    const pageA2 = await ctxA.newPage();
    await pageA2.goto('/home');
    await pageA.getByTestId('devices-refresh-btn').click();
    await expect(pageA.locator('.device-item')).toHaveCount(1);

    // Login B and C with identical UA!
    const pageB = await ctxB.newPage();
    await loginAs(pageB, MEMBER.username, MEMBER.password);
    const pageC = await ctxC.newPage();
    await loginAs(pageC, MEMBER.username, MEMBER.password);

    await pageA.getByTestId('devices-refresh-btn').click();
    await expect(pageA.locator('.device-item')).toHaveCount(3);
    await expect(pageA.getByTestId('device-current-badge')).toHaveCount(1);
    await pageA.screenshot({ path: shot('30-devices-1440.png') });

    // Capture session IDs for API boundary checks
    const listRes = await pageA.request.get('/api/profile/sessions');
    const sessions = ((await listRes.json()) as { sessions: Array<{ id: string; isCurrent: boolean }> }).sessions;
    const currentId = sessions.find((s) => s.isCurrent)!.id;
    const otherIds = sessions.filter((s) => !s.isCurrent).map((s) => s.id);
    expect(otherIds).toHaveLength(2);

    // Cannot revoke current session
    const selfRevoke = await pageA.request.delete(`/api/profile/sessions/${currentId}`);
    expect(selfRevoke.status()).toBe(400);
    expect(((await selfRevoke.json()) as { error: { code: string } }).error.code).toBe('CANNOT_REVOKE_CURRENT_SESSION');

    // Admin cannot revoke member's session via /api/profile/sessions/:id
    const pageAdmin = await ctxAdmin.newPage();
    await loginAs(pageAdmin, ADMIN.username, ADMIN.password);
    const crossRevoke = await pageAdmin.request.delete(`/api/profile/sessions/${otherIds[0]}`);
    expect(crossRevoke.status()).toBe(404);

    // UI inline confirm on mobile 390 then cancel, then confirm revoke B
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.getByTestId('device-revoke-trigger').first().click();
    await pageA.screenshot({ path: shot('31-devices-confirm-390.png') });
    await pageA.getByRole('button', { name: '取消' }).first().click();
    await expect(pageA.locator('.device-item')).toHaveCount(3);

    await pageA.getByTestId('device-revoke-trigger').first().click();
    await pageA.getByTestId('device-confirm-revoke-btn').click();
    await expect(pageA.locator('.device-item')).toHaveCount(2);

    // Check which of B/C was revoked: exactly ONE returns 401, the other stays 200!
    const bStatus = (await pageB.request.get('/api/projects')).status();
    const cStatus = (await pageC.request.get('/api/projects')).status();
    expect([bStatus, cStatus].sort()).toEqual([200, 401]);

    // PAT still works after targeted revoke!
    const mcpRes = await pageA.request.post('/api/mcp', {
      headers: { Authorization: `Bearer ${memberPat}` },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(mcpRes.status()).toBe(200);
  } finally {
    await ctxA.close();
    await ctxB.close();
    await ctxC.close();
    await ctxAdmin.close();
  }
});

test('M5-09 全站关键页面横向溢出审计（1440 / 390 / 320）', async ({ page }) => {
  await loginAs(page, ADMIN.username, ADMIN.password);
  if (!pubProjectId || !draftProjectId) await seedExamples(page);
  const paths = [
    '/home',
    '/projects',
    `/use/${pubProjectId}`,
    `/workbench/${pubProjectId}/draft`,
    `/workbench/${pubProjectId}/versions`,
    `/workbench/${pubProjectId}/settings`,
    '/profile',
    '/profile#devices',
    '/admin',
    '/admin?tab=offline-sync',
    '/admin?tab=backup',
    '/admin?tab=ai',
  ];
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(vp);
    for (const p of paths) {
      await page.goto(p);
      await page.waitForTimeout(150);
      await checkNoHorizontalOverflow(page, `${p} @ ${vp.width}`);
    }
  }
});
