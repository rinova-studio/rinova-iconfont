import { expect, test, type Page } from '@playwright/test';
import { draw, enableAiMock, ICONS, line, startAiMock, type AiMock } from './ai-mock.js';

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

// 模型对每句话的判断。这里只核对平台怎样执行判断结果，真实模型能否判断正确另行验收。
const decisions: Record<string, object> = {
  '帮我生成太阳图标': { action: 'ask_count', quantity: 'unspecified' },
  '生成24像素的太阳图标': { action: 'ask_count', quantity: 'dimensions' },
  '做三枚': draw(3, 'continue'),
  '生成两枚太阳图标': draw(2),
  '生成3枚太阳图标': draw(3),
  '生成4枚太阳图标': draw(4),
  '生成四枚太阳图标': draw(4),
  '生成5枚太阳图标': draw(5),
  '帮我生成三种配色的四枚太阳图标': draw(4),
  '这四种风格有什么区别': { action: 'clarify', reply: '风格不同。选哪种配色？', options: ['蓝绿', '红橙'] },
  '把图标改成红色': { action: 'edit', svg: ICONS[0]!.svg.replace('currentColor', '#ff0000'), summary: '已改红' },
};
// 正文够长才会边收边显示，太短的要等整段校验完。
const HALF = '蓝绿清爽，红橙热烈。工具类图标先定一个主色，再用同一色系的深浅区分层次，需要强调的部位才换成对比色。放到小尺寸时还要看颜色';

let mock: AiMock;

test.beforeEach(async ({ page }, info) => {
  mock = await startAiMock(({ stage, text }, res) => {
    if (stage === 'action') return decisions[text];
    if (stage === 'reply') {
      if (text !== '如何配色？') return '配色已了解';
      res.write(line(HALF));
      return null;
    }
    if (stage === 'icons' && info.title.includes('断流')) {
      const round = mock.drawn().length;
      if (round > 1) return { candidates: round === 2 ? [ICONS[0], ICONS[2]] : [ICONS[3]] };
      res.end(line(JSON.stringify({ candidates: ICONS.slice(0, 2) }).slice(0, -2) + ',{"name":"残'));
      return null;
    }
  });
  await login(page);
  const name = 'qa' + Date.now();
  await enableAiMock(page, mock, name);
  const project = await page.request.post('/api/projects', { data: { name, slug: name, description: name } });
  if (info.title.includes('手机')) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workbench/' + (await project.json()).project.id + '/draft');
  await page.getByTestId('wb-ai-create-btn').click();
  await expect(page.getByLabel('生成数量')).toHaveCount(0);
});

test.afterEach(() => mock.close());

async function send(page: Page, text: string) {
  const input = page.locator('textarea:visible').first();
  await input.fill(text);
  await input.press('Enter');
}
const options = (page: Page) => page.getByRole('group', { name: '回答当前问题' }).getByRole('button');
const choices = (page: Page) => page.getByRole('group', { name: '选择图标方案' }).getByRole('button');

// 末列是上游依次收到的全部调用。等待回答时只判断过一次，点选直接出图，文字答数和明确枚数都要先复核。
for (const [label, n, calls] of [
  ['点选', 2, 'action icons'],
  ['手机文字', 3, 'action action verify icons'],
  ['明确三枚', 3, 'action verify icons'],
  ['明确四枚', 4, 'action verify icons'],
  ['超限', 5, 'action'],
] as const) {
  test(label, async ({ page }) => {
    await send(page, label.includes('明确') || n === 5 ? '生成' + n + '枚太阳图标' : '帮我生成太阳图标');
    if (!label.includes('明确')) {
      await expect(options(page)).toHaveText(['1 枚', '2 枚', '3 枚', '4 枚']);
      expect(mock.stages()).toBe('action');
      if (n === 5) return await expect(page.getByText(/每轮最多生成/)).toBeVisible();
      if (n === 2) await options(page).nth(1).press('Enter');
      else await send(page, '做三枚');
    }
    await expect(choices(page)).toHaveCount(n);
    expect(mock.stages()).toBe(calls);
    expect(mock.drawn()).toEqual([n]);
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
    expect(mock.stages()).toBe('action action reply');
  });
}

