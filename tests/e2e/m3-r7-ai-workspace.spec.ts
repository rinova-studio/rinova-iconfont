import { createServer, type Server } from 'node:http';
import { expect, test, type Page } from '@playwright/test';

const ADMIN = { username: 'admin', displayName: '管理员', password: 'secret123' };

const ICONS = [
  ['方框', 'M4 4h16v16H4z'],
  ['圆环', 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z'],
  ['三角', 'M12 3 21 20H3z'],
  ['菱形', 'M12 2 22 12 12 22 2 12z'],
].map(([name, d]) => ({
  name,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="' + d + '" fill="currentColor"/></svg>',
}));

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
    await page.getByLabel('登录名').fill(ADMIN.username);
    await page.getByLabel('密码').fill(ADMIN.password);
    await page.getByRole('button', { name: /登录/ }).click();
  }
  await expect(page).toHaveURL(/\/home$/);
}

type Catalog = {
  revision: number;
  enabled: boolean;
  defaultKey: string | null;
  connections: Array<{ id: string; name: string; models: Array<{ key: string; model: string; displayName: string; enabled: boolean; lastTestStatus: string }> }>;
};

test.describe.configure({ mode: 'serial' });

let mock: Server;
let mockBase = '';
let upstreamClosedEarly = 0;
let projectId = '';

test.beforeAll(async () => {
  mock = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/tags') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'r7-a' }, { name: 'r7-b' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}') as { stream?: boolean; messages?: Array<{ content?: string }> };
        const prompt = (body.messages ?? []).map((m) => m.content ?? '').join('\n');
        const payload = JSON.stringify({ concept: '用简洁几何概括主题。', candidates: ICONS });
        if (!body.stream) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ message: { content: JSON.stringify({ candidates: [ICONS[0]] }) } }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        const line = (content: string, done = false) =>
          JSON.stringify({ message: { content }, done }) + '\n';
        if (prompt.includes('停止测试')) {
          const first = JSON.stringify({ concept: '先给出第一枚。', candidates: [ICONS[0]] }).slice(0, -2);
          res.write(line(first));
          const timer = setTimeout(() => {
            res.write(line('', true));
            res.end();
          }, 20000);
          res.on('close', () => {
            if (!res.writableEnded) upstreamClosedEarly += 1;
            clearTimeout(timer);
          });
          return;
        }
        if (prompt.includes('危险测试')) {
          const bad = { name: '危险', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)<\/script><path d="M4 4h16v16H4z"/></svg>' };
          res.write(line(JSON.stringify({ concept: '混入不合格图形。', candidates: [ICONS[0], bad, ICONS[1]] })));
          res.end(line('', true));
          return;
        }
        res.write(line(payload));
        res.end(line('', true));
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

async function catalog(page: Page): Promise<Catalog> {
  const res = await page.request.get('/api/admin/ai-config/catalog');
  expect(res.status()).toBe(200);
  return (await res.json()) as Catalog;
}

async function mutate(page: Page, change: Record<string, unknown>) {
  const current = await catalog(page);
  return page.request.post('/api/admin/ai-config/catalog', {
    data: { revision: current.revision, change },
  });
}

