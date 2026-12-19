import { expect, test, type Page } from '@playwright/test';

// V1.0 核心回归（M1）——第 2 轮回归测试适配 V1.1 路由与界面（DEF-03）
// 保留原有回归价值：初始化、登录、路由守卫、成员权限、个人资料、项目/分组/导入/搜索/共享浏览。

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const SVG_HOME =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>';
const SVG_SEARCH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/></svg>';
const SVG_CROWN =
  '<svg viewBox="0 0 24 24"><polygon points="2,18 5,6 12,13 19,6 22,18"/></svg>';
const SVG_UNSAFE =
  '<svg viewBox="0 0 24 24"><script>alert(1)<\/script><path d="M0 0h1"/></svg>';

let linxiPassword = '';
let chenmoPassword = '';

async function login(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('登录名').fill(username);
  await page.getByLabel('密码').fill(password);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

async function logout(page: Page): Promise<void> {
  await page.locator('button[aria-haspopup="menu"]').click();
  await page.locator('.popover .pop-item.danger').click();
  await expect(page).toHaveURL(/\/login$/);
}

async function createMemberAsAdmin(
  page: Page,
  username: string,
  displayName: string,
): Promise<string> {
  await page.getByRole('button', { name: '+ 创建成员账号' }).click();
  await expect(page.locator('.modal')).toBeVisible();
  await page.getByLabel('登录名（创建后固定）').fill(username);
  await page.getByLabel('显示昵称').fill(displayName);
  await page.getByRole('button', { name: '创建账号' }).click();
  const code = page.locator('.password-code');
  await expect(code).toBeVisible();
  const password = (await code.textContent())?.trim() ?? '';
  expect(password).toHaveLength(12);
  await page.getByRole('button', { name: '我已保存，关闭' }).click();
  await expect(page.locator('.modal')).toBeHidden();
  return password;
}

async function openAddDrawer(page: Page) {
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  const drawer = page.getByRole('dialog', { name: '添加图标到当前项目' });
  await expect(drawer).toBeVisible();
  return drawer;
}

test.describe.configure({ mode: 'serial' });

test('A. 初始化、登录与路由守卫', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole('heading', { name: '创建首个管理员' })).toBeVisible();

  await page.getByRole('button', { name: '完成初始化并进入' }).click();
  await expect(page.getByText('登录名长度需为 2–32 个字符')).toBeVisible();

  await page.getByLabel('登录名').fill('Admin');
  await page.getByLabel('显示昵称').fill(' 管理员 ');
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: '完成初始化并进入' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.locator('.mast-nav')).toContainText('平台管理');
  await expect(page.locator('button[aria-haspopup="menu"]')).toContainText('管理员');

  await logout(page);
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill('wrong-password');
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page.locator('.form-error')).toContainText('账号或密码错误');

  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page).toHaveURL(/\/home$/);

  await logout(page);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login\?redirect=\/admin$/);
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: '平台管理' })).toBeVisible();
});

