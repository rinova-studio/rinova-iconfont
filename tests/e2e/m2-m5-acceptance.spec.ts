import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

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
      name: '搜索',
      body: '<path d="M2 2h20v20H2z"/>',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      tags: ['e2e'],
    },
    {
      key: 'cloud',
      name: '云',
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
  await expect(page).toHaveURL(/\/projects$/);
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
    await expect(page).toHaveURL(/\/projects$/);
  }

  await page.getByRole('button', { name: '+ 新建项目' }).first().click();
  await page.getByPlaceholder('例如：运营中台').fill('版本发布项目');
  await page.getByPlaceholder('例如：ops-console').fill('release-demo');
  await page.getByRole('button', { name: '创建项目' }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9A-Z]{26}$/);
  const projectId = page.url().split('/').pop() ?? '';
  expect(projectId).toMatch(/^[0-9A-Z]{26}$/);

  for (const [slug, displayName, svg, fileName] of [
    ['home', '首页', SVG_HOME, 'home.svg'],
    ['search', '搜索', SVG_SEARCH, 'search.svg'],
  ] as const) {
    const response = await page.request.post(`/api/projects/${projectId}/imports/commit`, {
      data: { svg, slug, displayName, keywords: [displayName], fileName },
    });
    expect(response.status()).toBe(201);
  }

  await page.reload();
  await expect(page.locator('.cell')).toHaveCount(2);

  await page.locator('.cell', { hasText: '首页' }).click();
  const drawer = page.locator('.drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('.icon-home');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  await page.locator('.ed-actions').getByRole('button', { name: /PUBLISH/ }).click();
  await expect(page.locator('.modal')).toBeVisible();
  const publishButton = page.getByRole('button', { name: /确认发布 v1/ });
  await expect(publishButton).toBeVisible();
  await publishButton.click();
  await expect(page.locator('.success-box')).toBeVisible();
  await expect(page.locator('.success-box')).toContainText('v1');
  await page.getByRole('button', { name: '前往版本交付页 →' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/versions$`));
  await expect(page.locator('.page-title')).toContainText('版本交付历史');

  const releasesResponse = await page.request.get(`/api/projects/${projectId}/releases`);
  expect(releasesResponse.status()).toBe(200);
  const releasesJson = (await releasesResponse.json()) as {
    releases: Array<{ id: string; version: string; zipFileName: string }>;
  };
  expect(releasesJson.releases).toHaveLength(1);
  expect(releasesJson.releases[0]?.version).toBe('v1');
  const zipResponse = await page.request.get(
    `/api/projects/${projectId}/releases/${releasesJson.releases[0]!.id}/download`,
  );
  expect(zipResponse.status()).toBe(200);
  const zipBuffer = await zipResponse.body();
  expect(zipBuffer[0]).toBe(0x50);
  expect(zipBuffer[1]).toBe(0x4b);

  const archiveResponse = await page.request.post(`/api/projects/${projectId}/archive`);
  expect(archiveResponse.status()).toBe(200);
  await page.goto(`/projects/${projectId}`);
  await expect(page.locator('.archive-banner')).toBeVisible();
  const unarchiveResponse = await page.request.post(`/api/projects/${projectId}/unarchive`);
  expect(unarchiveResponse.status()).toBe(200);
  await page.reload();
  await expect(page.locator('.archive-banner')).toBeHidden();

  const projectBResponse = await page.request.post('/api/projects', {
    data: { name: '图标库导入项目', slug: 'library-import-demo' },
  });
  expect(projectBResponse.status()).toBe(201);
  const projectB = (await projectBResponse.json()) as { project: { id: string } };
  const projectBId = projectB.project.id;

  await page.goto('/admin');
  await page.getByRole('tab', { name: '图标源与离线同步' }).click();
  await expect(page.locator('.admin-sources')).toBeVisible();
  await page.getByRole('button', { name: '+ 添加自定义源' }).click();
  await expect(page.locator('.modal')).toBeVisible();
  await page.getByRole('tab', { name: '本地 JSON', exact: true }).click();
  await page.locator('#local-json-file').setInputFiles({
    name: 'local-demo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(LOCAL_LIBRARY)),
  });
  await page.getByRole('button', { name: '上传并导入' }).click();
  await expect(page.locator('.toast').filter({ hasText: '已添加图标源' })).toBeVisible();
  const sourceRow = page.locator('.source-admin-row', { hasText: 'E2E 本地库' });
  await expect(sourceRow).toBeVisible();
  await sourceRow.getByRole('button', { name: '设为团队默认' }).click();
  await expect(sourceRow).toContainText('团队默认范围');

  await page.goto(`/library?projectId=${projectBId}`);
  await expect(page.getByRole('heading', { name: '多来源图标库' })).toBeVisible();
  await expect(page.locator('#library-target-project')).toHaveValue(projectBId);
  const sourceOption = page.locator('.source-option', { hasText: 'E2E 本地库' });
  await expect(sourceOption).toBeVisible();
  if (!(await sourceOption.locator('input[type="checkbox"]').isChecked())) {
    await sourceOption.locator('input[type="checkbox"]').check();
  }
  await page.getByLabel('搜索跨来源图标').fill('e2e');
  await page.getByRole('button', { name: '跨来源搜索' }).click();
  await expect(page.locator('.icon-card')).toHaveCount(2);
  await expect(page.locator('.icon-card').first()).toContainText('E2E 本地库');

  await page.locator('.preview-area').first().click();
  await expect(page.locator('.modal')).toBeVisible();
  await expect(page.locator('.modal')).toContainText('E2E 本地库');
  await page.locator('.modal').getByRole('button', { name: /关闭|取消/ }).last().click();

  await page.locator('.icon-card').nth(0).getByRole('button', { name: '加入购物车' }).click();
  await page.locator('.icon-card').nth(1).getByRole('button', { name: '加入购物车' }).click();
  await page.getByRole('button', { name: /跨库购物车/ }).click();
  const cartDrawer = page.locator('.drawer');
  await expect(cartDrawer).toContainText('已选 2 枚图标');
  await cartDrawer.getByRole('button', { name: '导入到目标项目' }).click();
  await expect(page.locator('.draft-row')).toHaveCount(2);
  await page.getByRole('button', { name: '确认导入（2 枚）' }).click();
  await expect(page.locator('.result-card')).toContainText('成功 2（新建 2 / 覆盖 0）');

  const projectBIcons = await page.request.get(`/api/projects/${projectBId}/icons`);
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

  await page.locator('.modal').getByRole('button', { name: '关闭' }).click();
  await page.keyboard.press('Escape');
  await page.goto('/admin');
  await page.getByRole('tab', { name: '整站备份与恢复' }).click();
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
  await page.locator('.site-restore-confirm-checkbox').check();
  await page.locator('.site-restore-submit-btn').click();
  await expect(page.locator('.site-restore-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.site-restore-result')).toContainText('整站恢复成功');

  await page.locator('.site-restore-reload-btn').click();
  await page.waitForLoadState('networkidle');
  await ensureLoggedInAsAdmin(page);
  const projectAfterRestore = await page.request.get(`/api/projects/${projectBId}`);
  expect(projectAfterRestore.status()).toBe(200);
  await page.goto('/admin');
  await page.getByRole('tab', { name: '整站备份与恢复' }).click();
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
  const projectAfterAutoRestore = await page.request.get(`/api/projects/${projectId}`);
  expect(projectAfterAutoRestore.status()).toBe(200);
});
