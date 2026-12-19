import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const SVG_UPLOAD =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 12l9-9 9 9"/><path d="M5 10v10h14V10"/></svg>';
const SVG_PASTE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/></svg>';

const LOCAL_JSON_SOURCE = {
  name: 'V11成员本地库',
  author: 'Rinova',
  license: 'MIT',
  icons: [
    {
      key: 'spark',
      displayName: '星火',
      body: '<path d="M12 2l2.4 7.2H22l-6 4.4 2.3 7.2L12 16.4 5.7 20.8 8 13.6 2 9.2h7.6z"/>',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      tags: ['spark', 'star'],
    },
  ],
};

let memberPassword = '';
let publishedProjectId = '';

async function assertCleanCopy(page: Page): Promise<void> {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\bR(?:0[1-9]|1[0-9]|2[0-6])\b/);
  expect(text).not.toMatch(
    /\b(?:SOURCE_OFFLINE_UNAVAILABLE|ICON_SLUG_CONFLICT|PROJECT_ARCHIVED|INVALID_INPUT|UNAUTHENTICATED)\b/,
  );
}

async function login(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('登录名').fill(username);
  await page.getByLabel('密码').fill(password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

test.describe.configure({ mode: 'serial' });

test('T02 & T05: 初始化、全局壳层、三套色系+夜间持久化、快捷键与精简平台管理', async ({ page }) => {
  // 全量 E2E 中本文件在既有回归之后执行，系统可能已初始化：未初始化走 setup，已初始化则登录
  const statusResponse = await page.request.get('/api/auth/status');
  const status = (await statusResponse.json()) as { initialized: boolean };
  if (!status.initialized) {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('显示昵称').fill(ADMIN.displayName);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: '完成初始化并进入' }).click();
  } else {
    await page.goto('/login');
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: /登录/ }).click();
  }
  await expect(page).toHaveURL(/\/home$/);

  // T02: BrandLogo + 3-item Masthead nav
  await expect(page.locator('.brand-mark[viewBox="0 0 32 32"]')).toBeVisible();
  const navLinks = page.locator('.mast-nav a');
  await expect(navLinks).toHaveCount(3);
  await expect(navLinks.nth(0)).toHaveText('首页');
  await expect(navLinks.nth(1)).toHaveText('项目管理');
  await expect(navLinks.nth(2)).toHaveText('平台管理');

  // T02: Palette keyboard shortcuts 1/2/3 + invert + persistence
  await expect(page.locator('body')).toHaveClass(/theme-slate/);
  await page.keyboard.press('2');
  await expect(page.locator('body')).toHaveClass(/theme-terracotta/);
  await page.keyboard.press('3');
  await expect(page.locator('body')).toHaveClass(/theme-sage/);
  await page.getByRole('button', { name: /夜间|切换夜间模式|明暗/ }).first().click();
  await expect(page.locator('body')).toHaveClass(/invert/);

  await page.reload();
  await expect(page.locator('body')).toHaveClass(/theme-sage/);
  await expect(page.locator('body')).toHaveClass(/invert/);

  // Reset to default slate light mode
  await page.keyboard.press('1');
  await page.getByRole('button', { name: /日间|夜间|切换夜间模式|明暗/ }).first().click();
  await expect(page.locator('body')).toHaveClass(/theme-slate/);
  await expect(page.locator('body')).not.toHaveClass(/invert/);

  // T02: Legacy route redirects
  await page.goto('/library');
  await expect(page).toHaveURL(/\/projects$/);
  await page.goto('/versions');
  await expect(page).toHaveURL(/\/projects$/);

  // T05: AdminView 3-tab simplification + offline sync toggle + create member
  await page.goto('/admin');
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0)).toHaveText('成员账号管理');
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toHaveText('备份与恢复');
  await expect(tabs.nth(2)).toHaveText('离线同步设置');
  await assertCleanCopy(page);

  // Create a normal member for later permission & member-source checks
  await page.getByRole('button', { name: '+ 创建成员账号' }).click();
  await page.getByLabel('登录名（创建后固定）').fill('member1');
  await page.getByLabel('显示昵称').fill('设计师小陈');
  await page.getByRole('button', { name: '创建账号' }).click();
  const pwCode = page.locator('.password-code');
  await expect(pwCode).toBeVisible();
  memberPassword = ((await pwCode.textContent()) ?? '').trim();
  expect(memberPassword.length).toBeGreaterThanOrEqual(8);
  await page.getByRole('button', { name: '我已保存，关闭' }).click();

  // Offline sync tab toggle + persistence
  await page.getByRole('tab', { name: '离线同步设置' }).click();
  await expect(page.getByText('当前运行态：联网在线')).toBeVisible();
  const syncSwitch = page.getByRole('switch', { name: '开启离线同步' });
  await expect(syncSwitch).toHaveAttribute('aria-checked', 'true');
  await syncSwitch.click();
  await expect(syncSwitch).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await page.getByRole('tab', { name: '离线同步设置' }).click();
  await expect(page.getByRole('switch', { name: '开启离线同步' })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('switch', { name: '开启离线同步' }).click();
  await expect(page.getByRole('switch', { name: '开启离线同步' })).toHaveAttribute('aria-checked', 'true');
});