test('M3-R7-01: 多模型目录权限、默认约束、修订冲突与成员摘要脱敏', async ({ page, playwright, baseURL }) => {
  await login(page);

  const anon = await playwright.request.newContext({ baseURL });
  expect((await anon.get('/api/admin/ai-config/catalog')).status()).toBe(401);
  await anon.dispose();

  const created = await page.request.post('/api/admin/users', {
    data: { username: 'r7member', displayName: 'R7 成员', role: 'member' },
  });
  expect(created.status()).toBe(201);
  const body = (await created.json()) as { temporaryPassword?: string; password?: string };
  const member = await playwright.request.newContext({ baseURL });
  expect((await member.post('/api/auth/login', { data: { username: 'r7member', password: body.temporaryPassword ?? body.password } })).status()).toBe(200);
  expect((await member.get('/api/admin/ai-config/catalog')).status()).toBe(403);
  expect((await member.post('/api/admin/ai-config/catalog', { data: { revision: 0, change: { action: 'service', enabled: false } } })).status()).toBe(403);

  const before = await catalog(page);
  expect(before.enabled).toBe(false);

  const badUrl = await mutate(page, {
    action: 'connection',
    name: '非法地址',
    mode: 'local',
    provider: 'ollama',
    baseUrl: 'http://user:pass@127.0.0.1:11434',
  });
  expect(badUrl.status()).toBe(400);

  const added = await mutate(page, {
    action: 'connection',
    name: 'R7 本地模拟',
    mode: 'local',
    provider: 'ollama',
    baseUrl: mockBase,
  });
  expect(added.status(), await added.text()).toBe(200);
  const conn = ((await added.json()) as Catalog).connections.find((c) => c.name === 'R7 本地模拟');
  expect(conn).toBeTruthy();

  const dupName = await mutate(page, {
    action: 'connection',
    name: 'r7 本地模拟',
    mode: 'local',
    provider: 'ollama',
    baseUrl: mockBase,
  });
  expect(dupName.status()).toBe(400);

  for (const [model, displayName] of [['r7-a', 'R7 模型甲'], ['r7-b', 'R7 模型乙']] as const) {
    const res = await mutate(page, { action: 'add', connectionId: conn!.id, model, displayName, initial: null });
    expect(res.status(), await res.text()).toBe(200);
  }
  const dupModel = await mutate(page, { action: 'add', connectionId: conn!.id, model: 'r7-a', displayName: 'R7 重复', initial: null });
  expect(dupModel.status()).toBe(400);

  const stale = await page.request.post('/api/admin/ai-config/catalog', {
    data: { revision: before.revision, change: { action: 'service', enabled: false } },
  });
  expect(stale.status()).toBe(409);

  let state = await catalog(page);
  const models = state.connections.find((c) => c.id === conn!.id)!.models;
  const earlyEnable = await mutate(page, { action: 'enable', key: models[0]!.key, enabled: true, makeDefault: true });
  expect(earlyEnable.status()).toBe(400);

  for (const m of models) {
    const tested = await mutate(page, { action: 'test', key: m.key });
    expect(tested.status(), await tested.text()).toBe(200);
  }
  state = await catalog(page);
  expect(state.connections.find((c) => c.id === conn!.id)!.models.every((m) => m.lastTestStatus === 'passed')).toBe(true);

  const noDefault = await mutate(page, { action: 'enable', key: models[0]!.key, enabled: true });
  expect(noDefault.status()).toBe(400);
  const enabled = await mutate(page, { action: 'enable', key: models[0]!.key, enabled: true, makeDefault: true });
  expect(enabled.status(), await enabled.text()).toBe(200);
  expect((await mutate(page, { action: 'enable', key: models[1]!.key, enabled: true })).status()).toBe(200);
  const disableDefault = await mutate(page, { action: 'enable', key: models[0]!.key, enabled: false });
  expect(disableDefault.status()).toBe(400);
  expect((await mutate(page, { action: 'default', key: models[1]!.key })).status()).toBe(200);
  expect((await mutate(page, { action: 'service', enabled: true })).status()).toBe(200);

  const status = await page.request.get('/api/ai/status');
  expect(status.status()).toBe(200);
  const statusText = await status.text();
  expect(statusText).not.toContain(mockBase);
  expect(statusText).not.toMatch(/apiKey|encrypted/i);
  const statusBody = JSON.parse(statusText) as { enabled: boolean; defaultKey: string | null; models: Array<{ displayName: string }> };
  expect(statusBody.enabled).toBe(true);
  expect(statusBody.models.map((m) => m.displayName).sort()).toEqual(['R7 模型乙', 'R7 模型甲']);

  const memberStatus = await member.get('/api/ai/status');
  expect(memberStatus.status()).toBe(200);
  expect(await memberStatus.text()).not.toContain(mockBase);
  await member.dispose();

  const project = await page.request.post('/api/projects', { data: { name: 'R7 AI 工作区', slug: 'r7-ai', description: '第 7 轮' } });
  expect(project.status()).toBe(201);
  projectId = ((await project.json()) as { project: { id: string } }).project.id;
});

test('M3-R7-02: 流式四案、危险候选不进 DOM、主动停止后可立即重试', async ({ page }) => {
  await login(page);
  await page.goto('/workbench/' + projectId + '/draft');
  await page.getByTestId('wb-add-icon-btn').click();
  const creator = page.getByTestId('inline-creator');
  await expect(creator).toBeVisible();
  await expect(creator.locator('select, input[type="checkbox"], input[type="radio"], input[type="range"]')).toHaveCount(0);

  await creator.getByRole('group', { name: '生成数量' }).getByRole('button', { name: '4', exact: true }).click();
  await creator.getByPlaceholder('描述用途、轮廓和希望保留的细节').fill('一组简洁几何图标');
  await creator.getByRole('button', { name: /生成图标/ }).click();
  const choices = creator.getByRole('group', { name: '选择图标方案' });
  await expect(choices.getByRole('button')).toHaveCount(4);
  await expect(creator).toContainText('用简洁几何概括主题');
  await expect(creator.locator('script')).toHaveCount(0);

  await choices.getByRole('button').nth(1).click();
  const addDraftBtn = creator.getByRole('button', { name: /加入.*草稿/ });
  await expect(addDraftBtn).toBeEnabled();
  await addDraftBtn.click();
  await expect(choices.getByRole('button').nth(1)).toContainText('已加入');

  await creator.getByRole('button', { name: '新创作', exact: true }).click();
  await creator.getByRole('group', { name: '生成数量' }).getByRole('button', { name: '4', exact: true }).click();
  await creator.getByPlaceholder('描述用途、轮廓和希望保留的细节').fill('危险测试 图标');
  await creator.getByRole('button', { name: /生成图标/ }).click();
  await page.getByRole('dialog', { name: '开始新创作？' }).getByRole('button', { name: '确认生成' }).click();
  await expect(creator).toContainText(/未通过校验|不合格/);
  await expect(creator.locator('script')).toHaveCount(0);
  expect(await creator.innerHTML()).not.toContain('alert(1)');

  await creator.getByRole('button', { name: '新创作', exact: true }).click();
  await creator.getByRole('group', { name: '生成数量' }).getByRole('button', { name: '4', exact: true }).click();
  await creator.getByPlaceholder('描述用途、轮廓和希望保留的细节').fill('停止测试 图标');
  await creator.getByRole('button', { name: /生成图标/ }).click();
  await page.getByRole('dialog', { name: '开始新创作？' }).getByRole('button', { name: '确认生成' }).click();
  const stop = creator.getByRole('button', { name: /停止/ }).first();
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(creator).toContainText(/已停止/);
  await expect.poll(() => upstreamClosedEarly).toBeGreaterThan(0);

  await creator.getByRole('button', { name: '新创作', exact: true }).click();
  await creator.getByRole('group', { name: '生成数量' }).getByRole('button', { name: '4', exact: true }).click();
  await creator.getByPlaceholder('描述用途、轮廓和希望保留的细节').fill('停止后立即重试');
  await creator.getByRole('button', { name: /生成图标/ }).click();
  await page.getByRole('dialog', { name: '开始新创作？' }).getByRole('button', { name: '确认生成' }).click();
  await expect(choices.getByRole('button')).toHaveCount(4);
});

