import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const PORT = 3101;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DATA_DIR = '/tmp/rinova-e2e-offline-data';
const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const LOCAL_LIBRARY = {
  name: '离线本地库',
  author: 'Rina',
  license: 'MIT',
  icons: [
    {
      key: 'offline-icon',
      name: '离线图标',
      body: '<path d="M3 3h18v18H3z"/>',
      width: 24,
      height: 24,
      viewBox: '0 0 24 24',
      tags: ['offline'],
    },
  ],
};

test.use({ baseURL: BASE_URL });

let server: ChildProcess | null = null;

async function waitForHealth(timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(`${BASE_URL}/api/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // retry until timeout
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('离线模式测试服务启动超时');
}

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await expect(page).toHaveURL(/\/projects$/);
}

test.beforeAll(async () => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  server = spawn(process.execPath, ['apps/server/dist/index.js'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(PORT),
      DATA_DIR,
      OFFLINE_MODE: 'true',
    },
    stdio: 'ignore',
  });
  await waitForHealth();
});

test.afterAll(async () => {
  if (!server) {
    return;
  }
  const current = server;
  server = null;
  await new Promise<void>((resolve) => {
    current.once('exit', () => resolve());
    current.kill('SIGTERM');
    setTimeout(() => {
      if (!current.killed) {
        current.kill('SIGKILL');
      }
      resolve();
    }, 3000);
  });
  rmSync(DATA_DIR, { recursive: true, force: true });
});

test('M5 离线模式：顶栏降级横幅、外部源禁用提示与本地库可用', async ({ page }) => {
  await page.goto('/setup');
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('显示昵称').fill(ADMIN.displayName);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: '完成初始化并进入' }).click();
  await expect(page).toHaveURL(/\/projects$/);

  const offlineBanner = page.locator('[data-testid="offline-banner"]');
  await expect(offlineBanner).toBeVisible();
  await expect(offlineBanner).toContainText('离线模式');

  const projectResponse = await page.request.post('/api/projects', {
    data: { name: '离线项目', slug: 'offline-demo' },
  });
  expect(projectResponse.status()).toBe(201);
  const projectBody = (await projectResponse.json()) as { project: { id: string } };
  const projectId = projectBody.project.id;

  const sourceResponse = await page.request.post('/api/admin/sources/local-json', {
    multipart: {
      file: {
        name: 'offline-local.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(LOCAL_LIBRARY)),
      },
    },
  });
  expect(sourceResponse.status()).toBe(201);
  const sourceBody = (await sourceResponse.json()) as { source: { id: string } };
  const patchResponse = await page.request.patch(`/api/admin/sources/${sourceBody.source.id}`, {
    data: { isDefaultScope: true },
  });
  expect(patchResponse.status()).toBe(200);

  const catalogResponse = await page.request.get('/api/admin/sources/iconify/catalog');
  expect(catalogResponse.status()).toBe(503);
  expect((await catalogResponse.json()) as unknown).toMatchObject({
    error: { code: 'SOURCE_OFFLINE_UNAVAILABLE' },
  });

  await page.goto('/admin');
  await page.getByRole('tab', { name: '图标源与离线同步' }).click();
  await expect(page.locator('.offline-notice')).toContainText('离线模式不可外网同步');
  await expect(page.locator('.catalog-section')).toContainText('离线模式不可外网同步');

  await page.goto(`/library?projectId=${projectId}`);
  await expect(page.locator('[data-testid="offline-banner"]')).toBeVisible();
  await expect(page.locator('.offline-inline-hint')).toContainText('离线模式');
  await page.getByLabel('搜索跨来源图标').fill('offline');
  await page.getByRole('button', { name: '跨来源搜索' }).click();
  const card = page.locator('.icon-card').first();
  await expect(card).toContainText('离线本地库');
  await card.getByRole('button', { name: '加入购物车' }).click();
  await page.getByRole('button', { name: /跨库购物车/ }).click();
  await page.locator('.drawer').getByRole('button', { name: '导入到目标项目' }).click();
  await expect(page.locator('.draft-row')).toHaveCount(1);
  await page.getByRole('button', { name: '确认导入（1 枚）' }).click();
  await expect(page.locator('.result-card')).toContainText('成功 1（新建 1 / 覆盖 0）');

  await page.goto('/projects');
  await page.goto(`/projects/${projectId}`);
  await expect(page.locator('.cell')).toHaveCount(1);
  await expect(page.locator('.cell')).toContainText('离线图标');
});
