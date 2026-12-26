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
    await page.getByLabel('账号').fill(ADMIN.username);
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

let mock: Server;
const counts: number[] = [];
const upstreamBodies: string[] = [];
let scenario = '';
let aborted = false;

test.beforeEach(async ({ page }, info) => {
  counts.length = 0;
  scenario = info.title;
  aborted = false;
  mock = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    upstreamBodies.push(raw);
    if (!body.stream) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ message: { content: JSON.stringify({ candidates: ICONS.slice(0, 1) }) } }));
      return;
    }
    const n = Number(raw.match(/本次只生成 (\d) 枚/)?.[1] ?? 0);
    counts.push(n);
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const line = (content: string, done = false) => JSON.stringify({ message: { content }, done }) + '\n';
    if (scenario.includes('停止') && counts.length === 1) {
      res.on('close', () => { aborted = true; });
      res.write(line('{"action":"reply","reply":"正在讨论'));
      return;
    }
    if (scenario.includes('断流') && counts.length === 1) {
      res.end(line(JSON.stringify({ candidates: ICONS.slice(0, 2) }).slice(0, -2) + ',{"name":"残'));
      return;
    }
    const candidates = scenario.includes('断流') ?
      (counts.length === 2 ? [ICONS[0], ICONS[2]] : [ICONS[3]]) : ICONS.slice(0, n);
    if (scenario.includes('编辑') && !n) {
      const svg = ICONS[0]!.svg.replace('currentColor', '#ff0000');
      res.end(line(JSON.stringify({ action: 'edit', svg, summary: '已改红' })) + line('', true));
      return;
    }
    const result = n ? { candidates } : counts.length === 1 ?
      { action: 'reply', reply: '风格不同。选哪种配色？', options: ['蓝绿', '红橙'] } :
      { action: 'reply', reply: '配色已了解' };
    res.end(line(JSON.stringify(result)) + line('', true));
  });
  await new Promise<void>(resolve => mock.listen(0, '127.0.0.1', resolve));
  const addr = mock.address();
  if (!addr || typeof addr === 'string') throw Error('监听失败');
  await login(page);
  const name = 'qa' + addr.port + Date.now();
  async function change(data: Record<string, unknown>) {
    const res = await mutate(page, data);
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json() as Catalog).connections.find(c => c.name === name)!;
  }
  const conn = await change({ action: 'connection', name, mode: 'local', provider: 'ollama', baseUrl: 'http://127.0.0.1:' + addr.port });
  const key = (await change({ action: 'add', connectionId: conn.id, model: 'qa', displayName: name, initial: null })).models[0]!.key;
  await change({ action: 'test', key });
  await change({ action: 'enable', key, enabled: true, makeDefault: true });
  await change({ action: 'default', key });
  await change({ action: 'service', enabled: true });
  // 排除管理端模型检测，后续统计包含非流式的所有模型请求。
  upstreamBodies.length = 0;
  const project = await page.request.post('/api/projects', { data: { name, slug: name, description: name } });
  if (scenario.includes('手机')) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workbench/' + (await project.json()).project.id + '/draft');
  await page.getByTestId('wb-ai-create-btn').click();
  await expect(page.getByLabel('生成数量')).toHaveCount(0);
});

test.afterEach(() => { mock.closeAllConnections(); mock.close(); });

async function send(page: Page, text: string) {
  const input = page.locator('textarea:visible').first();
  await input.fill(text);
  await input.press('Enter');
}
const options = (page: Page) => page.getByRole('group', { name: '回答当前问题' }).getByRole('button');
const choices = (page: Page) => page.getByRole('group', { name: '选择图标方案' }).getByRole('button');

