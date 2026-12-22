import { createServer, type Server } from 'node:http';
import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const BASE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 8h6v6H2z" fill="currentColor"/><path d="M16 8h6v6h-6z" fill="currentColor"/></svg>';
const EDITED_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="5" cy="11" r="3" fill="currentColor"/><path d="M16 8h6v6h-6z" fill="currentColor"/></svg>';
const OUTSIDE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="5" cy="11" r="3" fill="currentColor"/><path d="M16 4h6v6h-6z" fill="currentColor"/></svg>';

async function login(page: Page): Promise<void> {
  const statusRes = await page.request.get('/api/auth/status');
  const status = (await statusRes.json()) as { initialized: boolean };
  if (!status.initialized) {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('显示昵称').fill(ADMIN.displayName);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: '完成初始化并进入' }).click();
    await expect(page).toHaveURL(/\/home$/);
    return;
  }
  await page.goto('/login');
  await page.getByLabel('登录名').fill(ADMIN.username);
  await page.getByLabel('密码').fill(ADMIN.password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/home$/);
}

test.describe.configure({ mode: 'serial' });

let mock: Server;
let mockBase = '';
let projectId = '';
let iconId = '';
const efforts: Array<string | undefined> = [];

test.beforeAll(async () => {
  mock = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/tags') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'r8-local' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}') as { messages?: Array<{ content?: string }>; reasoning_effort?: string };
        efforts.push(body.reasoning_effort);
        const prompt = (body.messages ?? []).map((m) => m.content ?? '').join('\n');
        const svg = prompt.includes('越界测试') ? OUTSIDE_SVG : EDITED_SVG;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: { content: JSON.stringify({ summary: '左侧方块改为圆形', svg }) } }));
      });
      return;
    }
    res.writeHead(404);
    res.end('missing');
  });
  await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const addr = mock.address();
  if (!addr || typeof addr === 'string') throw new Error('mock 未监听');
  mockBase = 'http://127.0.0.1:' + addr.port;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => mock.close(() => resolve()));
});

async function catalog(page: Page) {
  const res = await page.request.get('/api/admin/ai-config/catalog');
  expect(res.status()).toBe(200);
  return (await res.json()) as {
    revision: number;
    connections: Array<{ id: string; name: string; models: Array<{ key: string }> }>;
  };
}

async function mutate(page: Page, change: Record<string, unknown>) {
  const current = await catalog(page);
  const res = await page.request.post('/api/admin/ai-config/catalog', {
    data: { revision: current.revision, change },
  });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as Awaited<ReturnType<typeof catalog>>;
}

