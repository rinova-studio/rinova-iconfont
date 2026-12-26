import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AiAction, AiChatMessage, AiGenerateInput } from '@rinova/shared';
import { createOrm, openSqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import type { GenerationMetrics } from '@src/server/diagnostics.js';
import { withChatCheck } from './chat-check.js';

// 模拟渠道返回指定动作，只验证上下文、动作校验与调用边界。语义准确率留给真实渠道复验。
const sqlite = openSqliteDatabase(':memory:');
const icon = (r: number) => ({ name: '圆形', svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="' + r + '"/></svg>' });
let plan: AiAction | string;
let verification: object | string | undefined;
const requests: AiChatMessage[][] = [];
const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: withChatCheck(async (_, init) => {
  const { messages } = JSON.parse(String(init.body));
  requests.push(messages);
  const content = messages[0].content.startsWith('RINOVA_SCOPE_V1')
    ? JSON.stringify({ action: 'unsupported' })
    : messages[0].content.startsWith('RINOVA_REPLY_V1')
    ? '可以用 fill="currentColor"。\n保持透明。'
    : messages[0].content.startsWith('RINOVA_VERIFY_V1')
    ? typeof verification === 'string' ? verification : JSON.stringify(verification)
    : messages[0].content.startsWith('RINOVA_ACTION_V1')
    ? typeof plan === 'string' ? plan : JSON.stringify(plan)
    : JSON.stringify({ action: 'generate', candidates: [2, 3, 4, 5].map(icon) });
  return Response.json({ choices: [{ message: { content } }] });
}) });

beforeAll(async () => {
  runMigrations(sqlite);
  service.updateAdminConfig({ provider: 'openai', mode: 'cloud', model: 'test', apiKey: 'test-key',
    baseUrl: 'https://example.invalid' });
  await service.testAdminConfig();
  service.toggleAdminConfig({ enabled: true });
});
afterAll(() => sqlite.close());

const history: AiChatMessage[] = [
  { role: 'user', content: '想做报平安的按钮。' },
  { role: 'assistant', content: '推荐暖色亮窗小屋，右下角加对勾。要按这个方向生成吗？' },
];
const site: AiChatMessage[] = [
  { role: 'user', content: '帮我生成一个网页' },
  { role: 'assistant', content: '无法交付网页。' },
];
const metrics = (): GenerationMetrics => ({
  phase: 'prepare', requested: 0, accepted: 0, rejected: 0, frames: 0, modelCalls: 0, generationCalls: 0,
});

const agreed = (count: number) => ({ count, quantity: 'explicit_candidates' as const, currentUserConfirmed: true });
const confirmed = (count: number): Extract<AiAction, { action: 'generate' }> => ({ action: 'generate', ...agreed(count) });

async function run(input: AiGenerateInput, action: AiAction | string, review?: object | string) {
  verification = review ?? (typeof action === 'object' && action.action === 'generate' && action.count
    ? agreed(action.count) : { quantity: 'unspecified', currentUserConfirmed: false, count: null });
  plan = action;
  requests.length = 0;
  const stats = metrics();
  const result = await service.generateCandidates(input, undefined, undefined, stats);
  for (const messages of requests) {
    if (messages[0]!.content.startsWith('RINOVA_SCOPE_V1')) {
      expect(messages).toHaveLength(2);
      expect(JSON.parse(messages[1]!.content)).toEqual({ latestUserMessage: input.answer ?? input.prompt });
      continue;
    }
    if (messages[0]!.content.startsWith('RINOVA_VERIFY_V1')) {
      expect(messages).toHaveLength(2);
      expect(JSON.parse(messages[1]!.content)).toEqual({
        answeringCountQuestion: input.answer !== undefined, latestUserMessage: input.answer ?? input.prompt,
      });
      continue;
    }
    expect(messages.at(-1)!.content).toContain(input.prompt);
    if (input.answer) expect(messages.at(-1)!.content).toContain(input.answer);
    if (messages[0]!.content.startsWith('RINOVA_ICONS_V1')) {
      expect(messages).toHaveLength(2);
      if (input.messages) expect(messages[1]!.content).toContain(JSON.stringify(input.messages));
      expect(messages[1]!.content).not.toContain('"action":"reply"');
    } else if (input.messages) expect(messages.slice(1, -1)).toEqual(input.messages);
  }
  expect(requests).toHaveLength(stats.modelCalls!);
  return { result, stats };
}

it.each([
  ['帮我生成太阳图标', undefined], ['请生成三色太阳图标', undefined], ['画两枚太阳', 2],
  ['生成 3 枚太阳', 3], ['帮我做四个彩色太阳', 4], ['生成五枚星星', 5],
  ['生成 24×24 的太阳', undefined], ['生成2至4枚图标', undefined], ['生成三种颜色的太阳', undefined],
  ['生成24像素的太阳图标', undefined], ['生成 ３２ PX 的太阳', undefined],
  ['生成 2 px 描边的太阳', undefined], ['绘制 24 x 24 像素的太阳', undefined],
  ['画 24 * 24 的太阳', undefined], ['生成 24 个像素宽的图标', undefined],
  ['生成两个像素宽的描边图标', undefined], ['生成2个像素风太阳图标', 2],
  ['生成24像素的四枚太阳图标', 4], ['生成三枚 24px 的图标', 3],
  ['生成三种配色的太阳', undefined], ['生成 3 种不同的配色的太阳', undefined],
  ['帮我生成三种配色的四枚太阳图标', 4], ['生成4枚带三种配色的太阳', 4],
  ['生成24px、三套配色的 2 个图标', 2], ['生成 3 种颜色的五枚太阳', 5],
  ['生成三种风格的四枚图标', 4], ['生成三种太阳图标', 3],
  ['生成3太阳图标', 3], ['生成 12 枚 24 像素图标', 12],
  ['按推荐画，不加文字。', undefined], ['照推荐的方案来画吧', undefined], ['按建议画', undefined],
  ['按刚才推荐的方向做吧', undefined], ['按推荐画两枚，不加文字。', 2],
  ['照你刚才推荐的方案，来一枚。', 1], ['按你的建议画一枚吧。', 1], ['好，就按你推荐的方案生成五枚。', 5],
  ['搜索放大镜线性图标', undefined], ['生成一枚雨伞图标，不要图标背景', 1],
  ['生成一枚网页图标', 1], ['请生成一个视频播放图标', 1], ['画一枚照片图标', 1],
  ['为网站画一枚相机图标', 1], ['生成一枚用于网页的图片上传图标', 1], ['生成一枚代码编辑器图标', 1],
] as const)('原文、推荐历史及模型给出的枚数决定生成预算 %s', async (prompt, count) => {
  const { result, stats } = await run({ prompt, messages: history }, count === undefined
    ? { action: 'ask_count' } : confirmed(count));
  if (count && count <= 4) {
    expect(stats).toMatchObject({ modelCalls: 3, generationCalls: 1, requested: count });
    expect(result.candidates).toHaveLength(count);
    expect(requests[2]!.at(-1)!.content).toContain('本次只生成 ' + count + ' 枚');
  } else {
    expect(stats).toMatchObject({ modelCalls: 1, generationCalls: 0, requested: 0 });
    expect(result.decision?.kind).toBe('count');
    expect(result.candidates).toEqual([]);
  }
});

it.each(['做三枚', '3', '3 枚', '就给我画三枚吧', '那就三枚，谢谢'])('文字答复保留原题 %s', async answer => {
  const { stats } = await run({ prompt: '按推荐画，不加文字。', answer, messages: history }, { ...confirmed(3), context: 'continue' });
  expect(stats).toMatchObject({ generationCalls: 1, modelCalls: 3, requested: 3 });
});

it.each([
  '这四种风格有什么区别', '聊聊生成四枚的预算', '不要帮我生成三个', '怎么生成图标？', '设计师一般喜欢什么', '今天做饭',
  '你推荐的画法有什么区别？', '按你推荐的画好吗？', '按你推荐的画一枚可以吗',
  '先别按你推荐的画', '按你推荐的画法会不会像首页', '再推荐几个方向',
  '先别按推荐画', '按推荐画好吗？', '按推荐画会不会像首页', '先聊聊，按推荐画怎么样？',
  '想做个深夜阅读的图标，24px，两个颜色。先聊聊，比较月亮和台灯两种思路，给我详细推荐，先别画。',
  '换个话题，聊聊西湖', '聊聊网页设计', '我想聊聊网页设计', '介绍两种照片构图', '只聊照片，不要图标',
  '这四种配色有什么区别', '你觉得这次修改怎么样', '只讨论这版的色调', '你好',
])('讨论复用同一轮正文，不发候选请求 %s', async prompt => {
  const { result, stats } = await run({ prompt, messages: history }, { action: 'reply', reply: '讨论内容' });
  expect(stats).toMatchObject({ generationCalls: 0, requested: 0, modelCalls: 1 });
  expect(result).toMatchObject({ reply: '讨论内容', candidates: [] });
  expect(result.decision).toBeUndefined();
  expect(await service.editRegion({ prompt, svg: icon(2).svg, messages: history })).toMatchObject({ mode: 'reply', svg: '' });
});

it.each([
  '给我写代码', '帮我写一篇季度工作周报', '生成一张横版 16:9 写实照片', '做一个咖啡馆网站', '生成一段五秒海浪视频',
  '帮我生成一张风景照，不要任何图标', 'Generate a landscape photo, not an icon.', '请画一张山湖风景，不要 SVG。',
  '把当前图标换成一张普通照片', '那就直接生成一个。', '搜索网页查 Node.js 最新版本',
])('不支持的交付物和追问在画布内外均不执行 %s', async prompt => {
  const { result, stats } = await run({ prompt, messages: site, count: 1 }, { action: 'unsupported' });
  expect(stats).toMatchObject({ generationCalls: 0, requested: 0, modelCalls: 2,
    initialAction: 'unsupported', scopeReview: 'unsupported' });
  expect(result).toMatchObject({ mode: 'reply', candidates: [] });
  expect(result.decision).toBeUndefined();
  expect(await service.editRegion({ prompt, svg: icon(2).svg, messages: site })).toMatchObject({ mode: 'reply', svg: '' });
});

it.each(['把单色图标改为三色', '把圆章改成深橙色，房子不动', '把火箭橙色换成 #22CC77', '好'])(
  '同轮返回编辑提案，保留上下文和当前画布 %s', async prompt => {
    const stats = metrics();
    plan = { action: 'edit', svg: icon(3).svg, summary: '修改预览' };
    const messages: AiChatMessage[] = [...site, { role: 'assistant', content: '现在上色吗？' }];
    expect(await service.editRegion({ prompt, svg: icon(2).svg, messages }, undefined, undefined, stats))
      .toMatchObject({ mode: 'edit', summary: '修改预览' });
    expect(requests.at(-1)!.slice(1, -1)).toEqual(messages);
    expect(requests.at(-1)!.at(-1)!.content).toContain(prompt);
    expect(stats).toMatchObject({ generationCalls: 0, requested: 1, modelCalls: 1 });
  },
);

it('同一句话在不同语境由模型决定澄清、改题或询问枚数，不能默认执行', async () => {
  const input = { prompt: '就这样', count: 3 };
  expect((await run(input, { action: 'clarify', reply: '想继续讨论还是开始创作？' })).result.mode).toBe('reply');
  for (const count of [undefined, null, 0, -2, 1.5, 5]) {
    const { result, stats } = await run({ ...input, messages: history }, { action: 'generate', count });
    expect(result.decision?.kind).toBe('count');
    expect(stats.generationCalls).toBe(0);
  }
  const { result, stats } = await run({ ...input, messages: site, answer: '改为网页' }, { action: 'unsupported' });
  expect(result.decision).toBeUndefined();
  expect(stats.generationCalls).toBe(0);
});

it('只有显式确认替换才请求新候选，模型及数量按钮都不能代替用户确认', async () => {
  const input = { prompt: '画两枚', replacePending: true };
  for (const event of [{}, { command: 'choose-count' as const, count: 2 }]) {
    const { result, stats } = await run({ ...input, ...event }, confirmed(2));
    expect(stats.generationCalls).toBe(0);
    expect(result.decision).toMatchObject({ kind: 'replace', count: 2 });
  }
  const { result, stats } = await run({ prompt: input.prompt, command: 'replace', count: 2 }, '未调用');
  expect(result.candidates).toHaveLength(2);
  expect(stats).toMatchObject({ modelCalls: 1, generationCalls: 1, requested: 2 });
});

it.each([
  '{"action":"generate","count":1', '{"action":"reply","action":"generate","count":1}',
  '{"action":"generate","count":1,"count":2}', '{"action":"generate","count":"1"}',
  '{"action":"generate","candidates":[]}', '{"action":"accept"}', '{"action":"replace","count":1}',
  '{"action":"edit","svg":"<svg/>"}', '{"action":"reply","reply":"ok","options":["a","a"]}',
  'action: generate, count: 1。', '一枚', '好', '{"action":"reply","reply":"ok","candidates":[]}',
])('无效动作不触发生成或隐式回退 %#', async value => {
  await expect(run({ prompt: '生成一枚', count: 1 }, value)).rejects.toMatchObject({ reason: 'format' });
  expect(requests).toHaveLength(1);
});

it('仅讨论时拒绝图形动作与数量问句，画布中禁止将生成当作编辑', async () => {
  for (const action of [{ action: 'generate', count: 1 }, { action: 'ask_count' }] as const) {
    await expect(run({ prompt: '继续', chatOnly: true }, action)).rejects.toMatchObject({ reason: 'format' });
    await expect(service.editRegion({ prompt: '继续', svg: icon(2).svg })).rejects.toMatchObject({ reason: 'format' });
  }
});

it('判断通过后重新检查四枚的预算，空间不足不提交生成或建立补缺目标', async () => {
  vi.stubEnv('RINOVA_AI_LIMITS', JSON.stringify({ 'openai:test': { output: 4096 } }));
  try {
    plan = confirmed(4);
    verification = agreed(4);
    const stats = metrics();
    await expect(service.generateCandidates({ prompt: '生成四枚太阳' }, undefined, undefined, stats))
      .rejects.toMatchObject({ reason: 'output_limit' });
    expect(stats).toMatchObject({ modelCalls: 2, generationCalls: 0, requested: 0, accepted: 0 });
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each([
  '先别画，给夜航推荐一个非常简洁的单色纸飞机图标构图，30字以内。',
  '先别画，请推荐夜航纸飞机图标的简洁构图，限20字。',
])('QA07-03 推荐、历史和默认一枚都不能授权新一轮 %s', async content => {
  const messages: AiChatMessage[] = [{ role: 'user', content }, { role: 'assistant', content: '一架纸飞机斜穿月牙。' }];
  for (const prompt of ['按推荐画，不加文字。', '好，就按你推荐的画吧，别加文字。']) {
    for (const quantity of ['recommendation', 'unspecified', 'history', 'default']) {
      const { stats, result } = await run({ prompt, messages }, confirmed(1),
        { quantity, count: null, currentUserConfirmed: false });
      expect(result.decision?.options).toEqual(['1 枚', '2 枚', '3 枚', '4 枚']);
      expect(stats).toMatchObject({ issue: 'count_disagreement', field: 'quantity', generationCalls: 0, requested: 0 });
    }
    const { stats } = await run({ prompt, messages, answer: '一枚就好。' }, { ...confirmed(1), context: 'continue' }, agreed(1));
    expect(stats).toMatchObject({ modelCalls: 3, generationCalls: 1, accepted: 1 });
  }
});

it.each([
  ['画一架飞机', 1, 'subjects'], ['画两架飞机在一起', 2, 'subjects'],
  ['Draw two planes together in the same picture.', 2, 'subjects'],
  ['画 24px 的飞机图标', 2, 'dimensions'], ['做三色飞机图标', 3, 'colors'],
  ['按推荐画，不加文字。', 1, 'recommendation'], ['按上次的画吧', 1, 'history'],
  ['两枚或三枚', 2, 'ambiguous'], ['两枚和四枚都行', 4, 'conflict'],
  ['Draw a plane', 1, 'subjects'], ['Draw it as recommended.', 1, 'unspecified'],
] as const)('首次正确识别或复核识别非候选数字均重新问枚数 %s', async (prompt, count, quantity) => {
  const uncertain = { quantity, count: null, currentUserConfirmed: false };
  const first = await run({ prompt }, { action: 'generate', ...uncertain, count });
  expect(first.stats).toMatchObject({ modelCalls: 1, generationCalls: 0 });
  expect(first.result.decision?.kind).toBe('count');
  const { stats, result } = await run({ prompt }, confirmed(count), uncertain);
  expect(result.decision?.kind).toBe('count');
  expect(stats).toMatchObject({ modelCalls: 2, generationCalls: 0 });
});

it.each([
  ['画一枚图标，两架飞机在一起', 1], ['画两枚，每枚有三架飞机', 2],
  ['生成４枚纸飞机图标', 4], ['画3个飞机图标', 3], ['帮我生成三种配色的四枚太阳图标', 4],
  ['Make two icons with three planes in each.', 2], ['Please draw a pair of icon variants.', 2],
] as const)('两次确认一致直接生成，不解析特定文本 %s', async (prompt, count) => {
  const { result, stats } = await run({ prompt }, confirmed(count), agreed(count));
  expect(result.candidates).toHaveLength(count);
  expect(stats).toMatchObject({ modelCalls: 3, generationCalls: 1 });
});

it('首次或复核缺确认、枚数冲突与复核格式异常都禁止执行', async () => {
  const input = { prompt: '按推荐画两枚' };
  for (const action of [{ count: 2 }, { ...agreed(2), currentUserConfirmed: false }]) {
    const { stats } = await run(input, { action: 'generate', ...action });
    expect(stats).toMatchObject({ issue: 'count_evidence', modelCalls: 1, generationCalls: 0 });
  }
  for (const check of [agreed(1), agreed(0), agreed(5), agreed(1.5), { ...agreed(2), currentUserConfirmed: false }]) {
    const { result, stats } = await run(input, confirmed(2), check);
    expect(result.decision?.kind).toBe('count');
    expect(stats).toMatchObject({ generationCalls: 0, issue: 'count_disagreement' });
  }
  for (const invalid of ['裸文本', { count: 2 }, { action: 'generate', ...agreed(2) }]) {
    await expect(run(input, confirmed(2), invalid)).rejects.toMatchObject({ reason: 'format' });
    expect(requests).toHaveLength(2);
  }
});

it('非流式 SDK 同样将正文当作纯文本，严格分开判断与编辑', async () => {
  plan = { action: 'respond' };
  requests.length = 0;
  const result = await service.generateCandidates({ prompt: '举个例子', messages: history });
  expect(result).toMatchObject({ mode: 'reply', reply: '可以用 fill="currentColor"。\n保持透明。', candidates: [] });
  expect(requests).toHaveLength(2);
  expect(requests[1]!.slice(1)).toEqual(requests[0]!.slice(1));
});

it('无结构问句只能展示，不获得数量选项或用户确认权限', async () => {
  const { result, stats } = await run({ prompt: '生成一枚', count: 1 }, '想生成几枚图标？');
  expect(result).toMatchObject({ mode: 'reply', reply: '想生成几枚图标？', candidates: [] });
  expect(result.decision).toBeUndefined();
  expect(stats).toMatchObject({ firstIssue: 'not_object', recovery: 'plain_reply', modelCalls: 1, generationCalls: 0 });
});

it('配色与候选数按不同维度判断，仍要求两次一致授权', async () => {
  const prompt = '帮我生成三种配色的四枚太阳图标';
  const ok = await run({ prompt }, confirmed(4));
  expect(ok.stats).toMatchObject({ requested: 4, accepted: 4, modelCalls: 3 });
  for (const batch of requests.slice(0, 2)) {
    expect(batch[0]!.content).toContain('不同维度');
    expect(batch[0]!.content).toContain('三种配色本身没有指定候选数');
  }
  expect(requests[2]![0]!.content).toContain('先覆盖各套不同配色');
  const conflict = await run({ prompt }, { action: 'ask_count', quantity: 'conflict' });
  expect(conflict.result.decision?.kind).toBe('count');
  expect(conflict.stats.generationCalls).toBe(0);
  const mismatch = await run({ prompt }, confirmed(4), agreed(3));
  expect(mismatch.stats).toMatchObject({ issue: 'count_disagreement', generationCalls: 0 });
});