test('C. 管理员创建成员、权限隔离、停用与重置密码', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  await page.getByRole('link', { name: '平台管理' }).click();
  await expect(page).toHaveURL(/\/admin$/);

  linxiPassword = await createMemberAsAdmin(page, 'linxi', '林溪');
  chenmoPassword = await createMemberAsAdmin(page, 'chenmo', '陈默');
  await expect(page.locator('.member-list')).toContainText('@linxi');
  await expect(page.locator('.member-list')).toContainText('@chenmo');

  await page.getByRole('button', { name: '+ 创建成员账号' }).click();
  await page.getByLabel('登录名（创建后固定）').fill('linxi');
  await page.getByLabel('显示昵称').fill('重复账号');
  await page.getByRole('button', { name: '创建账号' }).click();
  await expect(page.locator('.modal .field-error')).toContainText('登录名已存在');
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.locator('.modal')).toBeHidden();

  const origin = new URL(page.url()).origin;
  const memberContext = await browser.newContext({ baseURL: origin });
  const memberPage = await memberContext.newPage();
  await login(memberPage, 'linxi', linxiPassword);
  await expect(memberPage.locator('.mast-nav')).not.toContainText('平台管理');
  await memberPage.goto('/admin');
  await expect(memberPage).toHaveURL(/\/home$/);
  await memberContext.close();

  const chenmoOldPassword = chenmoPassword;
  const chenmoContext = await browser.newContext({ baseURL: origin });
  const chenmoPage = await chenmoContext.newPage();
  await login(chenmoPage, 'chenmo', chenmoOldPassword);

  const chenmoRow = page.locator('.member-list .row-line', { hasText: '@chenmo' });
  await chenmoRow.getByRole('button', { name: '停用账号' }).click();
  await expect(page.locator('.modal')).toContainText('停用成员账号');
  await page.getByRole('button', { name: '确认停用' }).click();
  await expect(chenmoRow).toContainText('已停用');
  await expect(page.locator('.toast').filter({ hasText: '账号已停用' })).toBeVisible();

  await chenmoPage.reload();
  await expect(chenmoPage).toHaveURL(/\/login/);
  await chenmoContext.close();

  const blockedContext = await browser.newContext({ baseURL: origin });
  const blockedPage = await blockedContext.newPage();
  await blockedPage.goto('/login');
  await blockedPage.getByLabel('登录名').fill('chenmo');
  await blockedPage.getByLabel('密码').fill(chenmoOldPassword);
  await blockedPage.getByRole('button', { name: /登录工作台/ }).click();
  await expect(blockedPage.locator('.form-error')).toContainText('该账号已被管理员停用');
  await blockedContext.close();

  await chenmoRow.getByRole('button', { name: '恢复启用' }).click();
  await page.getByRole('button', { name: '确认启用' }).click();
  await expect(chenmoRow).toContainText('正常');

  await chenmoRow.getByRole('button', { name: '重置密码' }).click();
  await page.getByRole('button', { name: '确认重置' }).click();
  const newPassword = (await page.locator('.password-code').textContent())?.trim() ?? '';
  expect(newPassword).toHaveLength(12);
  await page.getByRole('button', { name: '我已保存，关闭' }).click();
  chenmoPassword = newPassword;

  const resetContext = await browser.newContext({ baseURL: origin });
  const resetPage = await resetContext.newPage();
  await resetPage.goto('/login');
  await resetPage.getByLabel('登录名').fill('chenmo');
  await resetPage.getByLabel('密码').fill(chenmoOldPassword);
  await resetPage.getByRole('button', { name: /登录工作台/ }).click();
  await expect(resetPage.locator('.form-error')).toContainText('账号或密码错误');
  await resetPage.getByLabel('登录名').fill('chenmo');
  await resetPage.getByLabel('密码').fill(chenmoPassword);
  await resetPage.getByRole('button', { name: /登录工作台/ }).click();
  await expect(resetPage).toHaveURL(/\/home$/);
  await resetContext.close();
});

