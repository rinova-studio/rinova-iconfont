/// <reference lib="dom" />
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

async function ensureAdminLoggedIn(page: Page): Promise<void> {
  const statusRes = await page.request.get('/api/auth/status');
  const status = (await statusRes.json()) as { initialized: boolean };
  if (!status.initialized) {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('显示昵称').fill(ADMIN.displayName);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: '完成初始化并进入' }).click();
  } else {
    await page.goto('/login');
    await page.getByLabel('账号').fill(ADMIN.username);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: /登录/ }).click();
  }
  await expect(page).toHaveURL(/\/home$/);
}

async function createProjectViaApi(
  page: Page,
  name: string,
  slug: string,
): Promise<{ id: string; slug: string }> {
  const res = await page.request.post('/api/projects', {
    data: { name, slug, description: name + ' 描述' },
  });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { project: { id: string; slug: string } };
  return body.project;
}

test.beforeEach(async ({ page }) => ensureAdminLoggedIn(page));

async function draft(page: Page) {
  const p = await createProjectViaApi(page, '六期验收', 'qa-' + Date.now());
  await page.goto('/workbench/' + p.id + '/draft');
  await expect(page.getByTestId('wb-add-icon-btn')).toBeVisible();
  return p.id;
}

test('01 内置头像保存、刷新与导航', async ({ page }) => {
  await page.goto('/profile');
  await page.getByText('内置头像', { exact: true }).click();
  const choices = page.locator('.choices button');
  await expect(choices).toHaveCount(12);
  await choices.nth(7).click();
  await page.getByText('保存头像', { exact: true }).click();
  await expect(page.getByAltText('当前头像')).toBeVisible();
  await page.reload();
  const img = page.getByAltText('当前头像');
  await expect(img).toHaveJSProperty('naturalWidth', 512);
  const src = await img.getAttribute('src');
  await page.goto('/home');
  await expect(page.locator('.mast-right .avatar img')).toHaveAttribute('src', src!);
});

test('06 鼠标和键盘只有外框高亮', async ({ page }) => {
  const field = page.getByTestId('home-search-input');
  await field.click();
  for (const keyboard of [false, true]) {
    if (keyboard) {
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
    }
    await expect(field).toBeFocused();
    await expect(page.locator('.hero-search')).toHaveCSS('outline-width', '2px');
    await expect(field).toHaveCSS('outline-style', 'none');
    await expect(field).toHaveCSS('box-shadow', 'none');
  }
});

test('11 关于版本', async ({ page }) => {
  await page.goto('/profile');
  await page.getByText('关于 Rinova Iconfont', { exact: true }).first().click();
  await expect(page.getByTestId('about-current-version')).toContainText('1.1.0');
  await expect(page.getByTestId('about-release-date')).toHaveText('2026-12-23');
  await expect(page.getByTestId('about-version-tab-1.1.0')).toBeVisible();
  await page.getByTestId('about-version-tab-1.0.0').click();
  await expect(page.getByTestId('about-version-tab-1.0.0')).toHaveAttribute('aria-selected', 'true');
});

test('12 返回原草稿', async ({ page }) => {
  await mockStatus(page);
  const id = await draft(page);
  await page.getByTestId('wb-ai-create-btn').click();
  await page.getByRole('button', { name: '返回草稿' }).click();
  await expect(page.getByTestId('wb-ai-create-btn')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(id + '/draft'));
});

