import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const SVG_HOME =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>';
const SVG_SEARCH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/></svg>';
const SVG_CROWN =
  '<svg viewBox="0 0 24 24"><polygon points="2,18 5,6 12,13 19,6 22,18"/></svg>';
const SVG_UNSAFE =
  '<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0h1"/></svg>';

let linxiPassword = '';
let chenmoPassword = '';

async function login(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('登录名').fill(username);
  await page.getByLabel('密码').fill(password);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page).toHaveURL(/\/projects$/);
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
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.locator('.mast-nav')).toContainText('平台管理');
  await expect(page.locator('button[aria-haspopup="menu"]')).toHaveText('管理员');

  await logout(page);
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill('wrong-password');
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page.locator('.form-error')).toContainText('账号或密码错误');

  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page).toHaveURL(/\/projects$/);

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
  await expect(memberPage).toHaveURL(/\/projects$/);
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
  await expect(resetPage).toHaveURL(/\/projects$/);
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
  await expect(page.locator('button[aria-haspopup="menu"]')).toHaveText('林溪溪');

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
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.locator('button[aria-haspopup="menu"]')).toHaveText('林溪溪');
  await page.goto('/profile');
  await expect(page.getByLabel('显示昵称')).toHaveValue('林溪溪');
  await expect(page.locator('.avatar img')).toBeVisible();
});

