import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const PORT = 3101;
const BASE_URL = 'http://127.0.0.1:' + String(PORT);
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
      displayName: '离线图标',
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
      const response = await fetch(BASE_URL + '/api/health');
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

test('M5 / V1.1 离线模式：顶栏降级横幅、平台管理离线态与工作台本地库引入', async ({ page }) => {
  await page.goto('/setup');
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('显示昵称').fill(ADMIN.displayName);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: '完成初始化并进入' }).click();
  await expect(page).toHaveURL(/\/home$/);

  const offlineBanner = page.locator('[data-testid="offline-banner"]');
  await expect(offlineBanner).toBeVisible();
  await expect(offlineBanner).toContainText('离线模式');

  const projectResponse = await page.request.post('/api/projects', {
    data: { name: '离线项目', slug: 'offline-demo' },
  });
  expect(projectResponse.status()).toBe(201);
  const projectBody = (await projectResponse.json()) as { project: { id: string } };
  const projectId = projectBody.project.id;

  const sourceResponse = await page.request.post('/api/sources/local-json', {
    multipart: {
      file: {
        name: 'offline-local.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(LOCAL_LIBRARY)),
      },
    },
  });
  expect(sourceResponse.status()).toBe(201);

  const catalogResponse = await page.request.get('/api/sources/iconify/catalog');
  expect(catalogResponse.status()).toBe(503);
  expect((await catalogResponse.json()) as unknown).toMatchObject({
    error: { code: 'SOURCE_OFFLINE_UNAVAILABLE' },
  });

  // AdminView 离线同步设置 Tab 展示内网离线态
  await page.goto('/admin');
  await page.getByRole('tab', { name: '离线同步设置' }).click();
  await expect(page.getByText('当前运行态：内网离线')).toBeVisible();

  // Workbench AddIconDrawer 外部源 Tab 在断网时仍可使用已上传本地库
  await page.goto('/workbench/' + projectId + '/draft');
  await expect(page.locator('[data-testid="offline-banner"]')).toBeVisible();
  await page.getByRole('button', { name: /添加图标/ }).first().click();
  const drawer = page.locator('.drawer');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('tab', { name: '引入外部图标' }).click();
  await drawer.getByPlaceholder(/搜索/).fill('offline');
  await drawer.getByRole('button', { name: /搜索/ }).click();
  const extCard = drawer.locator('.ext-cell').first();
  await expect(extCard).toBeVisible();
  await extCard.click();
  await drawer.getByRole('button', { name: /确认引入/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.glyph-cell')).toHaveCount(1);
  await expect(page.locator('.glyph-cell')).toContainText('离线图标');
});