test('B. 个人资料、头像与修改密码', async ({ page }) => {
  const previousPassword = linxiPassword;
  await login(page, 'linxi', previousPassword);
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: '个人资料与密码' })).toBeVisible();
  await expect(page.getByLabel('登录名（固定不可改）')).toBeDisabled();
  await expect(page.getByLabel('登录名（固定不可改）')).toHaveValue('linxi');
  await expect(page.getByLabel('显示昵称')).toHaveValue('林溪');

  await page.getByLabel('显示昵称').fill('林溪溪');
  await page.getByRole('button', { name: '保存昵称' }).click();
  await expect(page.locator('.toast').filter({ hasText: '昵称已保存' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('显示昵称')).toHaveValue('林溪溪');
  await expect(page.locator('button[aria-haspopup="menu"]')).toContainText('林溪溪');

  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('rinova-e2e-avatar'),
  ]);
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('.toast').filter({ hasText: '头像已更新' })).toBeVisible();
  const avatarImg = page.locator('.avatar img');
  await expect(avatarImg).toBeVisible();
  const avatarSrc = await avatarImg.getAttribute('src');
  expect(avatarSrc).toMatch(/^\/api\/avatars\/.+\.png(?:\?v=\d+)?$/);
  expect((await page.request.get(avatarSrc!)).status()).toBe(200);

  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(
    page.locator('.toast.toast-danger').filter({ hasText: '头像仅支持 PNG、JPEG、WebP 格式' }),
  ).toBeVisible();

  await page.getByLabel('当前密码').fill('wrong-password');
  await page.getByLabel('新密码').fill('linxi-new-456');
  await page.getByRole('button', { name: '保存密码修改' }).click();
  await expect(
    page.locator('.field-error').filter({ hasText: '当前密码错误，修改失败' }),
  ).toBeVisible();

  await page.getByLabel('当前密码').fill(previousPassword);
  await page.getByLabel('新密码').fill('linxi-new-456');
  await page.getByRole('button', { name: '保存密码修改' }).click();
  await expect(page.locator('.toast').filter({ hasText: '密码已修改' })).toBeVisible();
  await expect(page.getByLabel('当前密码')).toHaveValue('');
  linxiPassword = 'linxi-new-456';

  await logout(page);
  await page.getByLabel('登录名').fill('linxi');
  await page.getByLabel('密码').fill(previousPassword);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page.locator('.form-error')).toContainText('账号或密码错误');
  await page.getByLabel('登录名').fill('linxi');
  await page.getByLabel('密码').fill(linxiPassword);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.locator('button[aria-haspopup="menu"]')).toContainText('林溪溪');
  await page.goto('/profile');
  await expect(page.getByLabel('显示昵称')).toHaveValue('林溪溪');
  await expect(page.locator('.avatar img')).toBeVisible();
});

