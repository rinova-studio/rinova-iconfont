import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };
const SVG_BOX =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="16" height="16"/></svg>';

async function ensureAdminLoggedIn(page: Page): Promise<void> {
  const statusRes = await page.request.get('/api/auth/status');
  const status = (await statusRes.json()) as { initialized: boolean };
  if (!status.initialized) {
    await page.goto('/setup');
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
}

async function setDarkMode(page: Page, dark: boolean): Promise<void> {
  await page.getByTestId('appearance-trigger').click();
  const menu = page.getByTestId('appearance-menu');
  await expect(menu).toBeVisible();
  const night = menu.getByRole('button', { name: /夜间模式/ });
  const pressed = (await night.getAttribute('aria-pressed')) === 'true';
  if (pressed !== dark) {
    await night.click();
  }
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
}

async function assertNoNativeFormControls(page: Page, contextLabel: string): Promise<void> {
  await expect(page.locator('select'), contextLabel + ' 无原生 <select>').toHaveCount(0);
  await expect(page.locator('input[type="checkbox"]'), contextLabel + ' 无原生 checkbox').toHaveCount(0);
  await expect(page.locator('input[type="radio"]'), contextLabel + ' 无原生 radio').toHaveCount(0);
  await expect(page.locator('input[type="range"]'), contextLabel + ' 无原生 range').toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

test('U08: 原生表单控件清零、RSelect Portal/换肤/键盘与 RCheckbox/RSwitch/RSlider 专项验收', async ({ page }) => {
  await ensureAdminLoggedIn(page);

  const projRes = await page.request.post('/api/projects', {
    data: { name: 'U08组件验收库', slug: 'u08-primitives-demo', description: 'U08 基础组件验收' },
  });
  expect(projRes.status()).toBe(201);
  const projectId = ((await projRes.json()) as { project: { id: string } }).project.id;

  const longGroupName = '超长分组名称测试用于验证下拉框与选项省略号显示是否生效不溢出';
  const grpRes = await page.request.post('/api/projects/' + projectId + '/groups', {
    data: { name: longGroupName },
  });
  expect(grpRes.status()).toBe(201);
  const groupId = ((await grpRes.json()) as { group: { id: string } }).group.id;

  const impRes = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
    data: { svg: SVG_BOX, slug: 'box-u08', displayName: '方框', groupId, keywords: ['box'], fileName: 'box.svg' },
  });
  expect(impRes.status()).toBe(201);

  const prevRes = await page.request.post('/api/projects/' + projectId + '/releases/preview');
  expect(prevRes.status()).toBe(200);
  const draftRevision = ((await prevRes.json()) as { draftRevision: number }).draftRevision;
  const pubRes = await page.request.post('/api/projects/' + projectId + '/releases', {
    data: { expectedDraftRevision: draftRevision, version: 'v1' },
  });
  expect([200, 201]).toContain(pubRes.status());

  // 1) 首页与项目管理页无原生控件
  await page.goto('/home');
  await assertNoNativeFormControls(page, '首页 /home');
  await page.goto('/projects');
  await assertNoNativeFormControls(page, '项目管理 /projects');

  // 2) 项目使用页：无原生控件 + RSelect 版本下拉 Portal/直角/边框 + 无蒙层检视面板
  await page.goto('/use/' + projectId);
  await expect(page.getByRole('heading', { name: 'U08组件验收库' })).toBeVisible();
  await assertNoNativeFormControls(page, '项目使用页 /use/:id');

  const usageSelect = page.getByRole('combobox', { name: '选择已发布版本' });
  await expect(usageSelect).toBeVisible();
  await expect(usageSelect).toContainText('v1');
  await expect(usageSelect).toHaveCSS('border-radius', '0px');
  await expect(usageSelect).toHaveCSS('border-top-width', '1px');

  await page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="box-u08"]').click();
  await expect(page.getByTestId('icon-inspector')).toBeVisible();
  await assertNoNativeFormControls(page, '使用页只读检视面板');

  // 3) 工作台：无原生控件 + RSlider + RSelect Portal 穿透、三色系+夜间换肤与键盘选择
  await page.goto('/workbench/' + projectId + '/draft');
  await expect(page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="box-u08"]')).toHaveCount(1);
  await assertNoNativeFormControls(page, '工作台草稿 /workbench/:id/draft');

  // 打开检视面板，核验 RSlider 键盘调节缩放
  await page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="box-u08"]').click();
  const inspector = page.getByTestId('icon-inspector');
  await expect(inspector).toBeVisible();
  await assertNoNativeFormControls(page, '工作台检视面板');
  const wbSlider = inspector.getByRole('slider').first();
  await expect(wbSlider).toBeVisible();
  const wbInit = Number(await wbSlider.getAttribute('aria-valuenow'));
  await wbSlider.focus();
  await page.keyboard.press('ArrowRight');
  expect(Number(await wbSlider.getAttribute('aria-valuenow'))).toBeGreaterThan(wbInit);

  // 4) 工作台「项目设置」无原生控件（RCheckbox 字体格式）
  await page.goto('/workbench/' + projectId + '/settings');
  await assertNoNativeFormControls(page, '工作台项目设置 /workbench/:id/settings');

  // 5) 平台管理四页签：无原生控件 + RSwitch 44x24 直角与 Space 切换 + AI 配置 RSelect Portal 换肤
  await page.goto('/admin');
  await assertNoNativeFormControls(page, '平台管理-成员 /admin');
  await page.getByRole('tab', { name: '备份与恢复' }).click();
  await assertNoNativeFormControls(page, '平台管理-备份与恢复 /admin');
  await page.getByRole('tab', { name: '离线同步设置' }).click();
  await assertNoNativeFormControls(page, '平台管理-离线同步设置 /admin');

  const syncSwitch = page.getByRole('switch', { name: '外部图标库离线同步开关' });
  await expect(syncSwitch).toBeVisible();
  await expect(syncSwitch).toHaveCSS('border-radius', '0px');
  const swBox = await syncSwitch.boundingBox();
  expect(swBox).not.toBeNull();
  expect(Math.round(swBox!.width)).toBe(44);
  expect(Math.round(swBox!.height)).toBe(24);
  const swBefore = (await syncSwitch.getAttribute('aria-checked')) ?? 'true';
  const swToggled = swBefore === 'true' ? 'false' : 'true';
  await syncSwitch.focus();
  await page.keyboard.press('Space');
  await expect(syncSwitch).toHaveAttribute('aria-checked', swToggled);

  // AI 服务配置页签无原生控件 + RSelect Portal 穿透与三套色系+夜间换肤
  await page.getByTestId('admin-tab-ai').click();
  await assertNoNativeFormControls(page, '平台管理-AI 服务配置 /admin');
  await page.getByTestId('admin-ai-config').getByRole('button', { name: '＋ 添加服务商' }).click();
  const aiDialog = page.getByRole('dialog', { name: '添加服务商' });
  await expect(aiDialog).toBeVisible();
  const aiSelect = aiDialog.getByRole('combobox').first();
  await aiSelect.click();
  const portalContent = page.locator('.r-select-content');
  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible();
  await expect(portalContent).toHaveCSS('z-index', '120');
  await expect(portalContent).toHaveCSS('border-radius', '0px');
  await expect(portalContent).toHaveCSS('border-top-width', '1px');
  const firstOptText = listbox.locator('.r-select-item-text').first();
  await expect(firstOptText).toHaveCSS('text-overflow', 'ellipsis');
  await expect(firstOptText).toHaveCSS('overflow', 'hidden');
  await page.keyboard.press('Escape');
  await expect(listbox).toBeHidden();

  // 三套色系 + 夜间模式换肤验证 Portal 背景色
  // 第 7 轮适配：弹窗打开时数字快捷键不切换色系，先关闭弹窗再换肤，随后重新打开。
  await aiDialog.getByRole('button', { name: '取消' }).click();
  await expect(aiDialog).toBeHidden();
  await page.keyboard.press('2');
  await expect(page.locator('body')).toHaveClass(/theme-terracotta/);
  await setDarkMode(page, true);
  await page.getByTestId('admin-ai-config').getByRole('button', { name: '＋ 添加服务商' }).click();
  await expect(aiDialog).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/invert/);
  await aiSelect.click();
  await expect(portalContent).toHaveCSS('background-color', 'rgb(25, 23, 21)');
  await page.keyboard.press('Escape');

  await aiDialog.getByRole('button', { name: '取消' }).click();
  await expect(aiDialog).toBeHidden();
  await page.keyboard.press('3');
  await expect(page.locator('body')).toHaveClass(/theme-sage/);
  await page.getByTestId('admin-ai-config').getByRole('button', { name: '＋ 添加服务商' }).click();
  await expect(aiDialog).toBeVisible();
  await aiSelect.click();
  await expect(portalContent).toHaveCSS('background-color', 'rgb(19, 25, 23)');
  await page.keyboard.press('Escape');

  await aiDialog.getByRole('button', { name: '取消' }).click();
  await expect(aiDialog).toBeHidden();
  await setDarkMode(page, false);
  await page.getByTestId('admin-ai-config').getByRole('button', { name: '＋ 添加服务商' }).click();
  await expect(aiDialog).toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/invert/);
  await aiSelect.click();
  await expect(portalContent).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.keyboard.press('Escape');

  await page.keyboard.press('1');
  await expect(page.locator('body')).toHaveClass(/theme-slate/);
  await aiDialog.getByRole('button', { name: '取消' }).click();
  await expect(aiDialog).toBeHidden();
});

test('DEF-08 / DEF-M3-04 复验：RModal 内 RSelect 按 Esc 逐层关闭与现役抽屉 Esc 关闭', async ({ page }) => {
  await ensureAdminLoggedIn(page);
  const listbox = page.getByRole('listbox');

  // 场景 A：RModal（平台管理「添加团队成员」）内打开 RSelect 弹层后按 Esc 逐层关闭
  await page.goto('/admin');
  await page.getByRole('button', { name: /添加成员/ }).click();
  const createModal = page.getByRole('dialog', { name: '添加团队成员' });
  await expect(createModal).toBeVisible();
  await assertNoNativeFormControls(page, '平台管理-添加团队成员弹窗');

  const roleSelect = createModal.getByRole('combobox').first();
  await roleSelect.click();
  await expect(listbox).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(listbox).toBeHidden();
  await expect(createModal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(createModal).toBeHidden();

  // 场景 B：现役抽屉（IconBasketDrawer）按 Esc 正常关闭
  await page.getByTestId('basket-trigger').click();
  const basketDrawer = page.getByRole('dialog');
  await expect(basketDrawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(basketDrawer).toBeHidden();
});