for (const device of ['桌面', '手机']) test(device + '断流保留去重补缺', async ({ page }) => {
  async function checkSelection(n: number) {
    await expect(choices(page).locator('b')).toHaveText(ICONS.slice(0, n).map(icon => icon.name + ' · V1'));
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
  expect(mock.drawn()).toEqual([4, 2, 1]);
});

test('停止再发', async ({ page }) => {
  await send(page, '如何配色？');
  await expect(page.getByText('工具类图标先定一个主色')).toBeVisible();
  await page.getByRole('button', { name: /停止/ }).first().click();
  await expect.poll(() => mock.aborted).toBe(1);
  await expect(page.getByText('（未完成）')).toBeVisible();
  await send(page, '蓝色如何？');
  await expect(page.getByText('配色已了解')).toBeVisible();
  // 停在半句的回答也要带给模型，并注明没有说完。
  expect(mock.stages()).toBe('action reply action reply');
  expect(mock.calls[2]!.raw).toContain('工具类图标先定一个主色');
  expect(mock.calls[2]!.raw).toContain('没有说完');
});

test('尺寸不作为数量', async ({ page }) => {
  const prompt = '生成24像素的太阳图标';
  await send(page, prompt);
  await expect(options(page)).toHaveText(['1 枚', '2 枚', '3 枚', '4 枚']);
  await expect(page.getByText(/每轮最多生成/)).toHaveCount(0);
  expect(mock.stages()).toBe('action');
  await options(page).nth(1).click();
  await expect(choices(page)).toHaveCount(2);
  expect(mock.stages()).toBe('action icons');
  expect(mock.calls[1]).toMatchObject({ count: 2, text: prompt });
});

test('配色数量不覆盖明确枚数', async ({ page }) => {
  const prompt = '帮我生成三种配色的四枚太阳图标';
  await send(page, prompt);
  await expect(choices(page)).toHaveCount(4);
  await expect(options(page)).toHaveCount(0);
  expect(mock.stages()).toBe('action verify icons');
  expect(mock.calls[2]).toMatchObject({ count: 4, text: prompt });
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

// 模拟上游的地址不在模型目录里，只有和原厂同名的模型能查到总量，用来核对已知与未知之间的切换。
for (const device of ['桌面', '手机']) test(device + '切换模型时用量一起更新', async ({ page }) => {
  const known = 'm4' + Date.now();
  await enableAiMock(page, mock, known, 'MiniMax-M4');
  await page.reload();
  await page.getByTestId('wb-ai-create-btn').click();
  const trigger = page.getByTestId('ai-context-trigger');
  const panel = page.getByTestId('ai-context-panel');
  async function expectUsage(used: string, total: string, left: string | RegExp) {
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const kpis = panel.locator('.kpis div');
    await expect(kpis.nth(0)).toContainText('预计已用');
    await expect(kpis.nth(0)).toContainText(used);
    await expect(kpis.nth(1)).toContainText('总容量');
    await expect(kpis.nth(1)).toContainText(total);
    await expect(kpis.nth(2)).toContainText('预计剩余');
    await expect(kpis.nth(2)).toContainText(left);
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
  }
  async function pick(name: string | RegExp) {
    await page.getByRole('combobox', { name: '选择模型' }).click();
    await page.getByRole('option', { name }).last().click();
  }
  await expectUsage('不足 1%', '1M', /98\d\.\dK/);
  await pick(/^qa/);
  await expectUsage('占比未知', '未知', '未知');
  await pick(known);
  await expectUsage('不足 1%', '1M', /98\d\.\dK/);
});