test('D/E/F/G. 项目、分组、导入、搜索与共享浏览', async ({ page, browser }) => {
  await login(page, 'linxi', linxiPassword);
  await expect(page.getByRole('heading', { name: '全部共享项目' })).toBeVisible();
  await expect(page.locator('.empty-title')).toHaveText('团队还没有项目');

  await page.getByRole('button', { name: '+ 新建项目' }).first().click();
  await page.getByPlaceholder('例如：运营中台').fill('管理后台');
  await page.getByPlaceholder('例如：ops-console').fill('admin-console');
  await page.getByRole('button', { name: '创建项目' }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9A-Z]{26}$/);
  await expect(page.locator('.ed-h1')).toContainText('管理后台');
  await expect(page.locator('.ed-kicker')).toContainText('ADMIN-CONSOLE · 共享草稿');
  const projectUrl = page.url();

  for (const name of ['导航', '操作']) {
    await page.getByRole('button', { name: '+ 分组' }).click();
    await page.getByLabel('分组名称').fill(name);
    await page.getByRole('button', { name: '创建', exact: true }).click();
    await expect(page.locator('.modal')).toBeHidden();
  }
  await expect(page.locator('.ruler-groups')).toContainText('导航 (0)');
  await expect(page.locator('.ruler-groups')).toContainText('操作 (0)');

  await page.locator('.ed-actions').getByRole('button', { name: '+ IMPORT SVG' }).click();
  await expect(page.locator('.modal')).toBeVisible();
  await page.getByRole('button', { name: '粘贴单枚 SVG 源码' }).click();
  await page.getByLabel('SVG 源码').fill(SVG_HOME);
  await page.getByRole('button', { name: '校验并预览' }).click();
  await expect(page.locator('.import-preview-card')).toBeVisible();
  await expect(page.locator('.analyze-note')).toContainText('校验通过 · VIEWBOX 0 0 24 24');
  await page.getByLabel('英文标识（必填，唯一）').fill('home');
  await page.getByLabel('显示名称（选填）').fill('首页');
  await page.getByLabel('搜索关键词（选填，逗号分隔）').fill('主页, house, 主页');
  await page.getByLabel('所属分组').selectOption({ label: '导航' });
  await page.getByRole('button', { name: '确认导入草稿' }).click();
  await expect(page.locator('.modal')).toBeHidden();
  await expect(page.locator('.toast').filter({ hasText: '已导入图标 home' })).toBeVisible();
  await expect(page.locator('.cell')).toHaveCount(1);
  await expect(page.locator('.cell')).toContainText('首页');
  await expect(page.locator('.cell')).toContainText('导航');
  await expect(page.locator('.r-tab').filter({ hasText: '全部 (1)' })).toBeVisible();
  await expect(page.locator('.r-tab').filter({ hasText: '导航 (1)' })).toBeVisible();

  await page.locator('.ed-actions').getByRole('button', { name: '+ IMPORT SVG' }).click();
  await page.locator('.modal input[type="file"]').setInputFiles({
    name: 'search.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(SVG_SEARCH),
  });
  await expect(page.locator('.import-preview-card')).toBeVisible();
  await expect(page.getByLabel('英文标识（必填，唯一）')).toHaveValue('search');
  await page.getByLabel('显示名称（选填）').fill('搜索');
  await page.getByLabel('搜索关键词（选填，逗号分隔）').fill('查找');
  await page.getByLabel('所属分组').selectOption({ label: '操作' });
  await page.getByRole('button', { name: '确认导入草稿' }).click();
  await expect(page.locator('.modal')).toBeHidden();
  await expect(page.locator('.cell')).toHaveCount(2);
  await expect(page.locator('.r-tab').filter({ hasText: '全部 (2)' })).toBeVisible();
  await expect(page.locator('.r-tab').filter({ hasText: '操作 (1)' })).toBeVisible();

  await page.locator('.cell', { hasText: 'search' }).hover();
  await expect(page.locator('.proj-foot-left')).toHaveText('.icon-search');
  await expect(page.locator('.proj-top')).toContainText('本地 · search.svg');
  await page.locator('.cell', { hasText: 'home' }).hover();
  await expect(page.locator('.proj-foot-left')).toHaveText('.icon-home');
  await expect(page.locator('.proj-top')).toContainText('粘贴源码');

  const search = page.locator('.r-search');
  await search.fill('house');
  await expect(page.locator('.cell')).toHaveCount(1);
  await expect(page.locator('.cell')).toContainText('home');
  await search.fill('搜索');
  await expect(page.locator('.cell')).toHaveCount(1);
  await expect(page.locator('.cell')).toContainText('search');
  await search.fill('zzz');
  await expect(page.locator('.matrix-empty')).toContainText('NO MATCHING GLYPHS');
  await page.getByRole('button', { name: '清空筛选恢复全部' }).click();
  await expect(page.locator('.cell')).toHaveCount(2);

  await page.locator('.r-tab').filter({ hasText: '导航 (1)' }).click();
  await expect(page.locator('.cell')).toHaveCount(1);
  await expect(page.locator('.cell')).toContainText('home');
  await page.locator('.r-tab').filter({ hasText: '未分组 (0)' }).click();
  await expect(page.locator('.matrix-empty')).toContainText('NO MATCHING GLYPHS');
  await page.locator('.r-tab').filter({ hasText: '全部 (2)' }).click();
  await expect(page.locator('.cell')).toHaveCount(2);

  await page.getByRole('button', { name: 'BG:DEFAULT' }).click();
  await expect(page.getByRole('button', { name: 'BG:WHITE' })).toBeVisible();
  await expect(page.locator('.cell').first()).toHaveClass(/bg-white/);
  await page.locator('.swatch').click();
  await expect(page.locator('.cell').first().locator('svg')).toHaveAttribute('style', /color:#0038FF/);

  await page.locator('.ed-actions').getByRole('button', { name: '+ IMPORT SVG' }).click();
  await page.getByRole('button', { name: '粘贴单枚 SVG 源码' }).click();
  await page.getByLabel('SVG 源码').fill(SVG_UNSAFE);
  await page.getByRole('button', { name: '校验并预览' }).click();
  await expect(page.locator('.modal .form-error')).toContainText('SVG 包含不允许的元素 <script>');
  await expect(page.getByRole('button', { name: '确认导入草稿' })).toBeDisabled();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.locator('.cell')).toHaveCount(2);

  await page.locator('.ed-actions').getByRole('button', { name: '+ IMPORT SVG' }).click();
  await page.getByRole('button', { name: '粘贴单枚 SVG 源码' }).click();
  await page.getByLabel('SVG 源码').fill(SVG_CROWN);
  await page.getByRole('button', { name: '校验并预览' }).click();
  await expect(page.locator('.import-preview-card')).toBeVisible();
  await page.getByLabel('英文标识（必填，唯一）').fill('home');
  await page.getByRole('button', { name: '确认导入草稿' }).click();
  await expect(page.locator('.modal .field-error').filter({ hasText: '英文标识已存在' })).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();

  await page.locator('.ed-actions').getByRole('button', { name: '+ IMPORT SVG' }).click();
  await page.getByRole('button', { name: '粘贴单枚 SVG 源码' }).click();
  await page.getByLabel('SVG 源码').fill(SVG_CROWN);
  await page.getByRole('button', { name: '校验并预览' }).click();
  await expect(page.locator('.import-preview-card')).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.locator('.cell')).toHaveCount(2);

  await page.locator('.r-tab').filter({ hasText: '导航 (1)' }).click();
  await page.getByRole('button', { name: '删此组' }).click();
  await page.getByRole('button', { name: '删除分组' }).click();
  await expect(page.locator('.toast').filter({ hasText: '已删除分组「导航」' })).toBeVisible();
  await expect(page.locator('.r-tab').filter({ hasText: '全部 (2)' })).toBeVisible();
  await expect(page.locator('.r-tab').filter({ hasText: '操作 (1)' })).toBeVisible();
  await expect(page.locator('.r-tab').filter({ hasText: '未分组 (1)' })).toBeVisible();
  await page.locator('.r-tab').filter({ hasText: '全部 (2)' }).click();
  await expect(page.locator('.cell', { hasText: 'home' }).locator('.cell-top')).toContainText('未分组');

  await page.getByRole('link', { name: '项目索引' }).click();
  await expect(page).toHaveURL(/\/projects$/);
  const row = page.locator('.project-row', { hasText: '管理后台' });
  await expect(row).toContainText('admin-console');
  await expect(row).toContainText('未发布 · 有草稿');
  await expect(row).toContainText('图标 2');
  await row.getByRole('button', { name: '改名' }).click();
  await page.locator('.modal input').fill('新管理后台');
  await page.getByRole('button', { name: '保存名称' }).click();
  await expect(page.locator('.project-row .row-title')).toHaveText('新管理后台');
  const projectSearch = page.getByLabel('搜索项目');
  await projectSearch.fill('新管理');
  await expect(page.locator('.project-row')).toHaveCount(1);
  await projectSearch.fill('不存在的项目');
  await expect(page.locator('.empty-title')).toHaveText('没有匹配的项目');
  await page.getByRole('button', { name: '清空搜索' }).click();
  await expect(page.locator('.project-row')).toHaveCount(1);

  await page.goto(projectUrl);
  await expect(page.locator('.cell')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('.cell')).toHaveCount(2);
  await expect(page.locator('.proj-foot-left')).toHaveText('.icon-search');

  const origin = new URL(page.url()).origin;
  const otherContext = await browser.newContext({ baseURL: origin });
  const otherPage = await otherContext.newPage();
  await login(otherPage, ADMIN.username, ADMIN.password);
  await expect(otherPage.locator('.project-row')).toContainText('新管理后台');
  await expect(otherPage.locator('.project-row')).toContainText('图标 2');
  await otherPage
    .locator('.project-row', { hasText: '新管理后台' })
    .getByRole('button', { name: '打开 →' })
    .click();
  await expect(otherPage).toHaveURL(/\/projects\/[0-9A-Z]{26}$/);
  await expect(otherPage.locator('.cell')).toHaveCount(2);
  await otherPage.locator('.r-search').fill('house');
  await expect(otherPage.locator('.cell')).toHaveCount(1);
  await otherPage.locator('.cell', { hasText: 'home' }).hover();
  await expect(otherPage.locator('.proj-foot-left')).toHaveText('.icon-home');
  await otherContext.close();
});