test('DEF-01 / DEF-04 / DEF-05 复验：项目列表版本号、⋯ 菜单 Esc 关闭与 Tab 语义', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  // 本用例位于创建「品牌核心图标」之前，先准备一个已发布项目用于项目列表版本号核对
  const prep = await page.request.post('/api/projects', {
    data: { name: '版本号展示校验库', slug: 'version-label-check' },
  });
  expect(prep.status()).toBe(201);
  const prepId = ((await prep.json()) as { project: { id: string } }).project.id;
  const imp = await page.request.post('/api/projects/' + prepId + '/imports/commit', {
    data: {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>',
      slug: 'square',
      displayName: '方块',
      keywords: ['square'],
      fileName: 'square.svg',
    },
  });
  expect(imp.status()).toBe(201);
  const preview = await page.request.post('/api/projects/' + prepId + '/releases/preview');
  expect(preview.status()).toBe(200);
  const revision = ((await preview.json()) as { draftRevision: number }).draftRevision;
  const pub = await page.request.post('/api/projects/' + prepId + '/releases', {
    data: { expectedDraftRevision: revision, version: 'v1' },
  });
  expect([200, 201]).toContain(pub.status());

  // DEF-05：首页筛选 Tab 语义
  await page.goto('/home');
  for (const name of ['全部已发布', '活跃维护', '已归档历史库']) {
    await expect(page.getByRole('tab', { name: new RegExp('^' + name) })).toHaveCount(1);
  }
  await expect(page.getByRole('tab', { name: /^全部已发布/ })).toHaveAttribute('aria-selected', 'true');
  // DEF-01：首页卡片版本号为 v1，不出现 vv1
  const homeCard = page.locator('.lib-card', { hasText: '版本号展示校验库' });
  await expect(homeCard).toContainText(/\bv1\b/);
  await expect(page.locator('body')).not.toContainText(/vv\d/);

  await page.goto('/projects');
  for (const name of ['全部项目', '草稿未发布', '已发布活跃', '已归档']) {
    await expect(page.getByRole('tab', { name: new RegExp('^' + name) })).toHaveCount(1);
  }
  // DEF-01：项目列表版本号显示 v1，不出现 vv1
  const row = page.locator('.proj-row', { hasText: '版本号展示校验库' });
  await expect(row.locator('.stat-top')).toContainText(/\bv1\b/);
  await expect(page.locator('body')).not.toContainText(/vv\d/);

  // DEF-04 扩展：项目行 ⋯ 菜单支持 Esc 关闭
  await row.getByRole('button', { name: '更多操作' }).click();
  await expect(row.locator('.row-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row.locator('.row-menu')).toBeHidden();

  // DEF-05：工作台子视图与添加图标抽屉 Tab 语义
  await row.getByRole('button', { name: '进入工作台' }).first().click();
  await expect(page).toHaveURL(/\/workbench\/[0-9A-Z]{26}\/draft$/);
  await expect(page.getByRole('tab', { name: /^图标草稿/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /^版本管理/ })).toHaveAttribute('aria-selected', 'false');
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  const drawer = page.getByRole('dialog', { name: '添加图标到当前项目' });
  await expect(drawer.getByRole('tab', { name: '上传本地 SVG' })).toHaveAttribute('aria-selected', 'true');
  await drawer.getByRole('tab', { name: '引入外部图标' }).click();
  await expect(drawer.getByRole('tab', { name: '引入外部图标' })).toHaveAttribute('aria-selected', 'true');
  await expect(drawer.getByRole('tab', { name: '上传本地 SVG' })).toHaveAttribute('aria-selected', 'false');
});

test('T01 & T04: 项目管理、统一工作台三合一导入、单图统一保存/脏拦截、多选0态、发布与设置', async ({
  page,
  browser,
}) => {
  await login(page, ADMIN.username, ADMIN.password);

  // Create Published Project A via UI
  await page.goto('/projects');
  await expect(page.getByRole('heading', { name: '项目管理' })).toBeVisible();
  await page.getByRole('button', { name: '+ 新建项目' }).first().click();
  await page.getByLabel(/项目名称/).fill('品牌核心图标');
  await page.getByLabel(/英文标识/).fill('brand-core');
  await page.getByRole('button', { name: '创建并进入工作台' }).click();
  await expect(page).toHaveURL(/\/workbench\/[0-9A-Z]{26}\/draft$/);
  publishedProjectId = page.url().match(/\/workbench\/([0-9A-Z]{26})\/draft$/)?.[1] ?? '';
  expect(publishedProjectId).toBeTruthy();

  // Create draft-only project B via API
  const draftRes = await page.request.post('/api/projects', {
    data: { name: '纯草稿试验库', slug: 'draft-only-lab', description: '尚未发布' },
  });
  expect(draftRes.status()).toBe(201);

  // Verify legacy project redirects
  await page.goto('/projects/' + publishedProjectId);
  await expect(page).toHaveURL(new RegExp('/workbench/' + publishedProjectId + '/draft$'));
  await page.goto('/projects/' + publishedProjectId + '/versions');
  await expect(page).toHaveURL(new RegExp('/workbench/' + publishedProjectId + '/versions$'));

  // Verify member-level /api/sources/local-json & admin-only offline-sync guard using member context
  const origin = new URL(page.url()).origin;
  const memberCtx = await browser.newContext({ baseURL: origin });
  const memberPage = await memberCtx.newPage();
  await login(memberPage, 'member1', memberPassword);
  await expect(memberPage.locator('.mast-nav a')).toHaveCount(2);
  const forbiddenSync = await memberPage.request.get('/api/admin/settings/offline-sync');
  expect(forbiddenSync.status()).toBe(403);
  const uploadLocalRes = await memberPage.request.post('/api/sources/local-json', {
    multipart: {
      file: {
        name: 'v11-member-local.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(LOCAL_JSON_SOURCE)),
      },
    },
  });
  expect(uploadLocalRes.status()).toBe(201);
  await memberCtx.close();

  // Back to workbench draft of Project A
  await page.goto('/workbench/' + publishedProjectId + '/draft');

  // Quick project switcher Popover
  await page.locator('.switcher-trigger').first().click();
  await expect(page.locator('.switcher-pop')).toContainText('纯草稿试验库');
  // DEF-04 复验：Esc 关闭项目快速切换器
  await page.keyboard.press('Escape');
  await expect(page.locator('.switcher-pop')).toBeHidden();

  // AddIconDrawer 1: Upload local SVG
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  const drawer = page.locator('.drawer');
  await expect(drawer).toBeVisible();
  await drawer.locator('input[type="file"]').setInputFiles({
    name: 'home-glyph.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(SVG_UPLOAD),
  });
  await drawer.getByRole('button', { name: /确认导入/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.glyph-cell')).toHaveCount(1);

  // AddIconDrawer 2: Paste SVG source
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole('tab', { name: '粘贴 SVG 源码' }).click();
  await drawer.locator('textarea').fill(SVG_PASTE);
  await drawer.getByRole('button', { name: '安全校验并预览' }).click();
  await drawer.getByLabel('英文标识').fill('search-lens');
  await drawer.getByLabel('显示名称').fill('放大镜');
  await drawer.getByRole('button', { name: '确认导入' }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);

  // AddIconDrawer 3: External / local JSON source import
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole('tab', { name: '引入外部图标' }).click();
  await drawer.getByPlaceholder(/搜索/).fill('spark');
  await drawer.getByRole('button', { name: /搜索/ }).click();
  const extCard = drawer.locator('.ext-cell').first();
  await expect(extCard).toBeVisible();
  await extCard.click();
  await drawer.getByRole('button', { name: /确认引入/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.glyph-cell')).toHaveCount(3);

  // IconDrawer: single save button + dirty close interception
  await page.locator('.glyph-cell', { hasText: '放大镜' }).click();
  const iconDrawer = page.locator('.drawer');
  await expect(iconDrawer).toBeVisible();
  await iconDrawer.getByRole('button', { name: '旋转 90°' }).click();
  await iconDrawer.getByRole('button', { name: '基础属性与代码' }).click();
  const nameInput = iconDrawer.getByLabel(/显示名称/);
  await nameInput.fill('光学放大镜');
  await expect(iconDrawer.getByText('未保存修改')).toBeVisible();
  await iconDrawer.getByRole('button', { name: '关闭' }).last().click();
  await expect(page.getByText('尚未保存当前修改')).toBeVisible();
  await page.getByRole('button', { name: '返回继续编辑' }).click();
  await iconDrawer.getByRole('button', { name: '保存更改' }).click();
  await expect(page.locator('.glyph-cell', { hasText: '光学放大镜' })).toBeVisible();
  await iconDrawer.getByRole('button', { name: '关闭' }).last().click();

  // BatchBar: 0-selected immediately visible
  await page.getByRole('button', { name: /多选/ }).click();
  const batchBar = page.locator('.batch-bar');
  await expect(batchBar).toBeVisible();
  await expect(batchBar).toContainText('已选 0 项');
  await batchBar.getByRole('button', { name: /全选当前筛选/ }).click();
  await expect(batchBar).toContainText('已选 3 项');
  await batchBar.getByRole('button', { name: '反选' }).click();
  await expect(batchBar).toContainText('已选 0 项');
  await batchBar.getByRole('button', { name: '退出多选' }).click();
  await expect(batchBar).toBeHidden();

  // Publish v1.0.0
  await page.getByRole('button', { name: /发布版本|发布新版本/ }).click();
  const pubModal = page.locator('.modal');
  await expect(pubModal).toBeVisible();
  await pubModal.getByRole('button', { name: /确认发布/ }).click();
  await expect(pubModal).toBeHidden({ timeout: 20_000 });

  // Workbench Versions Panel (master-detail)
  await page.locator('.wb-tab', { hasText: '版本管理' }).click();
  await expect(page).toHaveURL(new RegExp('/workbench/' + publishedProjectId + '/versions$'));
  await expect(page.locator('h2.vd-ver')).toHaveText('v1');
  await expect(page.locator('.tl-ver').first()).toHaveText('v1');
  await expect(page.getByRole('button', { name: /发布新版本/ })).toContainText('(当前 v1)');
  await expect(page.locator('body')).not.toContainText(/vv\d/);
  await assertCleanCopy(page);

  // Workbench Settings Panel: update description (T01)
  await page.locator('.wb-tab', { hasText: '项目设置' }).click();
  await expect(page).toHaveURL(new RegExp('/workbench/' + publishedProjectId + '/settings$'));
  const descInput = page.getByPlaceholder(/简要描述项目的业务用途/);
  await descInput.fill('团队统一品牌核心矢量图标库');
  await page.getByRole('button', { name: /保存基础信息|保存设置/ }).first().click();
  await expect(page.getByText(/已保存/)).toBeVisible();
});

test('T03: 消费态首页广场（隐藏纯草稿/卡片墙）与项目使用页（零编辑按钮/指南/放大镜/批量导出）及归档徽标', async ({
  page,
}) => {
  await login(page, ADMIN.username, ADMIN.password);

  // HomeGalleryView: published project visible, draft-only project hidden
  await expect(page.getByRole('heading', { name: /团队统一/ })).toBeVisible();
  // 全量回归时首页可能已有其他已发布项目，按项目名定位目标卡片
  const cards = page.locator('.lib-card', { hasText: '品牌核心图标' });
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('品牌核心图标');
  await expect(cards.first()).toContainText(/\bv1\b/);
  await expect(page.locator('body')).not.toContainText(/vv\d/);
  await expect(page.locator('body')).not.toContainText('纯草稿试验库');
  await assertCleanCopy(page);

  // Click into ProjectUsageView
  await cards.first().click();
  await expect(page).toHaveURL(new RegExp('/use/' + publishedProjectId + '$'));
  await expect(page.getByRole('heading', { name: '品牌核心图标' })).toBeVisible();
  // DEF-01 复验：使用页版本下拉不出现双 v
  await expect(page.locator('.vp-select').getByRole('combobox')).toContainText('v1（最新）');
  await expect(page.locator('.vp-select').getByRole('combobox')).not.toContainText('vv1');

  // DEF-07 复验：使用页分组筛选 Tab 语义与切换
  const usageTabs = page.locator('.group-tabs[role="tablist"][aria-label="分组筛选"]');
  await expect(usageTabs).toHaveCount(1);
  const usageTabCount = await usageTabs.getByRole('tab').count();
  expect(usageTabCount).toBeGreaterThanOrEqual(2);
  await expect(usageTabs.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');
  await usageTabs.getByRole('tab').nth(1).click();
  await expect(usageTabs.getByRole('tab').nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(usageTabs.getByRole('tab').first()).toHaveAttribute('aria-selected', 'false');
  await usageTabs.getByRole('tab').first().click();
  await expect(usageTabs.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');

  // Zero production buttons
  await expect(page.getByRole('button', { name: /添加图标/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /发布版本|发布新版本/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '保存更改' })).toHaveCount(0);

  // Install Guide Drawer
  await page.getByRole('button', { name: '使用与安装指南' }).click();
  await expect(page.locator('.drawer')).toBeVisible();
  await expect(page.locator('.drawer')).toContainText('@import "./iconfont.css"');
  await expect(page.locator('.drawer')).toContainText('THIRD_PARTY_LICENSES.txt');
  await expect(page.locator('.drawer')).toContainText('MIT');
  await expect(page.locator('.drawer')).toHaveAttribute('aria-label', '使用与安装指南 · v1');
  await page.locator('.drawer').getByRole('button', { name: /关闭|×/ }).first().click();

  // Optical magnifier on hover + read-only icon drawer
  const firstGlyph = page.locator('.glyph-cell').first();
  await firstGlyph.hover();
  await expect(page.locator('.opt-mag, .magnifier')).toBeVisible();
  await firstGlyph.click();
  await expect(page.locator('.drawer')).toBeVisible();
  await expect(page.locator('.drawer').getByRole('button', { name: '保存更改' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // 0-selected batch export bar
  await page.getByRole('button', { name: '批量导出' }).click();
  const batchBar = page.locator('.batch-bar');
  await expect(batchBar).toBeVisible();
  await expect(batchBar).toContainText('已选 0 项');
  await batchBar.getByRole('button', { name: /全选当前筛选/ }).click();
  await expect(batchBar).toContainText('已选 3 项');
  await batchBar.getByRole('button', { name: '退出多选' }).click();
  await assertCleanCopy(page);

  // Archive project via settings -> verify workbench read-only banner + Home archived badge
  await page.goto('/workbench/' + publishedProjectId + '/settings');
  await page.getByRole('button', { name: '归档项目' }).click();
  const modal = page.locator('.modal');
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: '确认' }).click();
  await expect(page.locator('.archived-banner')).toBeVisible();

  await page.goto('/workbench/' + publishedProjectId + '/draft');
  await expect(page.locator('.archived-banner, .readonly-banner')).toBeVisible();
  await expect(page.getByRole('button', { name: /添加图标/ }).first()).toBeDisabled();

  await page.goto('/home');
  await expect(page.locator('.lib-card', { hasText: '品牌核心图标' })).toContainText('已归档');
});

