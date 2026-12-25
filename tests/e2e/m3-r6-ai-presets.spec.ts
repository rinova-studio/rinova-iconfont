import { createServer, type Server } from 'node:http';
import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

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
  } else {
    await page.goto('/login');
    await page.getByLabel('账号').fill(ADMIN.username);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: /登录/ }).click();
  }
  await expect(page).toHaveURL(/\/home$/);
}

test.describe.configure({ mode: 'default' });

let mock: Server;
let mockBase = '';
const hits: Array<{ url: string; auth: string | undefined }> = [];

test.beforeAll(async () => {
  mock = createServer((req, res) => {
    hits.push({ url: req.url ?? '', auth: req.headers.authorization });
    if (req.url === '/api/tags') {
      const models = Array.from({ length: 9 }, (_, i) => ({ name: 'r6-model-' + String(i + 1).padStart(2, '0') }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models }));
      return;
    }
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'r6-cloud-a' }, { id: 'r6-cloud-b' }, { id: 'r6-cloud-a' }] }));
      return;
    }
    if (req.url === '/boom/v1/models') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad key sk-leak-check-123' }));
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

test('M3-R6-01: AI 供应商协议选项与地址保留、本地模型拉取、筛选与手动填写兜底', async ({ page }) => {
  await login(page);
  await page.goto('/admin');
  await page.getByTestId('admin-tab-ai').click();
  const panel = page.getByTestId('admin-ai-config');
  await expect(panel).toBeVisible();
  await expect(panel.locator('select, input[type="checkbox"], input[type="radio"], input[type="range"]')).toHaveCount(0);

  // 当前是单一协议下拉 + 手填 URL。切换协议不能意外改写自定义地址。
  await panel.getByRole('button', { name: '＋ 添加服务商' }).click();
  const dialog = page.getByRole('dialog', { name: '添加服务商' });
  const protocol=dialog.getByLabel('接口类型');
  await protocol.click();
  await expect(page.getByRole('option')).toHaveText(['OpenAI 兼容（云端）','OpenAI 官方协议','Anthropic (Claude)','自定义兼容接口','本地免密（OpenAI 兼容 / vLLM / LM Studio）','本地免密（Ollama）']);
  await page.getByRole('option',{name:'自定义兼容接口'}).click();
  const endpoint=dialog.getByLabel(/Base URL/);
  await endpoint.fill('https://example.invalid/custom');
  await protocol.click();
  await page.getByRole('option',{name:/Ollama/}).click();
  await expect(endpoint).toHaveValue('https://example.invalid/custom');
  await dialog.getByLabel('名称').fill('R6 本地模拟');
  await endpoint.fill(mockBase);
  await dialog.getByTestId('ai-dialog-submit-btn').click();
  await expect(dialog).toBeHidden();
  await expect(panel.getByText('R6 本地模拟',{exact:true}).first()).toBeVisible();

  await panel.getByRole('button', { name: '＋ 添加模型' }).click();
  const modelDialog = page.getByRole('dialog', { name: '添加模型' });
  await expect(modelDialog).toBeVisible();
  await modelDialog.getByTestId('ai-fetch-models-btn').click();
  await expect(modelDialog.getByRole('combobox', { name: '可选模型' })).toBeVisible();
  expect(hits.some((h) => h.url === '/api/tags')).toBe(true);
  await modelDialog.getByPlaceholder('筛选模型名称或 ID').fill('model-03');
  await modelDialog.getByRole('combobox', { name: '可选模型' }).click();
  await expect(page.getByRole('option', { name: /r6-model-03/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /r6-model-04/ })).toHaveCount(0);
  await page.getByRole('option', { name: /r6-model-03/ }).click();
  await expect(modelDialog.getByLabel('模型 ID')).toHaveValue('r6-model-03');
  await modelDialog.getByRole('button', { name: '取消' }).click();
  await expect(modelDialog).toBeHidden();
});

test('M3-R6-02: POST /api/admin/ai-config/models 鉴权、缺密钥、去重与上游错误脱敏', async ({ page, playwright, baseURL }) => {
  await login(page);

  const anon = await playwright.request.newContext({ baseURL });
  const anonRes = await anon.post('/api/admin/ai-config/models', {
    data: { mode: 'local', provider: 'ollama', baseUrl: mockBase },
  });
  expect(anonRes.status()).toBe(401);
  await anon.dispose();

  const created = await page.request.post('/api/admin/users', {
    data: { username: 'r6member', displayName: 'R6 成员', role: 'member' },
  });
  expect(created.status()).toBe(201);
  const createdBody = (await created.json()) as { temporaryPassword?: string; password?: string };
  const memberPassword = createdBody.temporaryPassword ?? createdBody.password ?? '';
  expect(memberPassword.length).toBeGreaterThan(0);
  const member = await playwright.request.newContext({ baseURL });
  const memberLogin = await member.post('/api/auth/login', {
    data: { username: 'r6member', password: memberPassword },
  });
  expect(memberLogin.status()).toBe(200);
  const memberRes = await member.post('/api/admin/ai-config/models', {
    data: { mode: 'local', provider: 'ollama', baseUrl: mockBase },
  });
  expect(memberRes.status()).toBe(403);
  await member.dispose();

  const missing = await page.request.post('/api/admin/ai-config/models', {
    data: { mode: 'cloud', provider: 'openai-compatible', baseUrl: mockBase + '/v1' },
  });
  expect(missing.status()).toBe(400);

  const listed = await page.request.post('/api/admin/ai-config/models', {
    data: { mode: 'cloud', provider: 'openai-compatible', baseUrl: mockBase + '/v1', apiKey: 'sk-form-key' },
  });
  expect(listed.status()).toBe(200);
  const listedBody = (await listed.json()) as { models: Array<{ id: string }>; fetchedAt: number };
  expect(listedBody.models.map((m) => m.id)).toEqual(['r6-cloud-a', 'r6-cloud-b']);
  expect(listedBody.fetchedAt).toBeGreaterThan(0);
  expect(hits.some((h) => h.url === '/v1/models' && h.auth === 'Bearer sk-form-key')).toBe(true);

  const failed = await page.request.post('/api/admin/ai-config/models', {
    data: { mode: 'cloud', provider: 'openai-compatible', baseUrl: mockBase + '/boom/v1', apiKey: 'sk-leak-check-123' },
  });
  expect(failed.status()).toBe(502);
  expect(await failed.text()).not.toContain('sk-leak-check-123');

  const invalid = await page.request.post('/api/admin/ai-config/models', {
    data: { mode: 'cloud', provider: 'openai', baseUrl: '' },
  });
  expect(invalid.status()).toBe(400);
});