for (const [label, n] of [['点选', 2], ['手机文字', 3], ['明确三枚', 3], ['明确四枚', 4], ['超限', 5]] as const) {
  test(label, async ({ page }) => {
    await send(page, label.includes('明确') || n === 5 ? '生成' + n + '枚太阳图标' : '帮我生成太阳图标');
    if (!label.includes('明确')) {
      await expect(options(page)).toHaveText(['1 枚', '2 枚', '3 枚', '4 枚']);
      expect(counts).toEqual([]);
      if (n === 5) return await expect(page.getByText(/每轮最多生成/)).toBeVisible();
      if (n === 2) await options(page).nth(1).press('Enter');
      else await send(page, '做三枚');
    }
    await expect(choices(page)).toHaveCount(n);
    expect(counts).toEqual([n]);
  });
}

for (const label of ['桌面聊天', '手机聊天']) {
  test(label, async ({ page }) => {
    await send(page, '这四种风格有什么区别');
    await expect(options(page)).toHaveText(['蓝绿', '红橙']);
    if (label.includes('手机')) await options(page).first().click();
    else await send(page, '蓝绿');
    await expect(page.getByText('配色已了解')).toBeVisible();
    await expect(options(page)).toHaveCount(0);
    expect(counts).toEqual([0, 0]);
  });
}

for (const device of ['桌面', '手机']) test(device + '断流保留去重补缺', async ({ page }) => {
  async function checkSelection(n: number) {
    await expect(choices(page).locator('b')).toHaveText(ICONS.slice(0, n).map(icon => icon.name!));
    await expect(choices(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(choices(page).nth(1)).toContainText('当前画布');
  }
  await send(page, '生成四枚太阳图标');
  for (const n of [2, 3]) {
    await expect(page.getByText(new RegExp('已完成 ' + n + '/4')).filter({ visible: true }).first()).toBeVisible();
    await expect(choices(page)).toHaveCount(n);
    if (n === 2) await choices(page).nth(1).click();
    await checkSelection(n);
    if (device === '手机') await page.getByTestId('ai-tab-talk').click();
    await page.getByText('补齐缺项').click();
    if (device === '手机') await page.getByTestId('ai-tab-canvas').click();
  }
  await expect(choices(page)).toHaveCount(4);
  await checkSelection(4);
  expect(counts).toEqual([4, 2, 1]);
});

test('停止再发', async ({ page }) => {
  await send(page, '如何配色？');
  await expect.poll(() => counts.length).toBe(1);
  await page.getByRole('button', { name: /停止/ }).first().click();
  await expect.poll(() => aborted).toBe(true);
  await send(page, '蓝色如何？');
  await expect(page.getByText('配色已了解')).toBeVisible();
});

test('尺寸不作为数量', async ({ page }) => {
  const prompt = '生成24像素的太阳图标';
  await send(page, prompt);
  await expect(options(page)).toHaveText(['1 枚', '2 枚', '3 枚', '4 枚']);
  await expect(page.getByText(/每轮最多生成/)).toHaveCount(0);
  expect(counts).toEqual([]);
  expect(upstreamBodies).toHaveLength(0);
  await options(page).nth(1).click();
  await expect(choices(page)).toHaveCount(2);
  expect(counts).toEqual([2]);
  expect(upstreamBodies).toEqual([expect.stringContaining(prompt)]);
});

test('配色数量不覆盖明确枚数', async ({ page }) => {
  const prompt = '帮我生成三种配色的四枚太阳图标';
  await send(page, prompt);
  await expect.poll(() => counts.slice()).toEqual([4]);
  await expect(choices(page)).toHaveCount(4);
  await expect(options(page)).toHaveCount(0);
  expect(upstreamBodies).toEqual([expect.stringContaining(prompt)]);
});

test('编辑对比放弃再接受', async ({ page }) => {
  await send(page, '生成两枚太阳图标');
  await expect(choices(page)).toHaveCount(2);
  await choices(page).first().click();
  for (const action of ['放弃修改', '接受修改']) {
    await send(page, '把图标改成红色');
    await expect(page.getByTestId('ai-region-compare')).toBeVisible();
    await page.getByRole('button', { name: action, exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByTestId('ai-region-compare')).toHaveCount(0);
    await expect(page.getByTestId('ai-canvas').locator('path[fill="#ff0000" i]')).toHaveCount(action === '接受修改' ? 1 : 0);
  }
});
