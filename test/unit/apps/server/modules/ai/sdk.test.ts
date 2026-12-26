import { afterEach, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import type { AiChatMessage, AiGenerationEvent } from '@rinova/shared';
import { openSqliteDatabase, createOrm } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { aiRoutes } from '@src/server/modules/ai/routes.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import { callAiProvider, streamAiProvider, extractPublicReasoningDelta, type AiCompletionRequest } from '@src/server/modules/ai/provider.js';
import { planBudget } from '@src/server/modules/ai/budget.js';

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
    let output = '';
    const service = createAiService({ sqlite, orm: createOrm(sqlite), secret: 'unit', fetchFn: async (_, init) => {
      const payload = JSON.parse(String(init.body));
      if (!payload.stream) return Response.json({ choices: [{ message: { content: body([2]) } }] });
      calls.push(payload);
      return new Response(output);
    } });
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
      const { events, session } = await send(request);
      expect(events).toContainEqual({ type: 'decision', decision: {
        kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'],
      } });
      expect(session.lastMessage?.metadata?.mode).toBe('reply');
      expect(JSON.stringify(session.lastMessage).includes('最多生成 4 枚')).toBe(overLimit);
    }
    expect(calls).toHaveLength(0);
    output = text('四种风格各有侧重。') + end;
    const chat = await send('这四种风格有什么区别？');
    expect(chat.session.lastMessage?.metadata?.mode).toBe('reply');
    expect(chat.events.some(e => e.type === 'decision')).toBe(false);
    output = text('一段') + text('公开正文') + frame({ choices: [{ finish_reason: 'length' }] });
    const partial = await send('聊聊配色');
    expect(partial.session.error?.message).toBe('output_limit');
    expect(JSON.stringify(partial.session.lastMessage)).toContain('一段公开正文');
    output = text(body([2, 3]).slice(0, -2) + ',{"name":"断') + frame({ choices: [{ finish_reason: 'length' }] });
    const first = await send(prompt, { answer: '做四枚', count: 4 }, 'generate');
    expect(first.session.error?.message).toBe('output_limit');
    expect(retained).toHaveLength(2);
    const budget = calls.at(-1)!.max_tokens;
    output = text(body([2, 4])) + end;
    const second = await send(prompt, { retained, count: 4 }, 'generate');
    expect(second.session.error?.message).toBe('incomplete');
    expect(calls.at(-1)!.messages.at(-1)!.content).toContain('本次只生成 2 枚');
    expect(calls.at(-1)!.max_tokens).toBeLessThan(budget);
    expect(retained).toHaveLength(3);
    output = text(body([5])) + end;
    const final = await send(prompt, { retained, count: 4 }, 'generate');
    expect(final.session.lastMessage?.metadata?.mode).toBe('generate');
    expect(calls.at(-1)!.messages.at(-1)!.content).toContain('本次只生成 1 枚');
    expect(new Set(retained).size).toBe(4);
    expect(calls).toHaveLength(5);
    const colorPrompt = '帮我生成三种配色的四枚太阳图标';
    output = text(body([2, 3, 4, 5])) + end;
    const colors = await send(colorPrompt, { count: 4 }, 'generate');
    expect(calls).toHaveLength(6);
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
    const mixed = await send('画一枚圆圈', { count: 1 }, 'generate');
    expect(mixed.events.filter(e => e.type === 'rejected')).toHaveLength(2);
    expect(mixed.events.filter(e => e.type === 'candidate')).toHaveLength(1);
    expect(JSON.stringify(mixed.events)).not.toContain('private');

    const history: AiChatMessage[] = [
      { role: 'user', content: '报平安的按钮用什么图案比较暖，又不像定位？' },
      { role: 'assistant', content: '可以用亮窗小屋或夜灯。' },
      { role: 'user', content: '就亮灯的小屋吧，暖色的。可我有点担心它看上去像首页，你会怎么区分？' },
      { role: 'assistant', content: '推荐圆润小屋、亮窗、右下角对勾。要按这个方向生成吗？' },
    ];
    const approved = '好，就按你推荐的画吧，别加文字。';
    const before = calls.length;
    output = text('想生成几枚图标？') + end;
    const question = await send(approved, {}, 'chat', history);
    expect(question.events).toContainEqual({ type: 'decision', decision: {
      kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'],
    } });
    expect(calls).toHaveLength(before);
    output = text(body([4])) + end;
    const house = await send(approved, { answer: '一枚就好。', count: 1 }, 'generate', history);
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)!.messages.slice(-5, -1)).toEqual(history);
    expect(calls.at(-1)!.messages.at(-1)!.content).toContain(approved);
    expect(calls.at(-1)!.messages.at(-1)!.content).toContain('本次只生成 1 枚');
    expect(house.events.filter(e => e.type === 'candidate')).toHaveLength(1);
    expect(house.events.some(e => e.type === 'decision')).toBe(false);
    const abbreviated = '按推荐画，不加文字。';
    const options = { type: 'decision', decision: { kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'] } };
    for (const params of [{}, { answer: '2 到 3 枚' }, { answer: '５枚' }, { answer: '0 枚' }]) {
      const waiting = await send(abbreviated, params, 'chat', history);
      expect(waiting.events).toContainEqual(options);
      if (params.answer === '0 枚') expect(JSON.stringify(waiting.session.lastMessage)).toContain('请选 1–4 枚');
    }
    expect(calls).toHaveLength(before + 1);
    for (const answer of ['1 枚', '一枚就好。']) {
      const confirmed = await send(abbreviated, { answer, count: 1 }, 'generate', history);
      expect(confirmed.events.filter(e => e.type === 'candidate')).toHaveLength(1);
      expect(calls.at(-1)!.messages.at(-1)!.content).toContain(abbreviated);
      expect(calls.at(-1)!.messages.slice(-5, -1)).toEqual(history);
    }
    expect(calls).toHaveLength(before + 3);
    output = text('想生成几枚图标？') + end;
    expect((await send('就这个吧', {}, 'chat', history)).events).toContainEqual(options);
    expect((await send('就这样', {}, 'chat', history)).events).toContainEqual(options);
    expect((await send('你好', {}, 'chat', history)).events).not.toContainEqual(options);
    output = text(body([4])) + end;
    const resumed = await send('就这样', { answer: '一枚就好。', count: 1 }, 'generate', history);
    expect(resumed.events.filter(e => e.type === 'candidate')).toHaveLength(1);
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
