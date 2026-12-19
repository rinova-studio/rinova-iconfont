import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// V1.0 核心回归（M2–M5）——第 2 轮回归测试适配 V1.1 路由与界面（DEF-03）
// 保留原有回归价值：导入维护、发布交付、归档只读、项目内多来源图标库引入、整站备份与恢复。

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const SVG_HOME =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>';
const SVG_SEARCH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/></svg>';

const LOCAL_LIBRARY = {
  name: 'E2E 本地库',
  author: 'Rina',
  license: 'MIT',
  licenseUrl: 'https://example.com/license',
  homepageUrl: 'https://example.com',
  icons: [
    {
      key: 'search',
      displayName: '搜索',
      body: '<path d="M2 2h20v20H2z"/>',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      tags: ['e2e'],
    },
    {
      key: 'cloud',
      displayName: '云',
      body: '<circle cx="12" cy="12" r="8"/>',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      tags: ['e2e'],
    },
  ],
};

test.describe.configure({ mode: 'serial' });

async function login(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('登录名').fill(username);
  await page.getByLabel('密码').fill(password);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

async function ensureLoggedInAsAdmin(page: Page): Promise<void> {
  if (page.url().includes('/login')) {
    await login(page, ADMIN.username, ADMIN.password);
  } else {
    const response = await page.request.get('/api/auth/me');
    if (response.status() !== 200) {
      await login(page, ADMIN.username, ADMIN.password);
    }
  }
}

test('M2–M5 关键链路：导入维护、发布交付、多来源图标库、整站备份与恢复', async ({
  page,
}) => {
  const statusResponse = await page.request.get('/api/auth/status');
  const status = (await statusResponse.json()) as { initialized: boolean };
  if (status.initialized) {
    await login(page, ADMIN.username, ADMIN.password);
  } else {
    await page.goto('/setup');
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('显示昵称').fill(ADMIN.displayName);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: '完成初始化并进入' }).click();
    await expect(page).toHaveURL(/\/home$/);
  }

  await page.goto('/projects');
  await page.getByRole('button', { name: '+ 新建项目' }).first().click();
  await page.getByLabel('项目名称').fill('版本发布项目');
  await page.getByLabel('英文标识（选填）').fill('release-demo');
  await page.getByRole('button', { name: '创建并进入工作台' }).click();
  await expect(page).toHaveURL(/\/workbench\/[0-9A-Z]{26}\/draft$/);
  const projectId = page.url().match(/\/workbench\/([0-9A-Z]{26})\/draft$/)?.[1] ?? '';
  expect(projectId).toMatch(/^[0-9A-Z]{26}$/);

  for (const [slug, displayName, svg, fileName] of [
    ['home', '首页', SVG_HOME, 'home.svg'],
    ['search', '搜索', SVG_SEARCH, 'search.svg'],
  ] as const) {
    const response = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
      data: { svg, slug, displayName, keywords: [displayName], fileName },
    });
    expect(response.status()).toBe(201);
  }

  await page.reload();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);

  await page.locator('.glyph-cell', { hasText: '首页' }).click();
  const drawer = page.locator('.drawer');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: '基础属性与代码' }).click();
  await expect(drawer.locator('code, pre').filter({ hasText: 'icon-home' }).first()).toBeVisible();
  await expect(drawer).toContainText('icon-home');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // 发布交付
  await page.getByRole('button', { name: /发布新版本/ }).click();
  const pubModal = page.locator('.modal');
  await expect(pubModal).toBeVisible();
  const publishButton = page.getByRole('button', { name: /确认发布 v1/ });
  await expect(publishButton).toBeVisible();
  await publishButton.click();
  // V1.1 发布成功后工作台自动关闭发布弹窗并切换到「版本管理」子视图
  await expect(page.locator('.toast').filter({ hasText: '版本 v1 已发布' })).toBeVisible({ timeout: 20_000 });
  await expect(pubModal).toBeHidden({ timeout: 20_000 });
  await expect(page).toHaveURL(new RegExp('/workbench/' + projectId + '/versions$'));
  await expect(page.locator('.wb-tab[aria-selected="true"]')).toContainText('版本管理');
  await expect(page.locator('h2.vd-ver')).toHaveText('v1');
  await expect(page.locator('body')).not.toContainText('vv1');

  const releasesResponse = await page.request.get('/api/projects/' + projectId + '/releases');
  expect(releasesResponse.status()).toBe(200);
  const releasesJson = (await releasesResponse.json()) as {
    releases: Array<{ id: string; version: string; zipFileName: string }>;
  };
  expect(releasesJson.releases).toHaveLength(1);
  expect(releasesJson.releases[0]?.version).toBe('v1');
  const zipResponse = await page.request.get(
    '/api/projects/' + projectId + '/releases/' + releasesJson.releases[0]!.id + '/download',
  );
  expect(zipResponse.status()).toBe(200);
  const zipBuffer = await zipResponse.body();
  expect(zipBuffer[0]).toBe(0x50);
  expect(zipBuffer[1]).toBe(0x4b);

  // 归档只读与解除归档
  const archiveResponse = await page.request.post('/api/projects/' + projectId + '/archive');
  expect(archiveResponse.status()).toBe(200);
  await page.goto('/projects/' + projectId);
  await expect(page).toHaveURL(new RegExp('/workbench/' + projectId + '/draft$'));
  await expect(page.locator('.archived-banner')).toBeVisible();
  await expect(page.getByRole('button', { name: /添加图标/ }).first()).toBeDisabled();
  const unarchiveResponse = await page.request.post('/api/projects/' + projectId + '/unarchive');
  expect(unarchiveResponse.status()).toBe(200);
  await page.reload();
  await expect(page.locator('.archived-banner')).toBeHidden();

  // 项目内多来源图标库：V1.1 已移除平台级图标源管控与独立图标库页，改为工作台「添加图标 → 引入外部图标」
  const projectBResponse = await page.request.post('/api/projects', {
    data: { name: '图标库导入项目', slug: 'library-import-demo' },
  });
  expect(projectBResponse.status()).toBe(201);
  const projectB = (await projectBResponse.json()) as { project: { id: string } };
  const projectBId = projectB.project.id;

  await page.goto('/admin');
  await expect(page.getByRole('tab')).toHaveCount(3);
  await expect(page.getByRole('tab', { name: '图标源与离线同步' })).toHaveCount(0);
  await page.goto('/library?projectId=' + projectBId);
  await expect(page).toHaveURL(/\/projects(?:\?.*)?$/);

  await page.goto('/workbench/' + projectBId + '/draft');
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  const addDrawer = page.getByRole('dialog', { name: '添加图标到当前项目' });
  await expect(addDrawer).toBeVisible();
  await addDrawer.getByRole('tab', { name: '引入外部图标' }).click();
  await addDrawer.getByRole('button', { name: '+ 自定义图库' }).click();
  await addDrawer.getByRole('button', { name: '本地 JSON / ZIP' }).click();
  await addDrawer.locator('input[type="file"][accept=".json,.zip"]').setInputFiles({
    name: 'local-demo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(LOCAL_LIBRARY)),
  });
  await expect(page.locator('.toast').filter({ hasText: '已导入本地图库「E2E 本地库」' })).toBeVisible();
  await expect(addDrawer.locator('.ext-select')).toContainText('E2E 本地库');

  await addDrawer.locator('.ext-search').fill('e2e');
  await addDrawer.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(addDrawer.locator('.ext-cell')).toHaveCount(2);
  await addDrawer.locator('.ext-cell').nth(0).click();
  await addDrawer.locator('.ext-cell').nth(1).click();
  await addDrawer.getByRole('button', { name: '确认引入 (2)' }).click();
  await expect(addDrawer).toBeHidden();
  await expect(page.locator('.glyph-cell')).toHaveCount(2);

  const projectBIcons = await page.request.get('/api/projects/' + projectBId + '/icons');
  expect(projectBIcons.status()).toBe(200);
  const projectBIconsJson = (await projectBIcons.json()) as {
    icons: Array<{ slug: string; sourceMeta?: { sourceName?: string } }>;
    total: number;
  };
  expect(projectBIconsJson.total).toBe(2);
  expect(projectBIconsJson.icons.map((item) => item.slug).sort()).toEqual(['cloud', 'search']);
  expect(projectBIconsJson.icons.every((item) => item.sourceMeta?.sourceName === 'E2E 本地库')).toBe(
    true,
  );

  // 整站备份与恢复
  await page.goto('/admin');
  await page.getByRole('tab', { name: '备份与恢复' }).click();
  await expect(page.locator('.site-backup-section')).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.locator('.site-backup-export-btn').click();
  const download = await downloadPromise;
  const backupPath = path.join(
    mkdtempSync(path.join(tmpdir(), 'rinova-e2e-site-')),
    download.suggestedFilename(),
  );
  await download.saveAs(backupPath);
  const backupBytes = readFileSync(backupPath);
  expect(backupBytes[0]).toBe(0x1f);
  expect(backupBytes[1]).toBe(0x8b);
  expect(download.suggestedFilename()).toMatch(/^rinova-site-backup-.*\.tar\.gz$/);
  await expect(page.locator('.site-backup-export-info')).toBeVisible();

  await page.locator('#site-backup-file').setInputFiles(backupPath);
  await page.locator('.site-backup-analyze-btn').click();
  await expect(page.locator('.site-analysis')).toBeVisible();
  await expect(page.locator('.site-analysis')).toContainText('版本发布项目');
  await page.getByRole('checkbox', { name: '确认整站恢复' }).click();
  await page.locator('.site-restore-submit-btn').click();
  await expect(page.locator('.site-restore-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.site-restore-result')).toContainText('整站恢复成功');

  await page.locator('.site-restore-reload-btn').click();
  await page.waitForLoadState('networkidle');
  await ensureLoggedInAsAdmin(page);
  const projectAfterRestore = await page.request.get('/api/projects/' + projectBId);
  expect(projectAfterRestore.status()).toBe(200);
  await page.goto('/admin');
  await page.getByRole('tab', { name: '备份与恢复' }).click();
  await expect(page.locator('.site-auto-backup-section')).toBeVisible();
  const autoRow = page.locator('.site-auto-backup-row').first();
  await expect(autoRow).toBeVisible();

  await autoRow.locator('.site-auto-backup-restore-btn').click();
  await expect(page.locator('.site-auto-restore-confirm-btn')).toBeVisible();
  await page.locator('.site-auto-restore-confirm-btn').click();
  await expect(page.locator('.site-restore-result')).toBeVisible({ timeout: 20_000 });

  await page.locator('.site-restore-reload-btn').click();
  await page.waitForLoadState('networkidle');
  await ensureLoggedInAsAdmin(page);
  const projectAfterAutoRestore = await page.request.get('/api/projects/' + projectId);
  expect(projectAfterAutoRestore.status()).toBe(200);
});