test('M3-R7-03: 成员侧 Iconify 预览与跨库对比的鉴权与参数校验', async ({ page, playwright, baseURL }) => {
  await login(page);
  const anon = await playwright.request.newContext({ baseURL });
  expect((await anon.post('/api/sources/iconify/preview', { data: { mode: 'browse', prefix: 'lucide', query: '', page: 1 } })).status()).toBe(401);
  expect((await anon.post('/api/sources/iconify/compare', { data: { query: 'home' } })).status()).toBe(401);
  await anon.dispose();

  const badPrefix = await page.request.post('/api/sources/iconify/preview', { data: { mode: 'browse', prefix: '../etc', page: 1 } });
  expect(badPrefix.status()).toBe(400);
  const badPage = await page.request.post('/api/sources/iconify/preview', { data: { mode: 'browse', prefix: 'lucide', page: 0 } });
  expect(badPage.status()).toBe(400);
  const emptyCompare = await page.request.post('/api/sources/iconify/compare', { data: { query: '   ' } });
  expect(emptyCompare.status()).toBe(400);
});

test('M3-R7-03-live: 成员侧 Iconify 公网预览与跨库对比只读边界', async ({ page }) => {
  test.skip(
    process.env.RINOVA_LIVE_ICONIFY !== '1',
    '公网 Iconify 需显式设置 RINOVA_LIVE_ICONIFY=1 执行，避免常规全量回归反复触发上游 429 限流',
  );
  await login(page);
  const sourcesBefore = await page.request.get('/api/sources');
  const beforeText = await sourcesBefore.text();
  const preview = await page.request.post('/api/sources/iconify/preview', {
    data: { mode: 'browse', prefix: 'lucide', query: '', page: 1 },
  });
  const samples = await page.request.post('/api/sources/iconify/preview', {
    data: { mode: 'samples', prefix: 'lucide', samples: ['house'] },
  });
  const compare = await page.request.post('/api/sources/iconify/compare', { data: { query: '购物车' } });
  expect(preview.status(), await preview.text()).toBe(200);
  const data = (await preview.json()) as { icons: Array<{ name: string; svg: string | null }>; total: number };
  expect(data.total).toBeGreaterThan(0);
  expect(data.icons.length).toBeGreaterThan(0);
  expect(data.icons.length).toBeLessThanOrEqual(24);
  expect(data.icons.some((icon) => typeof icon.svg === 'string' && icon.svg.includes('<svg'))).toBe(true);

  expect(samples.status(), await samples.text()).toBe(200);
  const sampleData = (await samples.json()) as { icons: Array<{ name: string; svg: string | null }>; total: number };
  expect(sampleData.icons.length).toBeGreaterThan(0);
  expect(sampleData.icons.length).toBeLessThanOrEqual(4);
  expect(sampleData.icons.some((icon) => typeof icon.svg === 'string' && icon.svg.includes('<svg'))).toBe(true);

  expect(compare.status(), await compare.text()).toBe(200);
  const compareData = (await compare.json()) as { query: string; groups: Array<{ prefix: string; names: string[] }> };
  expect(compareData.groups.length).toBeGreaterThan(0);
  expect(compareData.groups.every((g) => g.names.length <= 4)).toBe(true);
  const sourcesAfter = await page.request.get('/api/sources');
  expect(await sourcesAfter.text()).toBe(beforeText);
});
