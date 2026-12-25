import { expect, test, type Page } from '@playwright/test';

// V1.1 核心回归（T01–T05）——适配 M3 最新界面（DEF-M3-07）

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };
const SVG_UPLOAD =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 12l9-9 9 9"/><path d="M5 10v10h14V10"/></svg>';
const SVG_PASTE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/></svg>';

let publishedProjectId = '';

async function assertCleanCopy(page: Page): Promise<void> {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\bR(?:0[1-9]|[1-4][0-9])\b/);
  expect(text).not.toMatch(/\b(?:SOURCE_OFFLINE_UNAVAILABLE|ICON_SLUG_CONFLICT|PROJECT_ARCHIVED|INVALID_INPUT|UNAUTHENTICATED)\b/);
}

async function ensureAdmin(page: Page): Promise<void> {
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
    await page.getByLabel('账号').fill(ADMIN.username);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: /登录/ }).click();
  }
  await expect(page).toHaveURL(/\/home$/);
}

test.describe.configure({ mode: 'default' });

test('T02 & T05: 全局壳层、三套色系+夜间持久化、快捷键、旧路由重定向与平台管理', async ({ page }) => {
  await ensureAdmin(page);
  await expect(page.locator('.mast-brand .plate-b[viewBox="0 0 128 48"]')).toBeVisible();
  const navLinks = page.locator('.mast-nav a');
  await expect(navLinks).toHaveCount(3);

  await expect(page.locator('body')).toHaveClass(/theme-slate/);
  await page.keyboard.press('2');
  await expect(page.locator('body')).toHaveClass(/theme-terracotta/);
  await page.keyboard.press('3');
  await expect(page.locator('body')).toHaveClass(/theme-sage/);

  await page.getByTestId('appearance-trigger').click();
  await page.getByTestId('appearance-menu').getByRole('switch', { name: /夜间模式/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).toHaveClass(/invert/);

  await page.reload();
  await expect(page.locator('body')).toHaveClass(/theme-sage/);
  await expect(page.locator('body')).toHaveClass(/invert/);

  await page.keyboard.press('1');
  await page.getByTestId('appearance-trigger').click();
  const nightOff = page.getByTestId('appearance-menu').getByRole('switch', { name: /夜间模式/ });
  if ((await nightOff.getAttribute('aria-checked')) === 'true') {
    await nightOff.click();
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).toHaveClass(/theme-slate/);
  await expect(page.locator('body')).not.toHaveClass(/invert/);

  await page.goto('/library');
  await expect(page).toHaveURL(/\/projects$/);
  await page.goto('/versions');
  await expect(page).toHaveURL(/\/projects$/);

  await page.goto('/admin');
  await expect(page.locator('[data-testid^=admin-tab-]')).toHaveCount(5);
  await assertCleanCopy(page);
});

test('T01 & T03 & T04: 版本号无 vv1、消费态隔离、工作台归档只读与首页归档徽标', async ({ page }) => {
  await ensureAdmin(page);

  const pRes = await page.request.post('/api/projects', {
    data: { name: '品牌核心图标', slug: 'brand-core-v11', description: 'V1.1 验收库' },
  });
  expect(pRes.status()).toBe(201);
  publishedProjectId = ((await pRes.json()) as { project: { id: string } }).project.id;

  await page.request.post('/api/projects/' + publishedProjectId + '/imports/commit', {
    data: { svg: SVG_UPLOAD, slug: 'home-v11', displayName: '首页房子' },
  });
  await page.request.post('/api/projects/' + publishedProjectId + '/imports/commit', {
    data: { svg: SVG_PASTE, slug: 'search-v11', displayName: '搜索放大镜' },
  });

  const prevRes = await page.request.post('/api/projects/' + publishedProjectId + '/releases/preview');
  const rev = ((await prevRes.json()) as { draftRevision: number }).draftRevision;
  const pubRes = await page.request.post('/api/projects/' + publishedProjectId + '/releases', {
    data: { expectedDraftRevision: rev, version: 'v1', notes: 'V1.1 回归首版' },
  });
  expect(pubRes.status()).toBe(201);

  // 首页与消费态使用页均不出现 vv1 且无内部需求编号
  await page.goto('/home');
  await expect(page.locator('body')).not.toContainText('vv1');
  await expect(page.getByTestId('home-library-wall')).toContainText('品牌核心图标');
  await assertCleanCopy(page);

  await page.goto('/use/' + publishedProjectId);
  await expect(page.locator('body')).not.toContainText('vv1');
  await expect(page.getByRole('button', { name: '发布新版本' })).toHaveCount(0);
  await assertCleanCopy(page);

  // 归档项目 -> 工作台只读横幅 + 首页已归档徽标
  const archRes = await page.request.post('/api/projects/' + publishedProjectId + '/archive');
  expect(archRes.status()).toBe(200);

  await page.goto('/workbench/' + publishedProjectId + '/draft');
  await expect(page.locator('body')).toContainText('已归档');
  await expect(page.getByTestId('wb-add-icon-btn')).toHaveCount(0);

  await page.goto('/home');
  await expect(page.locator('[data-project-slug="brand-core-v11"] .card-ver')).toContainText('归档');
});