test('03 文件夹嵌套导入与 02 双字段保存', async ({ page }) => {
  const id = await draft(page);
  await page.getByTestId('wb-add-icon-btn').click();
  await page.getByRole('menuitem').first().click();
  const dir = mkdtempSync(tmpdir() + '/svgqa-');
  try {
    mkdirSync(dir + '/sub');
    writeFileSync(dir + '/sub/qasquare.svg', '<svg viewBox="0 0 24 24"><path d="M1 1h20v20H1z"/></svg>');
    writeFileSync(dir + '/ignore.txt', 'ignore');
    const pick = page.waitForEvent('filechooser');
    await page.getByText('上传文件夹').click();
    await (await pick).setFiles(dir);
    await page.getByText('确认导入草稿').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally {
    rmSync(dir, { recursive: true });
  }
  await page.locator('.specimen-stage').first().click();
  const name = page.locator('#inspector-display-name-input'),
    slug = page.locator('#inspector-slug-input');
  const long = '超长图标名称'.repeat(6);
  await name.fill(long);
  await slug.fill('qa-renamed');
  expect((await name.boundingBox())!.y).toEqual((await slug.boundingBox())!.y);
  expect(await name.evaluate((e) => getComputedStyle(e).font)).toEqual(
    await slug.evaluate((e) => getComputedStyle(e).font),
  );
  await expect(page.locator('.inspector-display-name')).toHaveCSS('text-overflow', 'ellipsis');
  await page.getByText('保存更改', { exact: true }).click();
  await expect
    .poll(async () => (await (await page.request.get('/api/projects/' + id + '/icons')).json()).icons[0])
    .toMatchObject({ displayName: long, slug: 'qa-renamed' });
});

test('04 失败日志和同日筛选', async ({ page, browser }) => {
  const username = 'qa' + Date.now();
  const guest = await browser.newContext();
  try {
    expect((await guest.request.get('/api/admin/login-logs')).status()).toBe(401);
    await guest.request.post('/api/auth/login', { data: { username: username, password: 'invalid123' } });
  } finally {
    await guest.close();
  }
  await page.goto('/admin?tab=login-logs');
  const today = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'));
  await page.getByTestId('login-logs-username').fill(username);
  await page.getByTestId('login-logs-status-failed').click();
  for (const side of ['start', 'end']) await page.getByTestId('login-logs-' + side + '-date').fill(today);
  await page.getByTestId('login-logs-submit').click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody')).toContainText('凭据错误');
  await page.getByTestId('login-logs-clear').click();
  await expect(page.locator('tbody')).toContainText('admin');
});

async function mockStatus(page: Page) {
  const model = {
    key: 'qa',
    displayName: '模拟模型',
    model: 'qa',
    provider: 'ollama',
    mode: 'local',
    connectionId: 'qa',
    reasoningEfforts: [],
  };
  await page.route('**/api/ai/status', (r) =>
    r.fulfill({ json: { ...model, models: [model], defaultKey: 'qa', enabled: true } }),
  );
}

test('08/09 模拟公开摘要和聊天，07 多色候选', async ({ page }) => {
  await mockStatus(page);
  let calls = 0;
  const svg =
    '<svg viewBox="0 0 24 24"><path fill="#ff0000" d="M1 1h8v8H1z"/><path fill="#0000ff" d="M12 12h8v8h-8z"/></svg>';
  await page.route('**/api/ai/generate', (r) => {
    const events =
      ++calls === 1
        ? [
            { type: 'reasoning', text: '本轮只讨论天气' },
            { type: 'reply', text: '晴天适合散步' },
          ]
        : [
            { type: 'concept', text: '双色方形' },
            {
              type: 'candidate',
              candidate: {
                id: 'qa',
                name: '双色方形',
                svg,
                suggestedSlug: 'qa-square',
                pathLength: 40,
                repaired: false,
              },
            },
          ];
    return r.fulfill({
      contentType: 'text/event-stream',
      body: [
        { type: 'started' },
        ...events,
        { type: 'done', mode: calls === 1 ? 'reply' : 'generate', rejectedCount: 0 },
      ]
        .map((e) => 'data: ' + JSON.stringify(e) + '\n\n')
        .join(''),
    });
  });
  await draft(page);
  await page.getByTestId('wb-ai-create-btn').click();
  const field = page.locator('textarea:visible').first();
  await field.fill('晴天适合做什么？');
  await field.press('Enter');
  await expect(page.getByTestId('ai-chat-turn')).toContainText('晴天适合散步');
  await expect(page.getByTestId('ai-reasoning-summary')).toContainText('本轮只讨论天气');
  await field.fill('生成红蓝双色方形图标');
  await field.press('Enter');
  await expect(page.locator('svg path[fill="#ff0000" i]').first()).toBeAttached();
  await expect(page.locator('svg path[fill="#0000ff" i]').first()).toBeAttached();
  expect(calls).toBe(2);
});

test('10 登录点按并发和减少动态效果', async ({ page, context }) => {
  await context.clearCookies();
  await page.goto('/login');
  const field = page.getByLabel('账号');
  await field.focus();
  const tiles = page.locator('#wall .tile');
  await expect(tiles.first()).toBeAttached();
  const positions = await tiles.evaluateAll((els) =>
    els
      .map((el) => {
        const b = el.getBoundingClientRect(),
          x = b.x + b.width / 2,
          y = b.y + b.height / 2;
        return { x, y, ok: el.contains(document.elementFromPoint(x, y)) };
      })
      .filter((p) => p.ok)
      .slice(0, 5),
  );
  expect(positions).toHaveLength(5);
  for (const p of positions) await page.mouse.click(p.x, p.y);
  await expect(field).toBeFocused();
  const peak = await page.evaluate(async () => {
    let max = 0;
    for (let i = 0; i < 100; i++) {
      const active = Array.from(document.querySelectorAll('#wall .tile')).filter((e) =>
        e
          .getAnimations()
          .some((a) =>
            (a.effect as KeyframeEffect).getKeyframes().some((k) => String(k.transform).includes('rotateX')),
          ),
      );
      max = Math.max(max, active.length);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return max;
  });
  expect(peak).toBe(3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('#wall .tile.lit')).toHaveCount(0);
  const { x, y } = positions[0]!;
  await page.mouse.click(x, y);
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('.tile')?.classList.contains('lit'),
      { x, y },
    ),
  ).toBe(true);
  await field.fill('qaabsent');
  await page.getByLabel('密码').fill('invalid123');
  await page.locator('#submit').click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('05 模拟图库，预览继承透明、官网与跨库同名真实入库', async ({ page }) => {
  const id = await draft(page);
  const url = 'https://github.com/tabler/tabler-icons';
  const items = ['tabler', 'qaicons'].map((prefix, i) => ({
    prefix,
    name: prefix,
    total: 2,
    authorName: prefix,
    authorUrl: i ? null : url,
    licenseTitle: 'MIT',
    tags: [],
    samples: ['home'],
    canEnable: true,
    enabled: false,
    localSynced: false,
    sourceId: null,
    activeSnapshotVer: 0,
    missingFields: [],
  }));
  const svg =
    '<svg viewBox="0 0 24 24"><g fill="none"><path d="M0 0h24v24H0z"/><path fill="#4285f4" d="M1 1h5v5H1z"/><path fill="#1967d2" d="M7 7h5v5H7z"/><path fill="#aecbfa" d="M13 13h5v5h-5z"/></g><path fill="transparent" d="M0 0h24v24H0z"/></svg>';
  let sync = 0,
    previews = 0;
  await page.route('**/api/sources', (r) => r.fulfill({ json: { sources: [], offlineMode: false } }));
  await page.route('**/api/sources/iconify/catalog*', (r) => r.fulfill({ json: { items } }));
  await page.route('**/api/sources/iconify/*/sync', (r) => {
    sync++;
    return r.fulfill({ json: { success: false, error: '模拟断网' } });
  });
  await page.route('**/api/sources/iconify/preview', (r) => {
    previews++;
    const first = r.request().postDataJSON().prefix === 'tabler';
    return r.fulfill({
      json: {
        query: '',
        total: 1,
        icons: [
          { name: 'home', svg: first ? svg : '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z"/></svg>' },
        ],
      },
    });
  });
  await page.getByTestId('wb-add-icon-btn').click();
  await page.getByRole('menuitem').nth(1).click();
  const pick = (s: string) => page.getByTestId('ext-unsynced-preview-btn').filter({ hasText: s });
  await expect(pick('tabler')).toBeVisible();
  expect(previews).toBe(0);
  await pick('tabler').click();
  const link = page.getByTestId('ext-source-official-link');
  await expect(link).toHaveAttribute('href', url);
  const tile = page.locator('.ext-tile');
  await expect(tile).toBeVisible();
  const colors = await tile.locator('path').evaluateAll((els) => els.map((e) => getComputedStyle(e).fill));
  expect(colors).toEqual([
    'none',
    'rgb(66, 133, 244)',
    'rgb(25, 103, 210)',
    'rgb(174, 203, 250)',
    'rgba(0, 0, 0, 0)',
  ]);
  await page.getByTestId('ext-multiselect-btn').click();
  await tile.click();
  await pick('qaicons').click();
  await expect(link).toHaveCount(0);
  await expect(tile).toHaveAttribute('title', /qaicons/);
  await tile.click();
  await pick('tabler').click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('ext-picked-summary')).toContainText('2');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    const footer = page.getByTestId('ext-footer');
    await expect(page.getByTestId('ext-commit-btn')).toBeInViewport();
    expect(await footer.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  }
  expect(sync).toBe(0);
  await page.getByTestId('ext-sync-library-btn').first().click();
  await expect.poll(() => sync).toBe(1);
  await page.getByTestId('ext-commit-btn').click();
  await expect
    .poll(async () => (await (await page.request.get('/api/projects/' + id + '/icons')).json()).icons.length)
    .toBe(2);
});

if (process.env.RINOVA_LIVE_ICONIFY === '1') {
  test('05 Google 原图真实在线预览', async ({ page }) => {
    await draft(page);
    await page.getByTestId('wb-add-icon-btn').click();
    await page.getByRole('menuitem').nth(1).click();
    const google = page.getByTestId('ext-unsynced-preview-btn').filter({ hasText: 'Google Cloud' });
    await expect(google).toBeVisible({ timeout: 15000 });
    await google.click();
    await page.getByTestId('ext-icon-search').fill('advanced-agent-modeling');
    const paths = page.locator('.ext-tile[title^="advanced-agent-modeling"] path');
    await expect(paths.first()).toBeAttached({ timeout: 15000 });
    const colors = await paths.evaluateAll((els) => els.map((e) => getComputedStyle(e).fill));
    expect(colors[0]).toBe('none');
    expect(colors).toEqual(
      expect.arrayContaining(['rgb(174, 203, 250)', 'rgb(102, 157, 246)', 'rgb(24, 90, 188)']),
    );
  });
  test('05 真实同步至本地', async ({ page }) => {
    test.setTimeout(70000);
    await draft(page);
    await page.getByTestId('wb-add-icon-btn').click();
    await page.getByRole('menuitem').nth(1).click();
    const button = page.getByRole('button', { name: /同步至本地 Google Cloud/ });
    await expect(button).toBeVisible({ timeout: 15000 });
    const request = page.waitForResponse('**/api/sources/iconify/gcp/sync', { timeout: 45000 });
    await button.click();
    const res = await request;
    await expect(page.getByTestId('ext-synced-group')).toContainText('Google Cloud');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.source.iconCount).toBeGreaterThan(0);
    const list = await (await page.request.get('/api/sources')).json();
    expect(list.sources).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: body.source.id, localSynced: true })]),
    );
  });
}

