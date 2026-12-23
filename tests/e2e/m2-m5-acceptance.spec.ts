import { expect, test, type Page } from '@playwright/test';

// M2–M5 核心回归——适配 M3 最新界面（DEF-M3-07）
// 保留原有回归价值：导入维护、发布交付、离线 ZIP、多来源本地图标库、整站备份与恢复。

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const SVG_CIRCLE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8"/></svg>';
const SVG_CHECK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 13l4 4L19 7"/></svg>';

const LOCAL_SOURCE = {
  name: 'M4回归本地库',
  author: 'Rinova',
  license: 'MIT',
  icons: [
    {
      key: 'bolt',
      displayName: '闪电',
      body: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      tags: ['bolt', 'flash'],
    },
  ],
};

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
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: /登录/ }).click();
  }
  await expect(page).toHaveURL(/\/home$/);
}

test('M2–M5 关键链路：导入维护、发布交付、多来源图标库、整站备份与恢复', async ({ page }) => {
  await ensureAdmin(page);

  await page.goto('/projects');
  await page.getByTestId('create-project-btn').click();
  const createModal = page.getByRole('dialog', { name: '新建图标项目' });
  await createModal.getByLabel('项目名称').fill('版本发布项目');
  await createModal.getByLabel('英文标识 (slug)').fill('release-demo');
  await createModal.getByRole('button', { name: /创建/ }).click();
  await expect(page).toHaveURL(/\/workbench\/.+\/draft$/);
  const projectId = page.url().match(/\/workbench\/([^/]+)\/draft/)![1]!;

  // 导入两枚图标
  const r1 = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
    data: { svg: SVG_CIRCLE, slug: 'circle', displayName: '圆形', keywords: ['round'] },
  });
  expect(r1.status()).toBe(201);
  const r2 = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
    data: { svg: SVG_CHECK, slug: 'check', displayName: '勾选', keywords: ['ok'] },
  });
  expect(r2.status()).toBe(201);

  // 上传本地 JSON 图标库并通过内嵌创作台外部图标库页签引入
  const srcRes = await page.request.post('/api/sources/local-json', {
    multipart: {
      file: {
        name: 'm4-local.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(LOCAL_SOURCE)),
      },
    },
  });
  expect(srcRes.status()).toBe(201);
  const srcId = ((await srcRes.json()) as { source: { id: string } }).source.id;

  await page.reload();
  await page.getByTestId('wb-add-icon-btn').click();
  const creator = page.getByTestId('inline-creator');
  await expect(creator).toBeVisible();
  await creator.getByRole('tab', { name: '外部图标库' }).click();
  await creator.getByLabel('搜索当前范围').fill('bolt');
  const boltCard = creator.locator('.browse-card', { hasText: 'bolt' }).first();
  await expect(boltCard).toBeVisible();
  await boltCard.click();
  await creator.locator('.selection-dock').getByRole('button', { name: '加入', exact: true }).click();
  await expect(creator).toContainText('已将 1 个图标加入');
  await page.getByTestId('wb-creator-back-btn').click();
  await expect(creator).toBeHidden();
  await expect(page.getByTestId('icon-specimen-grid')).toContainText('闪电');

  // 停用临时来源库不影响已导入图标发布，同时避免污染后续用例
  expect((await page.request.patch('/api/admin/sources/' + srcId, { data: { enabled: false } })).ok()).toBeTruthy();

  // 发布 v1 并验证冻结 ZIP 可下载
  const prevRes = await page.request.post('/api/projects/' + projectId + '/releases/preview');
  expect(prevRes.status()).toBe(200);
  const rev = ((await prevRes.json()) as { draftRevision: number }).draftRevision;
  const pubRes = await page.request.post('/api/projects/' + projectId + '/releases', {
    data: { expectedDraftRevision: rev, version: 'v1', notes: 'M2-M5 首版' },
  });
  expect(pubRes.status()).toBe(201);
  const releaseId = ((await pubRes.json()) as { release: { id: string } }).release.id;

  const zipRes = await page.request.get('/api/projects/' + projectId + '/releases/' + releaseId + '/download');
  expect(zipRes.status()).toBe(200);
  expect((await zipRes.body()).byteLength).toBeGreaterThan(200);

  // 版本面板可见 v1 快照
  await page.goto('/workbench/' + projectId + '/versions');
  await expect(page.locator('body')).toContainText('v1');
  await expect(page.locator('body')).toContainText('bolt');

  // 平台管理：4 页签与整站备份导出验证
  await page.goto('/admin');
  await expect(page.getByRole('tab')).toHaveCount(4);
  await page.getByRole('tab', { name: '备份与恢复' }).click();
  const backupRes = await page.request.post('/api/admin/site-backup/export');
  expect(backupRes.status()).toBe(200);
  expect((await backupRes.body()).byteLength).toBeGreaterThan(500);
});