async function selectLeftRegion(page: Page) {
  const canvas = page.getByLabel('图标画布，方向键微调');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('画布不可见');
  await page.getByRole('button', { name: '框选局部精修' }).click();
  await page.mouse.move(box.x + box.width * 0.02, box.y + box.height * 0.15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.46, box.y + box.height * 0.85, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.selection')).toBeVisible();
}

test('M3-R8-01: 已有图标局部调整的框选提案、放弃、接受、撤销与保存冲突', async ({ page }) => {
  await login(page);
  const added = await mutate(page, {
    action: 'connection',
    name: 'R8 本地模拟',
    mode: 'local',
    provider: 'ollama',
    baseUrl: mockBase,
  });
  const conn = added.connections.find((c) => c.name === 'R8 本地模拟');
  expect(conn).toBeTruthy();
  const withModel = await mutate(page, {
    action: 'add',
    connectionId: conn!.id,
    model: 'r8-local',
    displayName: 'R8 局部模型',
    initial: null,
  });
  const model = withModel.connections.find((c) => c.id === conn!.id)!.models[0]!;
  await mutate(page, { action: 'test', key: model.key });
  await mutate(page, { action: 'enable', key: model.key, enabled: true, makeDefault: true });
  await mutate(page, { action: 'service', enabled: true });

  const project = await page.request.post('/api/projects', {
    data: { name: 'R8 局部调整库', slug: 'r8-adjust', description: '第 8 轮' },
  });
  expect(project.status()).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
  const imported = await page.request.post('/api/projects/' + projectId + '/imports/commit', {
    data: { slug: 'pair', displayName: '双块', svg: BASE_SVG, keywords: [] },
  });
  expect(imported.status(), await imported.text()).toBe(201);
  iconId = ((await imported.json()) as { icon: { id: string } }).icon.id;

  await page.goto('/workbench/' + projectId + '/draft');
  await page.getByTestId('icon-specimen-grid').locator('[data-icon-slug="pair"]').click();
  await page.getByRole('button', { name: 'AI 调整' }).click();
  await expect(page.getByText('AI 局部调整')).toBeVisible();
  const picker = page.getByRole('combobox', { name: '选择模型' });
  if (await picker.count()) {
    await picker.click();
    await page.getByRole('option', { name: 'R8 局部模型' }).click();
    await expect(picker).toContainText('R8 局部模型');
  } else {
    await expect(page.getByText('R8 局部模型')).toBeVisible();
  }

  await selectLeftRegion(page);
  await page.getByPlaceholder('描述选区内要修改的内容').fill('把左侧方块改成圆形');
  await page.getByRole('button', { name: '重绘选区' }).click();
  await expect(page.getByRole('button', { name: '接受修改' }).first()).toBeVisible();
  await expect(page.getByTestId('ai-region-compare')).toBeVisible();

  await page.getByRole('button', { name: '放弃修改' }).first().click();
  await expect(page.getByRole('button', { name: '接受修改' })).toHaveCount(0);
  const before = await page.request.get('/api/projects/' + projectId + '/icons/' + iconId);
  const beforeIcon = (await before.json()) as { icon: { originalSvg: string; version: number; displayName: string } };
  expect(beforeIcon.icon.originalSvg).toContain('M2 8h6v6H2z');

  await selectLeftRegion(page);
  await page.getByPlaceholder('描述选区内要修改的内容').fill('越界测试 改动右侧');
  await page.getByRole('button', { name: '重绘选区' }).click();
  await expect(page.getByRole('alert')).toContainText(/超出了选区|原图已保留/);
  await expect(page.getByRole('button', { name: '接受修改' })).toHaveCount(0);

  await selectLeftRegion(page);
  await page.getByPlaceholder('描述选区内要修改的内容').fill('把左侧方块改成圆形');
  await page.getByRole('button', { name: '重绘选区' }).click();
  await expect(page.getByRole('button', { name: '接受修改' }).first()).toBeVisible();
  await page.getByRole('button', { name: '接受修改' }).first().click();
  await expect(page.getByRole('button', { name: '接受修改' })).toHaveCount(0);
  const unsaved = await page.request.get('/api/projects/' + projectId + '/icons/' + iconId);
  expect(((await unsaved.json()) as { icon: { originalSvg: string } }).icon.originalSvg).toContain('M2 8h6v6H2z');

  await page.getByRole('button', { name: '撤销' }).click();
  await page.getByRole('button', { name: '重做' }).click();

  const current = await page.request.get('/api/projects/' + projectId + '/icons/' + iconId);
  const version = ((await current.json()) as { icon: { version: number } }).icon.version;
  const bump = await page.request.patch('/api/projects/' + projectId + '/icons/' + iconId, {
    data: { displayName: '双块已被他人修改', expectedVersion: version },
  });
  expect(bump.status(), await bump.text()).toBe(200);

  await page.getByRole('button', { name: '保存到草稿' }).click();
  await expect(page.getByRole('alert')).toContainText(/冲突|未保存|版本|已被/);
  const afterConflict = await page.request.get('/api/projects/' + projectId + '/icons/' + iconId);
  const conflictIcon = (await afterConflict.json()) as { icon: { originalSvg: string; displayName: string } };
  expect(conflictIcon.icon.displayName).toBe('双块已被他人修改');
  expect(conflictIcon.icon.originalSvg).toContain('M2 8h6v6H2z');
});

test('M3-R8-02: 推理强度五档、诊断请求标识与接口异常不误退出', async ({ page, playwright }) => {
  await login(page);
  await page.goto('/admin');
  await page.getByTestId('admin-tab-ai').click();
  const effort = page.getByTestId('admin-ai-config').getByRole('combobox', { name: '推理强度' }).first();
  if (await effort.isEnabled()) {
    await effort.click();
    await expect(page.getByRole('option')).toHaveCount(5);
    await expect(page.getByRole('option', { name: '默认' })).toBeVisible();
    await expect(page.getByRole('option', { name: '关闭' })).toBeVisible();
    await expect(page.getByRole('option', { name: '低' })).toBeVisible();
    await expect(page.getByRole('option', { name: '中' })).toBeVisible();
    await expect(page.getByRole('option', { name: '高' })).toBeVisible();
    await page.keyboard.press('Escape');
  } else {
    await page.goto('/workbench/' + projectId + '/draft');
    await page.getByTestId('wb-add-icon-btn').click();
    const creatorEffort = page.getByRole('combobox', { name: '推理强度' });
    await expect(creatorEffort).toBeEnabled();
    await creatorEffort.click();
    await expect(page.getByRole('option')).toHaveCount(5);
    await page.keyboard.press('Escape');
  }

  const health = await page.request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(health.headers()['x-request-id']).toMatch(/^[a-f0-9-]{36}$/i);

  const anon = await playwright.request.newContext({ baseURL: 'http://127.0.0.1:3100' });
  const denied = await anon.get('/api/auth/me');
  expect(denied.status()).toBe(401);
  expect(denied.headers()['x-request-id']).toMatch(/^[a-f0-9-]{36}$/i);
  await anon.dispose();

  const me = await page.request.get('/api/auth/me');
  expect(me.status()).toBe(200);
});

test('M3-R8-03: 登录状态暂时无法确认时显示可收起的重连弹窗，恢复后留在原页面', async ({ page }) => {
  await login(page);
  let failing = true;
  await page.route('**/api/auth/me', async (route) => {
    if (failing) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: '暂时不可用' } }) });
      return;
    }
    await route.continue();
  });

  await page.goto('/projects');
  const dialog = page.getByRole('dialog', { name: '暂时无法确认登录状态' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(dialog.getByRole('button', { name: '重新连接' })).toBeVisible();

  await dialog.getByRole('button', { name: '收起' }).click();
  await expect(dialog).toBeHidden();
  const reopen = page.getByRole('button', { name: '查看连接提示' });
  await expect(reopen).toBeVisible();
  await expect(reopen).toBeFocused();
  await expect(page).not.toHaveURL(/\/login/);

  await reopen.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(reopen).toBeVisible();

  failing = false;
  await reopen.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '重新连接' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole('button', { name: /管理员/ })).toBeVisible();
});

test('M3-R8-04: 已登录页面切换时会话暂时不可用，保留当前页面不跳转登录', async ({ page }) => {
  await login(page);
  await page.goto('/projects');
  await expect(page.getByRole('link', { name: '平台管理' })).toBeVisible();

  let failing = true;
  await page.route('**/api/auth/me', async (route) => {
    if (failing) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: '暂时不可用' } }) });
      return;
    }
    await route.continue();
  });

  await page.getByRole('link', { name: '平台管理' }).click();
  const dialog = page.getByRole('dialog', { name: '暂时无法确认登录状态' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole('link', { name: '平台管理' })).toBeVisible();
  await expect(dialog).toContainText('当前页面已保留');

  await dialog.getByRole('button', { name: '收起' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '查看连接提示' })).toBeVisible();
  await expect(page).toHaveURL(/\/projects$/);

  failing = false;
  await page.getByRole('button', { name: '查看连接提示' }).click();
  await dialog.getByRole('button', { name: '重新连接' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/projects$/);
  await page.getByRole('link', { name: '平台管理' }).click();
  await expect(page).toHaveURL(/\/admin/);
});
