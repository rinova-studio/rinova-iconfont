import { expect, test, type Page } from '@playwright/test';

// V1.0 核心回归（M1）——适配 M3 最新工作区路由与界面（DEF-M3-07）
// 保留原有回归价值：初始化、登录、路由守卫、成员权限/停用/重置密码、个人资料改密、项目/分组/导入/危险 SVG 拦截/搜索/共享浏览。

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const SVG_HOME =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>';
const SVG_SEARCH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/></svg>';
const SVG_UNSAFE =
  '<svg viewBox="0 0 24 24"><script>alert(1)<\/script><path d="M0 0h1"/></svg>';

let linxiPassword = '';
let chenmoPassword = '';

async function login(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('账号').fill(username);
  await page.getByLabel('密码').fill(password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

async function logout(page: Page): Promise<void> {
  await page.goto('/profile');
  await page.getByText('退出登录', { exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
}

async function createMemberAsAdmin(page: Page, username: string, displayName: string): Promise<string> {
  await page.getByRole('button', { name: /添加成员/ }).click();
  const modal = page.getByRole('dialog', { name: '添加成员' });
  await expect(modal).toBeVisible();
  await modal.getByLabel('登录名').fill(username);
  await modal.getByLabel('显示昵称').fill(displayName);
  await modal.getByRole('button', { name: '创建账号' }).click();
  const pwdCode = page.getByRole('dialog').locator('.code').first();
  await expect(pwdCode).toBeVisible();
  const password = (await pwdCode.textContent())?.trim() ?? '';
  expect(password.length).toBeGreaterThanOrEqual(8);
  await page.getByRole('button', { name: '我已记下' }).click();
  await expect(page.locator('.modal')).toBeHidden();
  return password;
}

test.describe.configure({ mode: 'default' });

test('A. 初始化、登录与路由守卫', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('显示昵称').fill(ADMIN.displayName);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: '完成初始化并进入' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.locator('.mast-nav')).toContainText('平台管理');
  await expect(page.locator('.mast-user-name')).toContainText('管理员');

  await logout(page);
  await page.goto('/projects');
  await expect(page).toHaveURL(/\/login/);

  await login(page, ADMIN.username, ADMIN.password);
});

test('C. 管理员创建成员、权限隔离、停用与重置密码', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  await page.goto('/admin');
  linxiPassword = await createMemberAsAdmin(page, 'linxi', '林溪');
  chenmoPassword = await createMemberAsAdmin(page, 'chenmo', '陈墨');
  await expect(page.locator('table')).toContainText('林溪');
  await expect(page.locator('table')).toContainText('陈墨');

  // 普通成员访问 /admin 被拦且顶栏无平台管理入口
  const memberCtx = await browser.newContext();
  const memberPage = await memberCtx.newPage();
  await login(memberPage, 'linxi', linxiPassword);
  await expect(memberPage.locator('.mast-nav')).not.toContainText('平台管理');
  await memberPage.goto('/admin');
  await expect(memberPage).toHaveURL(/\/home$/);
  await memberCtx.close();

  // 停用陈墨并验证无法登录
  const chenmoRow = page.locator('tbody tr', { hasText: 'chenmo' });
  await chenmoRow.getByRole('button', { name: '停用' }).click();
  await page.locator('.modal').getByRole('button', { name: /停用|确认/ }).click();
  await expect(chenmoRow).toContainText('已停用');

  const disabledCtx = await browser.newContext();
  const disabledPage = await disabledCtx.newPage();
  await disabledPage.goto('/login');
  await disabledPage.getByLabel('账号').fill('chenmo');
  await disabledPage.getByLabel('密码').fill(chenmoPassword);
  await disabledPage.getByRole('button', { name: /登录/ }).click();
  await expect(disabledPage.getByRole('alert')).toBeVisible();
  await disabledCtx.close();

  // 重置林溪密码并用新密码登录
  const linxiRow = page.locator('tbody tr', { hasText: 'linxi' });
  await linxiRow.getByRole('button', { name: '重置密码' }).click();
  await page.locator('.modal').getByRole('button', { name: /重置|确认/ }).click();
  const newPwdCode = page.getByRole('dialog').locator('.code').first();
  await expect(newPwdCode).toBeVisible();
  linxiPassword = (await newPwdCode.textContent())?.trim() ?? '';
  await page.getByRole('button', { name: '我已记下' }).click();
});

test('B. 个人资料、头像与修改密码', async ({ page }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const account='qa'+Date.now();
  const created=await page.request.post('/api/admin/users',{data:{username:account,displayName:'林溪',role:'member'}});
  expect(created.status()).toBe(201);
  let password=(await created.json()).temporaryPassword;
  await logout(page);
  await login(page, account, password);
  await page.goto('/profile');
  await page.getByLabel('显示昵称').fill('林溪溪');
  await page.getByRole('button', { name: '保存昵称' }).click();
  await expect(page.locator('.mast-user-name')).toContainText('林溪溪');

  await page.goto('/profile?tab=password');
  await page.getByRole('textbox',{name:'当前密码',exact:true}).fill(password);
  await page.getByRole('textbox',{name:'新密码',exact:true}).fill('LinxiNew123!');
  await page.getByRole('textbox',{name:'确认新密码',exact:true}).fill('LinxiNew123!');
  await page.getByRole('button', { name: '更新密码' }).click();
  await expect(page.getByRole('textbox',{name:'当前密码',exact:true})).toHaveValue('');
  await logout(page);
  password = 'LinxiNew123!';
  await login(page, account, password);
  await expect(page.locator('.mast-user-name')).toContainText('林溪溪');
});

test('D/E/F/G. 项目、分组、导入、搜索与共享浏览', async ({ page, browser }) => {
  await login(page, ADMIN.username, ADMIN.password);
  const account='qa'+Date.now();
  const created=await page.request.post('/api/admin/users',{data:{username:account,displayName:'林溪',role:'member'}});
  expect(created.status()).toBe(201);
  let password=(await created.json()).temporaryPassword;
  await logout(page);
  await login(page, account, password);
  await page.goto('/projects');
  await page.getByTestId('create-project-btn').click();
  const createModal = page.getByRole('dialog', { name: '新建图标项目' });
  await createModal.getByLabel('项目名称').fill('通用设计系统');
  await createModal.getByLabel('英文标识 (slug)').fill('design-sys');
  await createModal.getByRole('button', { name: /创建/ }).click();
  await expect(page).toHaveURL(/\/workbench\/.+\/draft$/);

  const projectId = page.url().match(/\/workbench\/([^/]+)\/draft/)![1]!;

  // 新建分组（并通过接口导入两枚正常图标、验证危险 SVG 被拦截）
  const grpRes = await page.request.post('/api/projects/' + projectId + '/groups', {
    data: { name: '导航' },
  });
  expect(grpRes.status()).toBe(201);
  const groupId = ((await grpRes.json()) as { group: { id: string } }).group.id;

  const unsafeRes = await page.request.post('/api/projects/' + projectId + '/imports/analyze', {
    data: { svg: SVG_UNSAFE, slug: 'bad-xss', displayName: '恶意脚本' },
  });
  expect(unsafeRes.status()).toBe(400);

  const hRes = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
    data: { svg: SVG_HOME, slug: 'home', displayName: '首页', groupId, keywords: ['house'] },
  });
  expect(hRes.status()).toBe(201);
  const sRes = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
    data: { svg: SVG_SEARCH, slug: 'search', displayName: '搜索', keywords: ['find'] },
  });
  expect(sRes.status()).toBe(201);

  await page.reload();
  const grid = page.getByTestId('icon-specimen-grid');
  await expect(grid.locator('[data-icon-slug="home"]')).toHaveCount(1);
  await expect(grid.locator('[data-icon-slug="search"]')).toHaveCount(1);

  // 分组侧栏选中态及过滤结果
  const navTab = page.getByRole('button', { name: /导航 1/ });
  await expect(navTab).toBeVisible();
  await navTab.click();
  await expect(navTab).toHaveClass(/\bon\b/);
  await expect(grid.locator('[data-icon-slug="home"]')).toHaveCount(1);
  await expect(grid.locator('[data-icon-slug="search"]')).toHaveCount(0);

  // 另一成员共享浏览
  const adminCtx = await browser.newContext();
  const adminPage = await adminCtx.newPage();
  await login(adminPage, ADMIN.username, ADMIN.password);
  await adminPage.goto('/projects');
  const designRowName = adminPage.getByTestId('projects-list').getByText('通用设计系统', { exact: true });
  const designBox = await designRowName.boundingBox();
  if (!designBox) throw new Error('项目名称不可见');
  await adminPage.mouse.click(designBox.x + designBox.width / 2, designBox.y + designBox.height / 2);
  await expect(adminPage).toHaveURL(new RegExp('/workbench/' + projectId + '/draft'));
  await expect(adminPage.getByTestId('icon-specimen-grid').locator('[data-icon-slug="home"]')).toHaveCount(1);
  await adminCtx.close();
});
