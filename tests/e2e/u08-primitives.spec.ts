import { expect, test, type Page } from '@playwright/test';

// U08 专项 E2E 验收：全站基础组件体系（reka-ui）与原生表单控件清零
const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const SVG_SAMPLE =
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
    await page.getByRole('button', { name: /登录工作台/ }).click();
  }
  await expect(page).toHaveURL(/\/home$/);
}

async function assertNoNativeFormControls(page: Page, contextLabel: string): Promise<void> {
  await expect(page.locator('select'), contextLabel + ' 无原生 <select>').toHaveCount(0);
  await expect(
    page.locator('input[type="checkbox"]'),
    contextLabel + ' 无原生 checkbox',
  ).toHaveCount(0);
  await expect(page.locator('input[type="radio"]'), contextLabel + ' 无原生 radio').toHaveCount(0);
  await expect(page.locator('input[type="range"]'), contextLabel + ' 无原生 range').toHaveCount(0);
  await expect(page.locator('.switch-btn'), contextLabel + ' 无旧 .switch-btn').toHaveCount(0);
}

test('U08: 原生表单控件清零、RSelect Portal/换肤/键盘与 RCheckbox/RSwitch/RSlider 专项验收', async ({
  page,
}) => {
  await ensureAdminLoggedIn(page);

  // 准备一个带长分组名与已发布版本的项目
  const createRes = await page.request.post('/api/projects', {
    data: { name: 'U08组件验收库', slug: 'u08-primitives-check' },
  });
  expect(createRes.status()).toBe(201);
  const projectId = ((await createRes.json()) as { project: { id: string } }).project.id;

  const longGroupName = '超长分组名称验证省略号样式与弹层对齐测试组';
  const groupRes = await page.request.post('/api/projects/' + projectId + '/groups', {
    data: { name: longGroupName },
  });
  expect(groupRes.status()).toBe(201);
  const groupId = ((await groupRes.json()) as { group: { id: string } }).group.id;

  const impRes = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
    data: {
      svg: SVG_SAMPLE,
      slug: 'box-u08',
      displayName: '方框',
      groupId,
      keywords: ['box'],
      fileName: 'box.svg',
    },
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

  // 2) 项目使用页：无原生控件 + RSelect 版本下拉 + RSlider 字号调节 + 详情抽屉 RCheckbox
  await page.goto('/use/' + projectId);
  await expect(page.getByRole('heading', { name: 'U08组件验收库' })).toBeVisible();
  await assertNoNativeFormControls(page, '项目使用页 /use/:id');

  const usageSelect = page.locator('.vp-select').getByRole('combobox');
  await expect(usageSelect).toBeVisible();
  await expect(usageSelect).toContainText('v1（最新）');
  await expect(usageSelect).toHaveCSS('border-radius', '0px');
  await expect(usageSelect).toHaveCSS('border-top-width', '1px');

  // RSlider 在使用页键盘调节字号
  const usageSlider = page.getByRole('slider').first();
  await expect(usageSlider).toBeVisible();
  const initialVal = Number(await usageSlider.getAttribute('aria-valuenow'));
  await usageSlider.focus();
  await page.keyboard.press('ArrowRight');
  const nextVal = Number(await usageSlider.getAttribute('aria-valuenow'));
  expect(nextVal).toBeGreaterThan(initialVal);

  // 打开使用页只读详情抽屉，核验 RCheckbox（基准线）与无原生控件
  await page.locator('.glyph-cell').first().click();
  const usageDetailDrawer = page.locator('.drawer');
  await expect(usageDetailDrawer).toBeVisible();
  await assertNoNativeFormControls(page, '使用页只读详情抽屉');
  const guideCheckbox = usageDetailDrawer.getByRole('checkbox', { name: '基准线' });
  await expect(guideCheckbox).toBeVisible();
  await expect(guideCheckbox).toHaveCSS('border-radius', '0px');
  const checkedBefore = await guideCheckbox.getAttribute('aria-checked');
  await guideCheckbox.click();
  const checkedAfter = await guideCheckbox.getAttribute('aria-checked');
  expect(checkedAfter).not.toBe(checkedBefore);
  await page.keyboard.press('Escape');
  await expect(usageDetailDrawer).toBeHidden();

  // 3) 工作台：无原生控件 + AddIconDrawer 内 RSelect Portal 穿透、省略号、三色系+夜间换肤与键盘选择
  await page.goto('/workbench/' + projectId + '/draft');
  await expect(page.locator('.glyph-cell')).toHaveCount(1);
  await assertNoNativeFormControls(page, '工作台草稿 /workbench/:id/draft');

  // 工作台 RSlider 字号调节
  const wbSlider = page.getByRole('slider').first();
  await expect(wbSlider).toBeVisible();
  const wbInit = Number(await wbSlider.getAttribute('aria-valuenow'));
  await wbSlider.focus();
  await page.keyboard.press('ArrowRight');
  expect(Number(await wbSlider.getAttribute('aria-valuenow'))).toBeGreaterThan(wbInit);

  await page.getByRole('button', { name: /添加图标/ }).first().click();
  const addDrawer = page.getByRole('dialog', { name: '添加图标到当前项目' });
  await expect(addDrawer).toBeVisible();
  await assertNoNativeFormControls(page, 'AddIconDrawer');

  const groupSelect = addDrawer.getByRole('combobox', { name: '导入分组' });
  await expect(groupSelect).toBeVisible();
  await groupSelect.click();
  const portalContent = page.locator('.r-select-content');
  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible();

  // 校验 Portal 弹层 z-index=120、0px 直角、1px 边框且在视口内不被抽屉 overflow 裁剪
  await expect(portalContent).toHaveCSS('z-index', '120');
  await expect(portalContent).toHaveCSS('border-radius', '0px');
  await expect(portalContent).toHaveCSS('border-top-width', '1px');
  const vp = page.viewportSize()!;
  const box = await portalContent.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(0);
  expect(box!.height).toBeGreaterThan(0);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height);

  // 校验选项长文本省略样式
  const firstOptText = listbox.locator('.r-select-item-text').first();
  await expect(firstOptText).toHaveCSS('text-overflow', 'ellipsis');
  await expect(firstOptText).toHaveCSS('overflow', 'hidden');

  const lightPortalBg = await portalContent.evaluate((el) => el.style.backgroundColor || '');
  void lightPortalBg;

  // 选中超长分组名并校验选中态
  await listbox.getByRole('option', { name: longGroupName }).click();
  await expect(listbox).toBeHidden();
  await expect(groupSelect).toContainText(longGroupName);

  // 键盘导航选择（Enter 打开 -> ArrowUp -> Enter 选回未分组）
  await groupSelect.focus();
  await page.keyboard.press('Enter');
  await expect(listbox).toBeVisible();
  const activeOpt = listbox.getByRole('option', { name: longGroupName });
  await expect(activeOpt).toBeFocused();
  await page.keyboard.press('ArrowUp');
  const ungroupedOpt = listbox.getByRole('option', { name: '未分组' });
  await expect(ungroupedOpt).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(listbox).toBeHidden();
  await expect(groupSelect).toContainText('未分组');

  await addDrawer.getByRole('button', { name: '关闭' }).first().click();
  await expect(addDrawer).toBeHidden();

  // 切换三套色系 + 夜间模式，验证 RSelect Portal 换肤（背景色变为深色）
  await page.keyboard.press('2');
  await expect(page.locator('body')).toHaveClass(/theme-terracotta/);
  await page.getByRole('button', { name: /夜间|切换夜间模式|明暗/ }).first().click();
  await expect(page.locator('body')).toHaveClass(/invert/);

  await page.getByRole('button', { name: /添加图标/ }).first().click();
  await expect(addDrawer).toBeVisible();
  await groupSelect.click();
  await expect(portalContent).toBeVisible();
  // theme-terracotta.invert --bg is #191715 -> rgb(25, 23, 21)
  await expect(portalContent).toHaveCSS('background-color', 'rgb(25, 23, 21)');
  await listbox.getByRole('option', { name: '未分组' }).click();
  await addDrawer.getByRole('button', { name: '关闭' }).first().click();

  // 切到第三套色系（灰绿夜间 -> 日间）验证 Portal 背景色与文字色同步换肤
  await page.keyboard.press('3');
  await expect(page.locator('body')).toHaveClass(/theme-sage/);
  await expect(page.locator('body')).toHaveClass(/invert/);
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  await expect(addDrawer).toBeVisible();
  await groupSelect.click();
  // theme-sage.invert --bg is #131917 -> rgb(19, 25, 23)
  await expect(portalContent).toHaveCSS('background-color', 'rgb(19, 25, 23)');
  await listbox.getByRole('option', { name: '未分组' }).click();
  await addDrawer.getByRole('button', { name: '关闭' }).first().click();

  await page.getByRole('button', { name: /日间|夜间|切换夜间模式|明暗/ }).first().click();
  await expect(page.locator('body')).not.toHaveClass(/invert/);
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  await expect(addDrawer).toBeVisible();
  await groupSelect.click();
  await expect(portalContent).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(portalContent).toHaveCSS('color', 'rgb(24, 33, 30)');
  await listbox.getByRole('option', { name: '未分组' }).click();
  await addDrawer.getByRole('button', { name: '关闭' }).first().click();

  // 恢复默认色系（蓝灰日间）
  await page.keyboard.press('1');
  await expect(page.locator('body')).toHaveClass(/theme-slate/);
  await expect(page.locator('body')).not.toHaveClass(/invert/);

  // 4) 工作台「项目设置」无原生控件（RCheckbox 字体格式）
  await page.getByRole('tab', { name: '项目设置' }).click();
  await assertNoNativeFormControls(page, '工作台项目设置 /workbench/:id/settings');
  const formatCheckboxes = page.getByRole('checkbox');
  expect(await formatCheckboxes.count()).toBeGreaterThanOrEqual(3);

  // 5) 平台管理：RSwitch 44×24 直角与键盘 Space 切换 + 备份页无原生控件
  await page.goto('/admin');
  await assertNoNativeFormControls(page, '平台管理-成员 /admin');
  await page.getByRole('tab', { name: '备份与恢复' }).click();
  await assertNoNativeFormControls(page, '平台管理-备份与恢复 /admin');
  await page.getByRole('tab', { name: '离线同步设置' }).click();
  await assertNoNativeFormControls(page, '平台管理-离线同步设置 /admin');

  const syncSwitch = page.getByRole('switch', { name: '开启离线同步' });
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
  await expect(syncSwitch).toBeEnabled();
  // 还原开关状态，避免影响后续测试
  await syncSwitch.focus();
  await page.keyboard.press('Space');
  await expect(syncSwitch).toHaveAttribute('aria-checked', swBefore);
  await expect(syncSwitch).toBeEnabled();
});