test('04/11 普通成员权限和版本已读持久化', async ({ page, browser }) => {
  const username = 'member' + Date.now();
  const created = await page.request.post('/api/admin/users', {
    data: { username, displayName: '测试成员', role: 'member' },
  });
  expect(created.status()).toBe(201);
  const data = await created.json();
  const member = await browser.newPage();
  try {
    const login = async () => {
      const r = await member.request.post('/api/auth/login', {
        data: { username, password: data.temporaryPassword ?? data.password },
      });
      expect(r.status()).toBe(200);
    };
    await login();
    expect((await member.request.get('/api/admin/login-logs')).status()).toBe(403);
    await member.goto('/admin?tab=login-logs');
    await expect(member).toHaveURL(/home/);
    await expect(member.getByText('登录日志')).toHaveCount(0);
    await member.goto('/profile');
    await expect(member.getByTestId('avatar-update-dot')).toBeVisible();
    await member.getByText('关于 Rinova Iconfont', { exact: true }).first().click();
    const dot = member.getByTestId('avatar-update-dot');
    await expect(member.getByTestId('about-release-date')).toHaveText('2026-12-23');
    await expect(member.getByTestId('about-version-tab-1.1.0')).toBeVisible();
    await expect(dot).toHaveCount(0);
    await member.request.post('/api/auth/logout');
    await login();
    await member.goto('/profile');
    await expect(member.getByTestId('profile-logout-btn')).toBeVisible();
    await expect(dot).toHaveCount(0);
  } finally {
    await member.close();
  }
});

