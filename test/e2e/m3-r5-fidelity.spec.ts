import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', password: 'secret123' };

const PLUS =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>';
const HOME =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12l9-9 9 9"/><path d="M5 10v10h14V10"/></svg>';

async function login(page: Page): Promise<void> {
  const statusRes = await page.request.get('/api/auth/status');
  const status = (await statusRes.json()) as { initialized: boolean };
  if (!status.initialized) {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('显示昵称').fill('管理员');
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: '完成初始化并进入' }).click();
    await expect(page).toHaveURL(/\/home$/);
    return;
  }
  await page.goto('/login');
  await page.getByLabel('账号').fill(ADMIN.username);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('401 (Unauthorized)')) errors.push(msg.text());
  });
  return errors;
}

test.describe.configure({ mode: 'default' });

let projectId = '';

test('M3-R5-01: 高保真对齐后的顶栏、外观菜单、项目筛选与整行/缩略图直达', async ({ page }) => {
  const errors = collectErrors(page);
  await login(page);

  const created = await page.request.post('/api/projects', {
    data: { name: 'R5 保真回归库', slug: 'r5-fidelity', description: '第 5 轮高保真对齐回归' },
  });
  expect(created.status()).toBe(201);
  projectId = ((await created.json()) as { project: { id: string } }).project.id;
  for (const [slug, name, svg] of [
    ['plus', '加号', PLUS],
    ['home', '首页', HOME],
  ] as const) {
    const imported = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
      data: { slug, displayName: name, svg, keywords: [] },
    });
    expect(imported.status()).toBe(201);
  }

  await expect(page.getByTestId('home-brand-stage')).toBeVisible();
  await expect(page.locator('.mast-brand .plate-b')).toHaveAttribute('viewBox', '0 0 128 48');
  await expect(page.getByTestId('basket-trigger')).toHaveAttribute('aria-label', /图标篮 \d+/);
  await expect(page.getByTestId('basket-trigger').locator('.basket-badge')).toHaveText(/^\d+$/);

  await page.getByTestId('appearance-trigger').click();
  const menu = page.getByTestId('appearance-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('button')).toHaveCount(4);
  await expect(menu.getByRole('button', { name: /雾蓝石青/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(menu.getByRole('switch', { name: /夜间模式/ })).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('appearance-trigger')).toBeFocused();

  await page.goto('/projects');
  const list = page.getByTestId('projects-list');
  await expect(list).toBeVisible();
  await expect(page.getByRole('tab', { name: /全部/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /使用中/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /已归档/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '导入项目备份' })).toBeVisible();

  const row = list.locator('[data-project-slug="r5-fidelity"]');
  await expect(row.locator('button.row-open')).toHaveAttribute('aria-label', '进入项目「R5 保真回归库」工作台');
  const name = row.locator('.proj-name');
  const box = await name.boundingBox();
  if (!box) throw new Error('项目名称不可见');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page).toHaveURL(new RegExp('/workbench/' + projectId + '/draft'));
  await expect(page.getByTestId('icon-specimen-grid')).toBeVisible();
  await expect(page.getByRole('button', { name: '添加图标' })).toBeVisible();

  await page.goto('/projects');
  await row.locator('button.mini-tile[title*="plus"]').click();
  await expect(page).toHaveURL(new RegExp('/workbench/' + projectId + '/draft\\?icon=plus'));
  await expect(page.getByTestId('icon-inspector')).toBeVisible();

  await page.goto('/projects');
  await row.getByRole('button', { name: '设置' }).click();
  await expect(page).toHaveURL(new RegExp('/workbench/' + projectId + '/settings'));

  expect(errors, errors.join('\n')).toEqual([]);
});

test('M3-R5-02: 工作台进入无 TDZ、创作台返回后页签指示条恢复、图标篮保留未保存编辑及切图守卫', async ({ page }) => {
  const errors = collectErrors(page);
  await login(page);
  const projects=await (await page.request.get('/api/projects')).json();
  projectId=projects.projects.find((p:{slug:string})=>p.slug==='r5-fidelity').id;
  await page.route('**/api/ai/status',r=>r.fulfill({json:{enabled:true,mode:'local',provider:'ollama',model:'qa'}}));
  await page.goto('/workbench/' + projectId + '/draft');
  await expect(page.getByTestId('icon-specimen-grid')).toBeVisible();

  const tabs = page.locator('nav.wb-tabs');
  await expect(tabs).toBeVisible();
  const indicator = tabs.locator('.subtab-indicator');
  await expect(indicator).toHaveCSS('opacity', '1');
  const draftWidth = await indicator.evaluate((el) => el.getAttribute('style') ?? '');
  expect(draftWidth).toMatch(/width:\s*[1-9]\d*px/);

  await tabs.getByRole('button', { name: /版本管理/ }).click();
  await expect(page).toHaveURL(new RegExp('/workbench/' + projectId + '/versions'));
  await expect
    .poll(async () => indicator.evaluate((el) => el.getAttribute('style') ?? ''))
    .not.toMatch(/translateX\(0px\)/);

  await tabs.getByRole('button', { name: /图标草稿/ }).click();
  await expect(page.getByTestId('icon-specimen-grid')).toBeVisible();

  await page.getByTestId('wb-ai-create-btn').click();
  const creator = page.locator('.studio');
  await expect(creator).toBeVisible();
  await expect(creator.getByLabel('对话历史')).toBeVisible();
  await expect(page.getByTestId('wb-creator-back-btn')).toHaveAccessibleName('返回草稿');
  await expect(tabs).toHaveCount(0);
  await page.getByTestId('wb-creator-back-btn').click();
  await expect(creator).toBeHidden();
  await expect(tabs).toBeVisible();
  await expect(indicator).toHaveCSS('opacity', '1');
  await expect
    .poll(async () => indicator.evaluate((el) => el.getAttribute('style') ?? ''))
    .toMatch(/width:\s*[1-9]\d*px/);

  await page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="plus"]').click();
  const inspector = page.getByTestId('icon-inspector');
  await expect(inspector).toBeVisible();
  await inspector.locator('input[type="text"]').first().fill('加号守卫检查');
  await expect(page.getByTestId('inspector-save-state')).toContainText(/未保存/);

  await page.getByTestId('basket-trigger').click();
  // 非导航抽屉可直接打开，关闭后编辑值仍在；切换图标时必须有放弃确认。
  const basket=page.getByRole('dialog',{name:'图标篮'});
  await expect(basket).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(basket).toBeHidden();
  await expect(page.getByTestId('inspector-save-state')).toContainText(/未保存/);
  await page.locator('[data-icon-slug="home"] .specimen-stage').click();
  const guard = page.getByRole('dialog');
  await expect(guard).toBeVisible();
  await guard.getByRole('button', { name: '放弃修改' }).click();
  await expect(guard).toBeHidden();

  await page.goto('/admin');
  await expect(page.locator('[data-testid^=admin-tab-]')).toHaveCount(5);
  await expect(page.locator('table')).toContainText(/已启用|已停用/);
  await expect(page.locator('select, input[type="checkbox"], input[type="radio"], input[type="range"]')).toHaveCount(0);

  expect(errors.filter((e) => !e.includes('favicon')), errors.join('\n')).toEqual([]);
});