test('D/E/F/G. 项目、分组、导入、搜索与共享浏览', async ({ page, browser }) => {
  await login(page, 'linxi', linxiPassword);
  await page.goto('/projects');
  await expect(page.getByRole('heading', { name: '项目管理' })).toBeVisible();
  await expect(page.locator('.empty-card')).toContainText('还没有任何项目');

  await page.getByRole('button', { name: '+ 新建项目' }).first().click();
  await page.getByLabel('项目名称').fill('管理后台');
  await page.getByLabel('英文标识（选填）').fill('admin-console');
  await page.getByRole('button', { name: '创建并进入工作台' }).click();
  await expect(page).toHaveURL(/\/workbench\/[0-9A-Z]{26}\/draft$/);
  await expect(page.locator('.wb-title')).toContainText('管理后台');
  await expect(page.locator('.head-title-row')).toContainText('admin-console');
  await expect(page.locator('.head-title-row')).toContainText('草稿未发布');
  const projectUrl = page.url();
  const projectId = projectUrl.match(/\/workbench\/([0-9A-Z]{26})\/draft$/)?.[1] ?? '';

  for (const name of ['导航', '操作']) {
    await page.getByRole('button', { name: '+ 分组' }).click();
    await page.getByLabel('分组名称').fill(name);
    await page.locator('.modal').getByRole('button', { name: '确认', exact: true }).click();
    await expect(page.locator('.modal')).toBeHidden();
  }
  await expect(page.locator('.group-bar')).toContainText('导航 0');
  await expect(page.locator('.group-bar')).toContainText('操作 0');

  // DEF-07 复验：工作台分组筛选 Tab 语义；新建/重命名/删除按钮位于 tablist 之外
  const groupTabs = page.locator('.group-tabs[role="tablist"][aria-label="分组筛选"]');
  await expect(groupTabs).toHaveCount(1);
  await expect(groupTabs.getByRole('tab')).toHaveCount(4);
  // 新建分组后视图停留在新建的分组（既有行为），故「操作」为选中态
  await expect(groupTabs.getByRole('tab', { name: /^操作/ })).toHaveAttribute('aria-selected', 'true');
  await expect(groupTabs.getByRole('tab', { name: /^全部/ })).toHaveAttribute('aria-selected', 'false');
  await expect(groupTabs.getByRole('button', { name: '+ 分组' })).toHaveCount(0);
  await groupTabs.getByRole('tab', { name: /^导航/ }).click();
  await expect(groupTabs.getByRole('tab', { name: /^导航/ })).toHaveAttribute('aria-selected', 'true');
  await expect(groupTabs.getByRole('tab', { name: /^全部/ })).toHaveAttribute('aria-selected', 'false');
  // 重命名分组
  await page.getByRole('button', { name: '重命名', exact: true }).click();
  await page.getByLabel('分组名称').fill('导航栏');
  await page.locator('.modal').getByRole('button', { name: '确认', exact: true }).click();
  await expect(page.locator('.modal')).toBeHidden();
  await expect(groupTabs.getByRole('tab', { name: /^导航栏/ })).toBeVisible();
  await page.getByRole('button', { name: '重命名', exact: true }).click();
  await page.getByLabel('分组名称').fill('导航');
  await page.locator('.modal').getByRole('button', { name: '确认', exact: true }).click();
  await expect(page.locator('.modal')).toBeHidden();
  await expect(groupTabs.getByRole('tab', { name: /^导航 /})).toBeVisible();
  await groupTabs.getByRole('tab', { name: /^全部/ }).click();
  await expect(groupTabs.getByRole('tab', { name: /^全部/ })).toHaveAttribute('aria-selected', 'true');

  // 粘贴源码导入 home -> 导航
  let drawer = await openAddDrawer(page);
  await drawer.getByRole('tab', { name: '粘贴 SVG 源码' }).click();
  await drawer.locator('textarea').fill(SVG_HOME);
  await drawer.getByRole('button', { name: '安全校验并预览' }).click();
  await expect(drawer.locator('.paste-result')).toBeVisible();
  await drawer.getByLabel('英文标识').fill('home');
  await drawer.getByLabel('显示名称').fill('首页');
  await drawer.getByRole('combobox', { name: '导入分组' }).click();
  await page.getByRole('listbox').getByRole('option', { name: '导航' }).click();
  await drawer.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.toast').filter({ hasText: '已导入「首页」' })).toBeVisible();
  // 新建分组后视图停留在该分组筛选，切回「全部」再核对草稿网格
  await page.locator('.group-bar .g-tab').first().click();
  await expect(page.locator('.glyph-cell')).toHaveCount(1);
  await expect(page.locator('.glyph-cell')).toContainText('首页');
  await expect(page.locator('.g-tab').filter({ hasText: '全部 1' })).toBeVisible();
  await expect(page.locator('.g-tab').filter({ hasText: '导航 1' })).toBeVisible();

  // 为关键词检索回归补充关键词（V1.1 粘贴导入不含关键词字段，改在单图抽屉维护）
  await page.locator('.glyph-cell', { hasText: 'home' }).click();
  const iconDrawer = page.locator('.drawer', { hasText: '基础属性与代码' });
  await expect(iconDrawer).toBeVisible();
  await iconDrawer.getByRole('button', { name: '基础属性与代码' }).click();
  await iconDrawer.getByLabel('搜索关键词（逗号分隔）').fill('主页, house, 主页');
  await iconDrawer.getByRole('button', { name: '保存更改' }).click();
  await expect(page.locator('.toast').filter({ hasText: '已保存更改' })).toBeVisible();
  await iconDrawer.getByRole('button', { name: '关闭' }).last().click();
  await expect(iconDrawer).toBeHidden();

  // 上传本地 SVG 导入 search -> 操作
  drawer = await openAddDrawer(page);
  await drawer.getByRole('tab', { name: '上传本地 SVG' }).click();
  await drawer.locator('input[type="file"]').setInputFiles({
    name: 'search.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(SVG_SEARCH),
  });
  await expect(drawer.locator('.import-row')).toHaveCount(1);
  await expect(drawer.locator('.import-row').getByPlaceholder('英文标识')).toHaveValue('search');
  await drawer.locator('.import-row').getByPlaceholder('显示名称').fill('搜索');
  await drawer.getByRole('combobox', { name: '导入分组' }).click();
  await page.getByRole('listbox').getByRole('option', { name: '操作' }).click();
  await drawer.getByRole('button', { name: /确认导入 \(1\)/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);
  await expect(page.locator('.g-tab').filter({ hasText: '全部 2' })).toBeVisible();
  await expect(page.locator('.g-tab').filter({ hasText: '操作 1' })).toBeVisible();

  await page.locator('.glyph-cell', { hasText: 'search' }).click();
  await expect(iconDrawer).toBeVisible();
  await iconDrawer.getByRole('button', { name: '基础属性与代码' }).click();
  await iconDrawer.getByLabel('搜索关键词（逗号分隔）').fill('查找');
  await iconDrawer.getByRole('button', { name: '保存更改' }).click();
  await expect(page.locator('.toast').filter({ hasText: '已保存更改' }).last()).toBeVisible();
  await iconDrawer.getByRole('button', { name: '关闭' }).last().click();
  await expect(iconDrawer).toBeHidden();

  // 悬停光学放大镜显示来源
  await page.locator('.glyph-cell', { hasText: 'search' }).hover();
  await expect(page.locator('.magnifier .mag-code')).toContainText('.icon-search');
  await expect(page.locator('.magnifier .mag-sub')).toContainText('search.svg');
  await page.locator('.glyph-cell', { hasText: 'home' }).hover();
  await expect(page.locator('.magnifier .mag-code')).toContainText('.icon-home');
  await expect(page.locator('.magnifier .mag-sub')).toContainText('粘贴源码');

  const search = page.locator('.ruler-search');
  await search.fill('house');
  await expect(page.locator('.glyph-cell')).toHaveCount(1);
  await expect(page.locator('.glyph-cell')).toContainText('home');
  await search.fill('搜索');
  await expect(page.locator('.glyph-cell')).toHaveCount(1);
  await expect(page.locator('.glyph-cell')).toContainText('search');
  await search.fill('zzz');
  await expect(page.locator('.empty-card')).toContainText('当前筛选条件下没有图标');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);

  await page.locator('.g-tab').filter({ hasText: '导航 1' }).click();
  await expect(page.locator('.glyph-cell')).toHaveCount(1);
  await expect(page.locator('.glyph-cell')).toContainText('home');
  await page.locator('.g-tab').filter({ hasText: '未分组 0' }).click();
  await expect(page.locator('.empty-card')).toContainText('当前筛选条件下没有图标');
  await page.locator('.g-tab').filter({ hasText: '全部 2' }).click();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);

  // 预览底色与前景色切换
  await expect(page.locator('.matrix')).toHaveClass(/bg-white/);
  await page.getByRole('button', { name: '柔纸底' }).click();
  await expect(page.locator('.matrix')).toHaveClass(/bg-paper/);
  await page.getByRole('button', { name: '纯白' }).click();
  await expect(page.locator('.matrix')).toHaveClass(/bg-white/);
  const colorBefore = await page.locator('.glyph-cell .cell-stage').first().getAttribute('style');
  await page.locator('.ruler-tools .btn-sm').filter({ hasText: '墨色' }).click();
  await expect(page.locator('.ruler-tools')).toContainText('主色');
  const colorAfter = await page.locator('.glyph-cell .cell-stage').first().getAttribute('style');
  expect(colorAfter).not.toBe(colorBefore);

  // 不安全 SVG 拦截
  drawer = await openAddDrawer(page);
  await drawer.getByRole('tab', { name: '粘贴 SVG 源码' }).click();
  await drawer.locator('textarea').fill(SVG_UNSAFE);
  await drawer.getByRole('button', { name: '安全校验并预览' }).click();
  await expect(drawer.locator('.form-error')).toContainText('SVG 包含不允许的元素 <script>');
  await expect(drawer.getByRole('button', { name: '确认导入', exact: true })).toBeDisabled();
  await drawer.getByRole('button', { name: '取消' }).click();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);

  // 英文标识冲突提示
  drawer = await openAddDrawer(page);
  await drawer.getByRole('tab', { name: '粘贴 SVG 源码' }).click();
  await drawer.locator('textarea').fill(SVG_CROWN);
  await drawer.getByRole('button', { name: '安全校验并预览' }).click();
  await expect(drawer.locator('.paste-result')).toBeVisible();
  await drawer.getByLabel('英文标识').fill('home');
  await drawer.getByRole('button', { name: '安全校验并预览' }).click();
  await expect(drawer.getByText('标识已存在（将覆盖）')).toBeVisible();
  await drawer.getByRole('button', { name: '取消' }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);

  // 删除分组：组内图标移至未分组
  await page.locator('.g-tab').filter({ hasText: '导航 1' }).click();
  await expect(page.locator('.group-tabs').getByRole('tab', { name: /^导航/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '删除分组' }).click();
  await page.locator('.modal').getByRole('button', { name: '确认删除' }).click();
  await expect(page.locator('.toast').filter({ hasText: '已删除分组，组内图标已移至未分组' })).toBeVisible();
  await expect(page.locator('.g-tab').filter({ hasText: '全部 2' })).toBeVisible();
  await expect(page.locator('.g-tab').filter({ hasText: '操作 1' })).toBeVisible();
  await expect(page.locator('.g-tab').filter({ hasText: '未分组 1' })).toBeVisible();
  await page.locator('.g-tab').filter({ hasText: '全部 2' }).click();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);

  // 返回项目管理，改名（V1.1 改名入口在工作台「项目设置」）
  await page.locator('.crumb-link', { hasText: '项目管理' }).click();
  await expect(page).toHaveURL(/\/projects$/);
  const row = page.locator('.proj-row', { hasText: '管理后台' });
  await expect(row).toContainText('admin-console');
  await expect(row).toContainText('纯草稿 · 未上架首页');
  await expect(row.locator('.stat-top')).toContainText('2 枚');
  await row.getByRole('button', { name: '更多操作' }).click();
  await row.getByRole('menuitem', { name: '项目设置' }).click();
  await expect(page).toHaveURL(new RegExp('/workbench/' + projectId + '/settings$'));
  await page.getByLabel('项目名称').fill('新管理后台');
  await page.getByRole('button', { name: '保存基础信息' }).click();
  await expect(page.locator('.toast').filter({ hasText: '已保存项目基础信息' })).toBeVisible();
  await page.goto('/projects');
  await expect(page.locator('.proj-row .proj-name')).toHaveText('新管理后台');
  const projectSearch = page.getByLabel('搜索项目');
  await projectSearch.fill('新管理');
  await expect(page.locator('.proj-row')).toHaveCount(1);
  await projectSearch.fill('不存在的项目');
  await expect(page.locator('.empty-card')).toContainText('没有匹配当前筛选条件的项目');
  await page.getByRole('button', { name: '恢复显示全部' }).click();
  await expect(page.locator('.proj-row')).toHaveCount(1);

  // 旧路由 /projects/:id 兼容重定向到工作台
  await page.goto('/projects/' + projectId);
  await expect(page).toHaveURL(new RegExp('/workbench/' + projectId + '/draft$'));
  await expect(page.locator('.glyph-cell')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);
  await expect(page.locator('.wb-title')).toHaveText('新管理后台');

  // 其他成员共享浏览
  const origin = new URL(page.url()).origin;
  const otherContext = await browser.newContext({ baseURL: origin });
  const otherPage = await otherContext.newPage();
  await login(otherPage, ADMIN.username, ADMIN.password);
  await otherPage.goto('/projects');
  await expect(otherPage.locator('.proj-row')).toContainText('新管理后台');
  await expect(otherPage.locator('.proj-row .stat-top')).toContainText('2 枚');
  await otherPage
    .locator('.proj-row', { hasText: '新管理后台' })
    .getByRole('button', { name: '进入工作台', exact: true })
    .click();
  await expect(otherPage).toHaveURL(/\/workbench\/[0-9A-Z]{26}\/draft$/);
  await expect(otherPage.locator('.glyph-cell')).toHaveCount(2);
  await otherPage.locator('.ruler-search').fill('house');
  await expect(otherPage.locator('.glyph-cell')).toHaveCount(1);
  await otherPage.locator('.glyph-cell', { hasText: 'home' }).hover();
  await expect(otherPage.locator('.magnifier .mag-code')).toContainText('.icon-home');
  await otherContext.close();
});