test('DEF-08 复验：RDrawer 与 RModal 内 RSelect 弹层按 Esc 逐层关闭', async ({ page }) => {
  await ensureAdminLoggedIn(page);

  const createRes = await page.request.post('/api/projects', {
    data: { name: 'DEF08复验库', slug: 'def08-esc-check' },
  });
  expect(createRes.status()).toBe(201);
  const projectId = ((await createRes.json()) as { project: { id: string } }).project.id;

  const listbox = page.getByRole('listbox');

  // 场景 A：RDrawer（AddIconDrawer）内打开 RSelect 弹层后按 Esc
  await page.goto('/workbench/' + projectId + '/draft');
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  const addDrawer = page.getByRole('dialog', { name: '添加图标到当前项目' });
  await expect(addDrawer).toBeVisible();

  const groupSelect = addDrawer.getByRole('combobox', { name: '导入分组' });
  await groupSelect.click();
  await expect(listbox).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(listbox).toBeHidden();
  // DEF-08：第 1 次 Esc 仅关闭 RSelect 弹层，外层抽屉保持可见
  await expect(addDrawer).toBeVisible();
  // 第 2 次 Esc 正常关闭外层抽屉
  await page.keyboard.press('Escape');
  await expect(addDrawer).toBeHidden();

  // 场景 B：RModal（平台管理「创建成员账号」）内打开 RSelect 弹层后按 Esc
  await page.goto('/admin');
  await page.getByRole('button', { name: '+ 创建成员账号' }).click();
  const createModal = page.getByRole('dialog', { name: '创建成员账号' });
  await expect(createModal).toBeVisible();
  await assertNoNativeFormControls(page, '平台管理-创建成员账号弹窗');

  const roleSelect = createModal.getByRole('combobox', { name: '角色' });
  await roleSelect.click();
  await expect(listbox).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(listbox).toBeHidden();
  // DEF-08：第 1 次 Esc 仅关闭 RSelect 弹层，外层弹窗保持可见
  await expect(createModal).toBeVisible();
  // 第 2 次 Esc 正常关闭外层弹窗
  await page.keyboard.press('Escape');
  await expect(createModal).toBeHidden();

  // 补充：RDrawer 内未打开 RSelect 时按 Esc 仍能正常关闭抽屉（无过度拦截）
  await page.goto('/workbench/' + projectId + '/draft');
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  await expect(addDrawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(addDrawer).toBeHidden();
});