test('07 单色改双色，模拟提案、真实保存并检查画布和草稿', async ({ page }) => {
  await mockStatus(page);
  const id = await draft(page);
  const mono = '<svg viewBox="0 0 24 24"><path d="M1 1h8v8H1z"/><path d="M12 12h8v8h-8z"/></svg>';
  const svg = mono.replace('<path d', '<path fill="#ff0000" d').replace('<path d', '<path fill="#0000ff" d');
  const response = await page.request.post('/api/projects/' + id + '/imports/commit', {
    data: { slug: 'qa-mono', displayName: '双块', svg: mono, keywords: [] },
  });
  expect(response.status()).toBe(201);
  await page.reload();
  await page.route('**/api/ai/edit-icon', (r) =>
    r.fulfill({
      contentType: 'text/event-stream',
      body: [
        { type: 'started' },
        { type: 'proposal', svg, summary: '保留轮廓，改红蓝双色', repaired: false },
        { type: 'done', mode: 'edit', rejectedCount: 0 },
      ]
        .map((e) => 'data: ' + JSON.stringify(e) + '\n\n')
        .join(''),
    }),
  );
  await page.locator('.specimen-stage').click();
  await page.getByTestId('inspector-ai-adjust-btn').click();
  const field = page.locator('textarea:visible').first();
  await field.fill('保留形状，左上改红、右下改蓝');
  await field.press('Enter');
  await page.locator('button:visible').filter({ hasText: '接受修改' }).first().click();
  await expect(page.getByTestId('ai-reasoning-summary')).toHaveCount(0);
  await expect(page.getByTestId('ai-canvas').locator('[fill="#ff0000" i]').first()).toBeAttached();
  await page.getByText('保存到草稿', { exact: true }).click();
  await expect(page.getByText('已保存到草稿', { exact: true }).first()).toBeVisible();
  await page.reload();
  const paths = page.locator('.specimen-stage path');
  await expect(paths.first()).toBeAttached();
  expect(await paths.evaluateAll((els) => els.map((e) => getComputedStyle(e).fill))).toEqual([
    'rgb(255, 0, 0)',
    'rgb(0, 0, 255)',
  ]);
});

