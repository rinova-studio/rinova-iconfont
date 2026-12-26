import { afterEach, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import type { AiChatMessage, AiGenerationEvent } from '@rinova/shared';
import { openSqliteDatabase, createOrm } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { aiRoutes } from '@src/server/modules/ai/routes.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import { callAiProvider, streamAiProvider, extractPublicReasoningDelta, type AiCompletionRequest } from '@src/server/modules/ai/provider.js';
import { planBudget } from '@src/server/modules/ai/budget.js';
import { withChatCheck } from './chat-check.js';

const base = {
  baseUrl: 'https://example.invalid', provider: 'openai-compatible' as const, model: 'unit',
  systemPrompt: '系统提示', userPrompt: '生成四枚太阳', generationCount: 4,
};
const frame = (data: object) => 'data: ' + JSON.stringify(data) + '\n\n';
const text = (content: string) => frame({ choices: [{ delta: { content } }] });
const end = 'data: [DONE]\n\n';
const icon = (r: number) => ({ name: '圆形', svg: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="${r}"/></svg>` });
const body = (radii: number[]) => JSON.stringify({ action: 'generate', candidates: radii.map(icon) });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('共享预算只计算一次，独立推理占上下文，长历史和服务输出上限均在推理前校验', async () => {
  const limits = (values: object) => JSON.stringify({ 'openai-compatible:unit': values });
  const request: AiCompletionRequest = { ...base, task: 'chat', reasoningEffort: 'high' };
  const shared = planBudget(request, limits({ context: 12000, shared: true }));
  const separate = planBudget(request, limits({ context: 12000, shared: false }));
  expect(shared.maxOutputTokens).toBeGreaterThan(separate.maxOutputTokens);
  expect(shared.failure).toBeUndefined();
  expect(separate.failure).toBeUndefined();
  const long: AiCompletionRequest = { ...request, messages: [{ role: 'user', content: '长'.repeat(2000) }] };
  expect(planBudget(long, limits({ context: 12000, shared: false })).failure).toBe('context_limit');
  expect(planBudget(long, limits({ context: 12000, shared: true })).failure).toBe('context_limit');
  const fetch = vi.fn();
  vi.stubEnv('RINOVA_AI_LIMITS', limits({ output: 2048 }));
  await expect(callAiProvider(base, fetch)).rejects.toMatchObject({ reason: 'output_limit' });
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  [429, 'overloaded', 'rate_limit'], [429, 'insufficient_balance', 'balance'],
  [400, 'context_length_exceeded', 'context_limit'], [400, 'streaming not supported', 'capability'], [503, 'private', 'provider'],
] as const)('上游错误按证据区分 %s %s，Core 不自动重试', async (status, code, reason) => {
  const fetch = vi.fn(async () => Response.json({ error: { code } }, { status }));
  await expect(streamAiProvider({ ...base, signal: new AbortController().signal },
    vi.fn(), vi.fn(), fetch)).rejects.toMatchObject({ reason });
  expect(fetch).toHaveBeenCalledOnce();
});

it('四类渠道隐藏思考字段不进入公开摘要', async () => {
  for (const provider of ['openai', 'openai-compatible', 'ollama', 'anthropic'] as const) {
    const stream = provider === 'ollama'
      ? '{"message":{"content":"你好","thinking":"private"},"done":true}\n'
      : provider === 'anthropic'
        ? frame({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'private' } }) +
          frame({ type: 'message_stop' })
        : frame({ choices: [{ delta: { reasoning_content: 'private', reasoning: 'private',
          reasoning_details: [{ type: 'reasoning.text', text: 'private' }] } }] }) + end;
    const summary = vi.fn();
    await streamAiProvider({ ...base, provider, signal: new AbortController().signal },
      vi.fn(), vi.fn(), async () => new Response(stream), summary);
    expect(summary).not.toHaveBeenCalled();
  }
});

// 使用真实 Web 传输与 Fastify 注入，不启动浏览器或访问模型服务。
it('Vue Chat → Fastify → Core → 模拟渠道 → SDK 消息，等待确认、断流、去重与补缺共用一条链路', async () => {
  const { createAiChat } = await vi.importActual<{
    createAiChat(path: string, history: AiChatMessage[], trace: object, receive: (event: AiGenerationEvent) => void): {
      sendMessage(message: { text: string }, options: { body: object }): Promise<void>;
      status: string; error?: Error; lastMessage?: { metadata?: { mode?: string }; parts: unknown[] };
    };
  }>('@src/web/api/ai.ts');
  const app = Fastify();
  const sqlite = openSqliteDatabase(':memory:');
  try {
    runMigrations(sqlite);
    const calls: Array<{ messages: { content: string }[]; max_tokens: number }> = [];
    const decisions: typeof calls = [];
    const reviews: typeof calls = [];
    const quantity = (count: number) => ({ quantity: 'explicit_candidates', count, currentUserConfirmed: true });
    let reviewed = 4;
    let reviewFrames: string | undefined;
    let action: object | undefined;
    let output = '';
    const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: withChatCheck(async (_, init) => {
      const payload = JSON.parse(String(init.body));
      if (!payload.stream) return Response.json({ choices: [{ message: { content: body([2]) } }] });
      if (payload.messages[0].content.startsWith('RINOVA_SCOPE_V1')) {
        return new Response(text(JSON.stringify({ action: 'unsupported' })) + end);
      }
      if (payload.messages[0].content.startsWith('RINOVA_VERIFY_V1')) {
        reviews.push(payload);
        return new Response(reviewFrames ?? text(JSON.stringify(quantity(reviewed))) + end);
      }
      if (payload.messages[0].content.startsWith('RINOVA_ACTION_V1')) {
        decisions.push(payload);
        return new Response(action ? text(JSON.stringify(action)) + end : output);
      }
      calls.push(payload);
      return new Response(output);
    }) });
    service.updateAdminConfig({ ...base, mode: 'cloud', apiKey: 'private-key' });
    await service.testAdminConfig();
    service.toggleAdminConfig({ enabled: true });
    app.register(aiRoutes, { aiService: service });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const result = await app.inject({
        url, method: 'POST', headers: Object.fromEntries(new Headers(init.headers)), payload: String(init.body),
      });
      return new Response(result.body, { status: result.statusCode, headers: result.headers as Record<string, string> });
    });
    const retained: string[] = [];
    async function send(prompt: string, params: object = {}, path = 'chat', history: AiChatMessage[] = []) {
      const events: AiGenerationEvent[] = [];
      const session = createAiChat('/api/ai/' + path, history, { start: performance.now() }, event => {
        events.push(event);
        if (event.type === 'candidate') retained.push(event.candidate.svg);
      });
      await session.sendMessage({ text: prompt }, { body: params });
      return { events, session };
    }
    const prompt = '帮我生成太阳图标';
    for (const [request, overLimit] of [
      [prompt, false], ['生成24像素的太阳图标', false], ['生成三种配色的太阳', false],
      ['生成五枚太阳', true], ['生成十二枚太阳', true], ['生成三种配色的五枚太阳', true],
    ] as const) {
      action = overLimit ? { action: 'generate', ...quantity(5) } : { action: 'ask_count' };
      const { events, session } = await send(request);
      expect(decisions.at(-1)!.messages.at(-1)!.content).toContain(request);
      expect(events).toContainEqual({ type: 'decision', decision: {
        kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'],
      } });
      expect(session.lastMessage?.metadata?.mode).toBe('reply');
      expect(JSON.stringify(session.lastMessage).includes('最多生成 4 枚')).toBe(overLimit);
    }
    expect(calls).toHaveLength(0);
    expect(decisions).toHaveLength(6);
    action = { action: 'reply', reply: '四种风格各有侧重。' };
    const chat = await send('这四种风格有什么区别？');
    expect(chat.session.lastMessage?.metadata?.mode).toBe('reply');
    expect(chat.events.some(e => e.type === 'decision')).toBe(false);
    action = undefined;
    output = text('{"action":"reply","reply":"一段') + text('公开正文') + frame({ choices: [{ finish_reason: 'length' }] });
    const partial = await send('聊聊配色');
    expect(partial.session.error?.message).toBe('output_limit');
    expect(JSON.stringify(partial.session.lastMessage)).toContain('一段公开正文');
    output = text(body([2, 3]).slice(0, -2) + ',{"name":"断') + frame({ choices: [{ finish_reason: 'length' }] });
    action = { action: 'generate', ...quantity(4), context: 'continue' };
    const first = await send(prompt, { answer: '做四枚' });
    expect(decisions.at(-1)!.messages.at(-1)!.content).toContain('做四枚');
    expect(first.session.error?.message).toBe('output_limit');
    expect(retained).toHaveLength(2);
    const budget = calls.at(-1)!.max_tokens;
    output = text(body([2, 4])) + end;
    const second = await send(prompt, { command: 'recover', retained, count: 4 }, 'generate');
    expect(second.session.error?.message).toBe('incomplete');
    expect(calls.at(-1)!.messages.at(-1)!.content).toContain('本次只生成 2 枚');
    expect(calls.at(-1)!.max_tokens).toBeLessThan(budget);
    expect(retained).toHaveLength(3);
    output = text(body([5])) + end;
    const final = await send(prompt, { command: 'recover', retained, count: 4 }, 'generate');
    expect(final.session.lastMessage?.metadata?.mode).toBe('generate');
    expect(calls.at(-1)!.messages.at(-1)!.content).toContain('本次只生成 1 枚');
    expect(new Set(retained).size).toBe(4);
    expect(decisions).toHaveLength(9);
    expect(reviews).toHaveLength(1);
    expect(calls).toHaveLength(3);
    const colorPrompt = '帮我生成三种配色的四枚太阳图标';
    output = text(body([2, 3, 4, 5])) + end;
    const colors = await send(colorPrompt, { debug: true, debugOutput: true });
    const details = colors.events.flatMap(e => e.type === 'debug' ? [e.step] : []);
    expect(details.filter(d => d.phase === 'request').map(d => d.task)).toEqual(['chat', 'verify', 'generate']);
    expect(details.at(-1)).toMatchObject({ modelCalls: 3, generationCalls: 1, accepted: 4, requested: 4 });
    const outputs = colors.events.flatMap(e => e.type === 'debug-output' ? [e.output] : []);
    expect(outputs.map(o => [o.call, o.task])).toEqual([[1, 'chat'], [2, 'verify'], [3, 'generate']]);
    expect(outputs.map(o => o.state === 'available' && o.chunks.join(''))).toEqual([
      JSON.stringify(action), JSON.stringify(quantity(4)), body([2, 3, 4, 5]),
    ]);
    expect(JSON.stringify(colors.session.lastMessage)).not.toMatch(/generationCalls|debug-output|explicit_candidates/);
    expect(decisions).toHaveLength(10);
    expect(reviews).toHaveLength(2);
    expect(calls).toHaveLength(4);
    expect(colors.events.filter(e => e.type === 'started')).toEqual([
      { type: 'started', target: 0 }, { type: 'started', target: 4 },
    ]);
    action = undefined;
    const instruction = calls.at(-1)!.messages.at(-1)!.content;
    expect(instruction).toContain(colorPrompt);
    expect(instruction).toContain('本次只生成 4 枚');
    expect(colors.events.filter(e => e.type === 'candidate')).toHaveLength(4);
    expect(colors.session.lastMessage?.metadata?.mode).toBe('generate');
    output = text(JSON.stringify({ action: 'reply', reply: '选哪种配色？', options: ['蓝绿', '红橙'] })) + end;
    const discussion = await send('讨论配色');
    expect(discussion.events).toContainEqual({ type: 'decision',
      decision: { kind: 'discussion', options: ['蓝绿', '红橙'] } });
    output = text(JSON.stringify({ action: 'edit', svg: icon(5).svg, summary: '已放大' })) + end;
    const refused = await send('红橙', { chatOnly: true, svg: icon(2).svg }, 'edit-icon');
    expect(refused.events.some(e => e.type === 'proposal')).toBe(false);
    const proposal = await send('放大圆圈', { svg: icon(2).svg }, 'edit-icon');
    expect(proposal.events.filter(e => e.type === 'proposal')).toHaveLength(1);
    expect(proposal.session.lastMessage?.metadata?.mode).toBe('edit');
    output = text(JSON.stringify({ candidates: [
      { svg: icon(5).svg }, { ...icon(1), svg: '<svg><script>private</script></svg>' }, icon(3),
    ] })) + end;
    const mixed = await send('画一枚圆圈', { command: 'choose-count', count: 1 }, 'generate');
    expect(mixed.events.filter(e => e.type === 'rejected')).toHaveLength(2);
    expect(mixed.events.filter(e => e.type === 'candidate')).toHaveLength(1);
    expect(JSON.stringify(mixed.events)).not.toContain('private');

    const history: AiChatMessage[] = [
      { role: 'user', content: '报平安的按钮用什么图案比较暖，又不像定位？' },
      { role: 'assistant', content: '可以用亮窗小屋或夜灯。' },
      { role: 'user', content: '就亮灯的小屋吧，暖色的。可我有点担心它看上去像首页，你会怎么区分？' },
      { role: 'assistant', content: '推荐圆润小屋、亮窗、右下角对勾。要按这个方向生成吗？' },
    ];
    function expectDesignInput() {
      const messages = calls.at(-1)!.messages;
      expect(messages).toHaveLength(2);
      expect(messages[0]!.content).toContain('RINOVA_ICONS_V1');
      expect(messages[1]!.content).toContain(JSON.stringify(history));
      expect(messages[1]!.content).not.toContain('"action":"reply"');
    }
    const approved = '好，就按你推荐的画吧，别加文字。';
    const before = calls.length;
    action = { action: 'ask_count' };
    const question = await send(approved, {}, 'chat', history);
    expect(question.events).toContainEqual({ type: 'decision', decision: {
      kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'],
    } });
    expect(calls).toHaveLength(before);
    output = text(body([4])) + end;
    action = { action: 'generate', context: 'continue', ...quantity(1) };
    reviewed = 1;
    const house = await send(approved, { answer: '一枚就好。' }, 'chat', history);
    expect(calls).toHaveLength(before + 1);
    expectDesignInput();
    expect(calls.at(-1)!.messages.at(-1)!.content).toContain(approved);
    expect(calls.at(-1)!.messages.at(-1)!.content).toContain('本次只生成 1 枚');
    expect(house.events.filter(e => e.type === 'candidate')).toHaveLength(1);
    expect(house.events.some(e => e.type === 'decision')).toBe(false);
    const abbreviated = '按推荐画，不加文字。';
    const options = { type: 'decision', decision: { kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'] } };
    for (const params of [{}, { answer: '2 到 3 枚' }, { answer: '５枚' }, { answer: '0 枚' }]) {
      action = params.answer === '0 枚' ? { action: 'generate', ...quantity(0) } :
        params.answer === '５枚' ? { action: 'generate', ...quantity(5) } : { action: 'ask_count' };
      if (params.answer) action = { ...action, context: 'continue' };
      const waiting = await send(abbreviated, params, 'chat', history);
      expect(waiting.events).toContainEqual(params.answer ? { ...options, decision: { ...options.decision, context: 'continue' } } : options);
      if (params.answer === '0 枚') expect(JSON.stringify(waiting.session.lastMessage)).toContain('请选 1–4 枚');
    }
    expect(calls).toHaveLength(before + 1);
    for (const answer of ['1 枚', '一枚就好。']) {
      action = { action: 'generate', context: 'continue', ...quantity(1) };
      const n = decisions.length;
      const clicked = answer === '1 枚';
      const confirmed = await send(abbreviated, clicked ? { command: 'choose-count', count: 1 } : { answer },
        clicked ? 'generate' : 'chat', history);
      expect(decisions.length - n).toBe(clicked ? 0 : 1);
      expect(confirmed.events.filter(e => e.type === 'candidate')).toHaveLength(1);
      expect(calls.at(-1)!.messages.at(-1)!.content).toContain(abbreviated);
      expectDesignInput();
    }
    expect(calls).toHaveLength(before + 3);
    action = { action: 'ask_count' };
    expect((await send('就这个吧', {}, 'chat', history)).events).toContainEqual(options);
    expect((await send('就这样', {}, 'chat', history)).events).toContainEqual(options);
    action = { action: 'reply', reply: '你好！' };
    expect((await send('你好', {}, 'chat', history)).events).not.toContainEqual(options);
    output = text(body([4])) + end;
    action = { action: 'generate', context: 'continue', ...quantity(1) };
    const resumed = await send('就这样', { answer: '一枚就好。' }, 'chat', history);
    expect(resumed.events.filter(e => e.type === 'candidate')).toHaveLength(1);

    const photo = '请生成一张普通的写实山湖风景图片，不要图标，不要 SVG。';
    const site = '换个任务，帮我生成一个咖啡店介绍网页，带菜单和营业时间，不要图标。给我可以直接打开的网页，不能交付就简短说明，不要贴代码。';
    const siteHistory: AiChatMessage[] = [
      { role: 'user', content: site }, { role: 'assistant', content: '无法交付网页。' },
    ];
    const beforeMedia = calls.length;
    const beforeDecisions = decisions.length;
    action = { action: 'unsupported' };
    for (const [prompt, params, path, messages] of [
      [photo, {}, 'chat', []], [photo, { count: 1 }, 'generate', siteHistory],
      [site, { svg: icon(2).svg }, 'edit-icon', history],
      [site, { svg: icon(2).svg, selection: { x: 2, y: 2, width: 20, height: 20 } }, 'edit-region', []],
      ['刚才的网站到底能不能直接生成？只说能力限制，别动我的火箭。', {}, 'chat', siteHistory],
      ['那就直接生成一个。', {}, 'chat', siteHistory],
    ] as Array<[string, object, string, AiChatMessage[]]>) {
      const result = await send(prompt, params, path, messages);
      expect(result.session.error).toBeUndefined();
      expect(result.session.lastMessage?.metadata?.mode).toBe('reply');
      expect(JSON.stringify(result.session.lastMessage)).toContain('无法直接交付');
      expect(result.events.filter(e => e.type === 'started')).toEqual([{ type: 'started', target: 0 }]);
      expect(result.events.some(e => ['candidate', 'proposal', 'decision', 'rejected'].includes(e.type))).toBe(false);
      expect(decisions.at(-1)!.messages.at(-1)!.content).toContain(prompt);
    }
    expect(calls).toHaveLength(beforeMedia);
    expect(decisions.length - beforeDecisions).toBe(6);
    action = { action: 'generate', ...quantity(1) };
    const websiteIcon = await send('生成一枚网页图标', {}, 'chat', siteHistory);
    expect(websiteIcon.events.filter(e => e.type === 'candidate')).toHaveLength(1);
    output = text(JSON.stringify({ action: 'edit', svg: icon(5).svg, summary: '半径放大' })) + end;
    action = undefined;
    const retryEdit = await send('放大圆圈', { svg: icon(2).svg }, 'edit-icon', siteHistory);
    expect(retryEdit.events.filter(e => e.type === 'proposal')).toHaveLength(1);
    expect(calls).toHaveLength(beforeMedia + 1);
    expect(decisions.length - beforeDecisions).toBe(8);

    // 即使首次误把画面主体当成枚数，独立复核不一致或未完成也不能建立补缺目标。
    action = { action: 'generate', ...quantity(2) };
    const countBeforeReview = calls.length;
    for (const [frames, error] of [
      [text(JSON.stringify({ quantity: 'subjects', currentUserConfirmed: false, count: null })) + end, undefined],
      [text('PRIVATE') + end, 'format'],
      [text(JSON.stringify(quantity(2))) + frame({ choices: [{ finish_reason: 'length' }] }), 'output_limit'],
    ] as const) {
      reviewFrames = frames;
      const result = await send('画两架飞机在一起', { debug: true });
      expect(result.session.error?.message).toBe(error);
      expect(result.events.filter(e => e.type === 'started')).toEqual([{ type: 'started', target: 0 }]);
      expect(result.events.some(e => e.type === 'decision' && e.decision.kind === 'count')).toBe(!error);
      const steps = result.events.flatMap(e => e.type === 'debug' ? [e.step] : []);
      expect(steps.at(-1)).toMatchObject({ task: 'verify', modelCalls: 2, generationCalls: 0, requested: 0 });
      expect(JSON.stringify(result.events)).not.toContain('PRIVATE');
    }
    expect(calls).toHaveLength(countBeforeReview);

    action = { action: 'respond' };
    output = text('配色可以先从属性 fill="') + text('currentColor" 入手。\n保留主题色。') + end;
    const native = await send('业界有哪些方案》', { debug: true, debugOutput: true }, 'chat', history);
    expect(native.session.error).toBeUndefined();
    expect(native.session.lastMessage?.metadata?.mode).toBe('reply');
    expect(native.session.lastMessage?.parts).toContainEqual(expect.objectContaining({
      type: 'text', text: '配色可以先从属性 fill="currentColor" 入手。\n保留主题色。',
    }));
    const raw = native.events.flatMap(e => e.type === 'debug-output' ? [e.output] : []);
    expect(raw.map(o => o.task)).toEqual(['chat', 'reply']);
    expect(raw[1]).toMatchObject({ state: 'available', input: { kind: 'text' } });
    expect(native.events.some(e => e.type === 'candidate' || e.type === 'proposal')).toBe(false);

    output = text('部分回复') + frame({ choices: [{ finish_reason: 'length' }] });
    const interrupted = await send('再补充一下');
    expect(interrupted.session.error?.message).toBe('output_limit');
    expect(JSON.stringify(interrupted.session.lastMessage)).toContain('部分回复');

    action = undefined;
    const article = '业界常见两种方案。\n\n- 使用主题色\n- 区分状态色';
    output = text(article.slice(0, 3)) + text(article.slice(3)) + end;
    const direct = await send('业界有哪些方案》', { debug: true, debugOutput: true }, 'chat', history);
    expect(direct.session.error).toBeUndefined();
    expect(direct.session.lastMessage?.metadata?.mode).toBe('reply');
    expect(direct.session.lastMessage?.parts).toContainEqual(expect.objectContaining({ type: 'text', text: article }));
    const recovered = direct.events.flatMap(e => e.type === 'debug' ? [e.step] : []);
    expect(recovered.at(-1)).toMatchObject({ issue: 'not_object', firstIssue: 'not_object', recovery: 'plain_reply',
      encoding: 'text', modelCalls: 1, generationCalls: 0 });
  } finally {
    sqlite.close();
    await app.close();
  }
});

it('公开摘要中的私有推理、签名和加密项也必须过滤', () => {
  const delta = { reasoning_summary: [
    { type: 'summary_text', text: '只公开摘要' }, { type: 'reasoning.text', text: 'private' },
    { type: 'thinking', text: 'private' }, { type: 'text', text: 'private', signature: 'sig' },
    { type: 'text', text: 'private', encrypted_content: 'blob' },
  ] };
  expect(extractPublicReasoningDelta('openai', { choices: [{ delta }] })).toBe('只公开摘要');
  expect(extractPublicReasoningDelta('ollama', { message: delta })).toBe('只公开摘要');
  expect(extractPublicReasoningDelta('openai-compatible', { choices: [{ delta: { summary: '未知内容' } }] })).toBe('');
});

it('Anthropic 初始缓存与终帧局部上报经 Core 后只计一次，第二次调用无缓存字段时不继承', async () => {
  const usage = vi.fn();
  const metrics: import('@src/server/diagnostics.js').GenerationMetrics = {
    phase: 'prepare', frames: 0, accepted: 0, rejected: 0, requested: 1, usage,
  };
  const req = { ...base, metrics, provider: 'anthropic' as const, signal: new AbortController().signal };
  const a = { input_tokens: 21, cache_read_input_tokens: 110, cache_creation_input_tokens: 9 };
  const body = frame({ type: 'message_start', message: { usage: a } }) +
    frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: '完成' } }) +
    frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { input_tokens: 21, output_tokens: 2 } }) +
    frame({ type: 'message_stop' });
  await streamAiProvider(req, vi.fn(), vi.fn(), async () => new Response(body));
  expect(usage.mock.calls.at(-1)?.[0]).toMatchObject({ input: 140, cacheRead: 110, cacheWrite: 9,
    noCache: 21, output: 2, terminal: true });
  await streamAiProvider(req, vi.fn(), vi.fn(), async () => new Response(body.slice(body.indexOf('\n\n') + 2)));
  expect(usage.mock.calls.at(-1)?.[0]).toMatchObject({ input: 21, cacheRead: undefined, cacheWrite: undefined,
    noCache: undefined, output: 2, terminal: true });
  expect(metrics.modelCalls).toBe(2);
});

it.each([
  [{ prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 60 } }, [100, 60, 40, undefined]],
  [{ input_tokens: 100, input_tokens_details: { cached_tokens: 60, cache_write_tokens: 20 } }, [100, 60, 20, 20]],
  [{ prompt_tokens: 100, prompt_cache_hit_tokens: 60, prompt_cache_miss_tokens: 40,
    prompt_tokens_details: { cached_tokens: 60 }, cached_tokens: 60 }, [100, 60, 40, undefined]],
  [{ prompt_cache_hit_tokens: 80, prompt_cache_miss_tokens: 20 }, [100, 80, 20, undefined]],
  [{ prompt_tokens: 100, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 100 }, [100, 0, 100, undefined]],
  [{ prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 101 } }, [100, undefined, undefined, undefined]],
  [{ prompt_tokens: 100, prompt_cache_hit_tokens: 50, prompt_cache_miss_tokens: 80 }, [100, undefined, undefined, undefined]],
  [{ prompt_tokens: 100 }, [100, undefined, undefined, undefined]],
  [{}, [undefined, undefined, undefined, undefined]],
] as const)('OpenAI 及兼容协议非流与流式用量保持一致，重复 usage 和同义字段不叠加 %#', async (usage, expected) => {
  const metrics: import('@src/server/diagnostics.js').GenerationMetrics = {
    phase: 'prepare', frames: 0, accepted: 0, rejected: 0, requested: 1,
  };
  const req = { ...base, metrics, signal: new AbortController().signal };
  const values = () => [metrics.inputTokens, metrics.cacheRead, metrics.noCache, metrics.cacheWrite];
  await callAiProvider(req, async () => Response.json({ choices: [{ message: { content: 'OK' } }], usage }));
  expect(values()).toEqual(expected);
  const chunk = frame({ choices: [], usage });
  await streamAiProvider(req, vi.fn(), vi.fn(), async () => new Response(text('OK') + chunk + chunk + end));
  expect(values()).toEqual(expected);
});

it('仅原生 OpenAI 流请求用量尾帧，结束原因之后的空 choices 统计仍归本次输入', async () => {
  for (const provider of ['openai', 'openai-compatible'] as const) {
    const metrics: import('@src/server/diagnostics.js').GenerationMetrics = {
      phase: 'prepare', frames: 0, accepted: 0, rejected: 0, requested: 1,
    };
    const tail = frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
      frame({ choices: [], usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 75 } } });
    let body: Record<string, unknown> = {};
    await streamAiProvider({ ...base, metrics, provider, signal: new AbortController().signal }, vi.fn(), vi.fn(),
      async (_, init) => {
        body = JSON.parse(String(init.body));
        return new Response(text('完成') + tail + end);
      });
    expect(body.stream_options).toEqual(provider === 'openai' ? { include_usage: true } : undefined);
    expect(metrics).toMatchObject({ inputTokens: 100, cacheRead: 75, noCache: 25 });
  }
});

it('Ollama 动作使用 JSON，原生正文不强制 JSON', async () => {
  for (const task of ['chat', 'reply'] as const) {
    let body: { format?: string } | undefined;
    await streamAiProvider({ ...base, provider: 'ollama', task, signal: new AbortController().signal },
      vi.fn(), vi.fn(), async (_, init) => {
        body = JSON.parse(String(init.body));
        return new Response('{"message":{"content":"你好"},"done":true}\n');
      });
    expect(body?.format).toBe(task === 'chat' ? 'json' : undefined);
  }
});