test('11 个人中心打开关于后刷新仍显示更新日志', async ({ page }) => {
  await page.goto('/profile');
  await page.getByText('关于 Rinova Iconfont', { exact: true }).first().click();
  const current = page.getByTestId('about-version-tab-1.1.0');
  await expect(current).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('about-release-date')).toHaveText('2026-12-23');
  await expect(page.getByTestId('profile-about-panel')).not.toContainText('暂无可展示的更新日志');
  await expect(current).toBeVisible();
});

test('QA06-01 旧版直达、加载失败重试和已读隔离', async ({page,browser}) => {
  const username='release'+Date.now();
  const result=await page.request.post('/api/admin/users',{data:{username,displayName:'更新验收',role:'member'}});
  expect(result.status()).toBe(201);
  const {temporaryPassword}=await result.json();
  const member=await browser.newPage();
  try {
    const login=await member.request.post('/api/auth/login',{data:{username,password:temporaryPassword}});
    expect(login.status()).toBe(200);
    const adminStatus=async()=> (await (await page.request.get('/api/about/status')).json()).hasUnreadUpdate;
    const before=await adminStatus();
    await member.goto('/profile?tab=about&version=1.0.0');
    const dot=member.getByTestId('avatar-update-dot');
    await expect(member.getByTestId('about-version-tab-1.0.0')).toHaveAttribute('aria-selected','true');
    await expect(dot).toBeVisible();
    await member.route('**/api/about',r=>r.fulfill({status:503,json:{message:'测试暂时不可用'}}),{times:1});
    await member.goto('/profile?tab=about&version=1.1.0');
    await expect(member.getByTestId('about-retry-btn')).toBeVisible();
    expect((await (await member.request.get('/api/about/status')).json()).hasUnreadUpdate).toBe(true);
    await expect.soft(dot).toBeVisible();
    await member.getByTestId('about-retry-btn').click();
    await expect(member.getByTestId('about-version-tab-1.1.0')).toHaveAttribute('aria-selected','true');
    await expect(dot).toHaveCount(0);
    await member.reload();
    await expect(member.getByTestId('about-version-tab-1.1.0')).toBeVisible();
    await expect(dot).toHaveCount(0);
    expect(await adminStatus()).toBe(before);
  }finally{await member.close()}
});
