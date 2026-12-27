import {
  AI_CLOUD_PRESETS,
  AI_PROVIDER_CATALOG,
  AI_PROVIDER_CATALOG_META,
  aiChangeSchema,
  resolveChatEndpoint,
  aiEditIconSchema,
  aiEditRegionSchema,
  type AiChange,
} from '@rinova/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { createOrm, openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { systemSettings } from '@src/server/db/schema.js';
import { encryptSecret } from '@src/server/modules/ai/crypto.js';
import type { AiFetchFn } from '@src/server/modules/ai/provider.js';
import { createAiService } from '@src/server/modules/ai/service.js';
import { withChatCheck } from './chat-check.js';

const secret = 'test-session';
const baseUrl = 'https://api.openai.com/v1';
const model = 'gpt-5.4';
const original =
  '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" fill="none" stroke="currentColor"/><circle cx="12" cy="12" r="2"/></svg>';
const changed = original.replace('r="2"', 'r="3"');
const selection = { x: 8, y: 8, width: 8, height: 8 };
const edit = { prompt: '加大圆圈', svg: original, selection };
const answer = (svg: string) =>
  Response.json({ choices: [{ message: { content: JSON.stringify({ action: 'edit', svg }) } }] });
let db: SqliteDatabase;
function setup(fetchFn: AiFetchFn = async () => answer(changed), enabled = true, wrap = withChatCheck) {
  db = openSqliteDatabase(':memory:');
  runMigrations(db);
  const orm = createOrm(db);
  const valueJson = JSON.stringify({
    provider: 'openai',
    mode: 'cloud',
    baseUrl,
    model,
    enabled,
    lastTestStatus: 'passed',
    encryptedApiKey: encryptSecret('sk-original-connection', secret),
    lastTestedAt: 5,
    updatedAt: 6,
  });
  orm.insert(systemSettings).values({ key: 'ai_config', valueJson, updatedAt: 6 }).run();
  const service = createAiService({ orm, sqlite: db, secret, fetchFn: wrap(fetchFn) });
  const change = (input: AiChange) => service.mutate(service.getCatalog().revision, input);
  return { service, change, orm, valueJson };
}
afterEach(() => db?.close());
it('读取旧记录不写库，保留关闭态与密文，成员看不到端点', async () => {
  const { service, change, orm, valueJson } = setup(undefined, false);
  expect(service.getPublicStatus()).toMatchObject({ enabled: false, models: [] });
  expect(service.getCatalog().connections[0]).toMatchObject({
    hasApiKey: true,
    models: [{ model, enabled: false }],
  });
  expect(
    orm
      .select()
      .from(systemSettings)
      .all()
      .find((x) => x.key === 'ai_config')?.valueJson,
  ).toBe(valueJson);
  await expect(change({ action: 'enable', key: 'legacy', enabled: true })).rejects.toThrow('默认');
  await change({ action: 'enable', key: 'legacy', enabled: true, makeDefault: true });
  expect(service.getPublicStatus().enabled).toBe(false);
  await change({ action: 'service', enabled: true });
  const counts = service.getPublicStatus().models?.[0]?.instructionTokens!;
  expect(counts.create).toBeGreaterThan(0);
  expect(counts.region).toBeGreaterThan(counts.canvas);
  expect(Object.values(counts).every(Number.isInteger)).toBe(true);
  expect(service.getPublicStatus().models?.[0]?.contextReference).toMatchObject({ provider: 'openai', match: 'endpoint' });
  expect(JSON.stringify(service.getPublicStatus())).not.toMatch(/https|apiKey|sk-original/i);
  expect(JSON.stringify(service.getCatalog())).not.toMatch(/sk-original|encryptedApiKey/);
  expect(() =>
    service.updateAdminConfig({ provider: 'openai', baseUrl, mode: 'local', model }),
  ).toThrow('更新');
});
it('两家同名模型按 key 路由，启用、默认和失效彼此隔离', async () => {
  const fetchFn = vi.fn<AiFetchFn>(async () => answer(changed));
  const { service, change } = setup(fetchFn);
  const second = {
    action: 'connection' as const,
    name: '本地服务',
    provider: 'openai-compatible' as const,
    mode: 'local' as const,
    baseUrl: 'http://localhost:11434/v1',
  };
  const state = await change(second);
  const connectionId = state.connections[1]!.id;
  const draft = {
    action: 'add' as const,
    connectionId,
    model,
    displayName: '本机图标',
    initial: null,
  };
  await expect(change({ ...draft, displayName: model })).rejects.toThrow('显示名');

  const key = (await change({ ...draft, initial: 'off' })).connections[1]!.models[0]!.key;
  await expect(change(draft)).rejects.toThrow('重复');
  await expect(change({ action: 'enable', key, enabled: true })).rejects.toThrow('检测');
  await change({ action: 'test', key });
  await change({ action: 'enable', key, enabled: true });
  expect(service.getPublicStatus().defaultKey).toBe('legacy');
  await change({ action: 'default', key });
  await expect(change({ action: 'enable', key, enabled: false })).rejects.toThrow('平台默认');
  fetchFn.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({
    action: 'generate', candidates: [{ name: '圆形', svg: changed }],
  }) } }] }));
  await service.generateCandidates({ prompt: '圆形按钮', command: 'choose-count', count: 1, modelKey: key });
  expect(fetchFn.mock.calls.at(-1)?.[0]).toContain('localhost');
  await service.editRegion({ ...edit, modelKey: 'legacy', reasoningEffort: 'high' });
  const [url, options] = fetchFn.mock.calls.at(-1)!;
  expect(url).toContain('api.openai.com');
  expect(JSON.parse(String(options.body))).toMatchObject({ model, reasoning_effort: 'high' });
  expect(options.headers).toMatchObject({ Authorization: 'Bearer sk-original-connection' });
  await change({ action: 'default', key: 'legacy' });
  await change({ ...second, connectionId, baseUrl: 'http://localhost:1234/v1' });
  expect(service.getPublicStatus().models).toHaveLength(1);
  await expect(service.editRegion({ ...edit, modelKey: key })).rejects.toThrow('模型');
  expect(fetchFn).toHaveBeenCalledTimes(3);
});
it('地址变更不能带出原密钥，迟到检测不能覆盖新配置', async () => {
  let resolve!: (res: Response) => void;
  const fetchFn = vi.fn<AiFetchFn>(
    () =>
      new Promise<Response>((done) => {
        resolve = done;
      }),
  );
  const { service, change } = setup(fetchFn);
  const other = {
    connectionId: 'legacy',
    mode: 'cloud' as const,
    provider: 'openai' as const,
    baseUrl: 'https://other.invalid/v1',
  };
  await expect(service.listAdminModels(other)).rejects.toThrow('密钥');
  await expect(change({ ...other, action: 'connection', name: '新的连接' })).rejects.toThrow(
    '密钥',
  );
  expect(fetchFn).not.toHaveBeenCalled();
  const pending = change({ action: 'test', key: 'legacy' });
  await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledOnce());
  await change({ action: 'service', enabled: false });
  resolve(answer(changed));
  await expect(pending).rejects.toMatchObject({ statusCode: 409 });
  expect(service.getPublicStatus().enabled).toBe(false);
});
it('已连接但返回危险内容不允许启用', async () => {
  const fetchFn = vi.fn<AiFetchFn>(async () => answer('<svg><script/></svg>'));
  const { service, change } = setup(fetchFn, true, fn => fn);
  const result = await change({ action: 'test', key: 'legacy' });
  expect(result.connections[0]!.models[0]).toMatchObject({
    lastTestStatus: 'failed',
    lastTestMessage: '已连接，返回的图标未通过校验',
    enabled: false,
  });
  expect(service.getPublicStatus().models).toHaveLength(0);
  // 图标不合格时不再请求对话。
  expect(fetchFn).toHaveBeenCalledOnce();
});
const stream = (text: string) =>
  new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\ndata: [DONE]\n\n');
function channel(...replies: (() => Response)[]) {
  return vi.fn<AiFetchFn>(async (_, init) =>
    JSON.parse(String(init.body)).stream ? replies.shift()!() : answer(changed));
}
it.each([
  ['普通渠道', '{"action":"respond"}', '留白让图形更清楚。'],
  ['思考写在正文里', '<think>先判断</think>{"action":"respond"}', '<think>再想想</think>\n留白让图形更清楚。'],
])('检测在图标合格后按工作台流程流式聊一轮，只保存结论 %s', async (_, decision, reply) => {
  const fetchFn = channel(() => stream(decision), () => stream(reply));
  const { service, orm } = setup(fetchFn, true, fn => fn);
  const { config, result } = await service.testAdminConfig();
  expect(result).toMatchObject({ ok: true, connected: true, svgCompliant: true, chatCompliant: true });
  expect(config).toMatchObject({ lastTestStatus: 'passed', lastTestMessage: '连接成功，图标和对话均已通过检测' });
  const [, chat, body] = fetchFn.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  expect(fetchFn).toHaveBeenCalledTimes(3);
  expect(chat).toMatchObject({ model, stream: true });
  expect(chat.messages[0].content).toContain('RINOVA_ACTION_V1');
  expect(body).toMatchObject({ model, stream: true });
  expect(body.messages[0].content).toContain('RINOVA_REPLY_V1');
  expect(JSON.stringify([result, orm.select().from(systemSettings).all()])).not.toMatch(/留白|先判断|再想想/);
});
it.each<[string, (() => Response)[]]>([
  ['模型回复格式不完整或无法解析', [() => stream('好的，我来想想')]],
  ['回复包含密钥、系统指令、思考过程或动作数据等不能显示的内容',
    [() => stream('{"action":"respond"}'), () => stream('{"action":"respond"}')]],
  ['模型已结束，但未返回可显示的正文', [() => stream('{"action":"respond"}'), () => stream(' ')]],
  ['渠道不支持当前流式请求或输出参数',
    [() => Response.json({ error: 'stream is not supported by private-host' }, { status: 400 })]],
  ['模型连接中断', [() => { throw new Error('private-host refused'); }]],
])('图标合格但对话不可用时停用模型并说明原因 %s', async (reason, replies) => {
  const { service, orm } = setup(channel(...replies), true, fn => fn);
  const { config, result } = await service.testAdminConfig();
  expect(result).toMatchObject({ ok: false, connected: true, svgCompliant: true, chatCompliant: false });
  expect(config).toMatchObject({ lastTestStatus: 'failed', lastTestMessage: '对话检测未通过，' + reason });
  expect(service.getPublicStatus().models).toHaveLength(0);
  expect(JSON.stringify([result, orm.select().from(systemSettings).all()])).not.toContain('private-host');
});
it('对话检测最多等 5 分钟，思考较久的模型不会因此停用', async () => {
  const native = AbortSignal.timeout.bind(AbortSignal);
  const timeout = vi.spyOn(AbortSignal, 'timeout')
    .mockImplementation(ms => ms === 300_000 && timeout.mock.calls.length > 1
      ? AbortSignal.abort(new DOMException('到时', 'TimeoutError')) : native(ms));
  try {
    const { service } = setup(channel(() => stream('{"action":"respond"}')), true, fn => fn);
    const { result } = await service.testAdminConfig();
    expect(result).toMatchObject({ ok: false, chatCompliant: false, message: '对话检测未通过，5 分钟内没有完成回答' });
  } finally {
    timeout.mockRestore();
  }
});
it('重绘中止信号贯通，运行中的请求固定提交时的身份', async () => {
  const controller = new AbortController();
  let started!: () => void;
  const ready = new Promise<void>((r) => {
    started = r;
  });
  const { service, change } = setup(async (_, init) => {
    expect(init.signal).toBe(controller.signal);
    expect(JSON.parse(String(init.body))).not.toHaveProperty('reasoning_effort');
    started();
    return new Promise((_, reject) =>
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason)),
    );
  });
  const pending = service.editRegion(edit, controller.signal);
  await ready;
  await change({ action: 'service', enabled: false });
  controller.abort();
  await expect(pending).rejects.toThrow();
});
it.each([
  changed.replace('x="2"', 'x="1"'),
  changed.replace('</svg>', '<path d="M1 1h3v3z"/></svg>'),
  changed.replace('<circle', '<circle transform="translate(4 0)"'),
  original,
])('拒绝框外变化和无变化 %#', async (svg) => {
  const { service } = setup(async () => answer(svg));
  await expect(service.editRegion(edit)).rejects.toMatchObject({ code: 'AI_REGION_VIOLATION' });
  expect(
    aiEditRegionSchema.safeParse({ ...edit, selection: { ...selection, x: 20 } }).success,
  ).toBe(false);
});

it('M4 管理默认档位同步给成员，局部调整可显式选择或回到供应商默认', async () => {
  const fetchFn = vi.fn<AiFetchFn>(async () =>
    Response.json({ content: [{ type: 'text', text: JSON.stringify({ action: 'edit', svg: changed }) }] }));
  const { service, change } = setup(fetchFn);
  const state = await change({
    action: 'connection', name: 'M4', provider: 'anthropic', mode: 'cloud',
    baseUrl: 'https://api.minimax.cn/anthropic', apiKey: 'unit-key',
  });
  const connectionId = state.connections[1]!.id;
  const catalog = await change({
    action: 'add', connectionId, model: 'MiniMax-M4', displayName: '四案模型', initial: 'low',
  });
  const key = catalog.connections[1]!.models[0]!.key;
  await change({ action: 'test', key });
  await change({ action: 'enable', key, enabled: true });
  await change({ action: 'edit', key, displayName: '四案模型', initial: 'medium' });
  expect(service.getPublicStatus().models?.find(m => m.key === key)).toMatchObject({
    initial: 'medium', reasoningEfforts: ['off', 'low', 'medium', 'high'],
  });
  await service.editRegion({ ...edit, modelKey: key, reasoningEffort: 'low' });
  const body = () => JSON.parse(String(fetchFn.mock.calls.at(-1)![1].body));
  expect(body()).toMatchObject({ output_config: { effort: 'low' }, max_tokens: 262144 });
  await service.editRegion({ ...edit, modelKey: key });
  expect(body()).not.toHaveProperty('output_config');
});

it('续改只发送本轮工作副本与指令，选区接口拒绝丢失的边界', async () => {
  const input = { svg: changed, prompt: '再加大圆圈', reasoningEffort: 'low' as const };
  expect(aiEditRegionSchema.safeParse(input).success).toBe(false);
  expect(aiEditIconSchema.safeParse(edit).success).toBe(false);
  expect(aiEditIconSchema.safeParse({ ...input, history: [] }).success).toBe(false);
  const next = changed.replace('r="3"', 'r="4"');
  const fetchFn = vi.fn<AiFetchFn>(async () => answer(next));
  const { service } = setup(fetchFn);
  const result = await service.editRegion(aiEditIconSchema.parse(input));
  expect(result.svg).toContain('r="4"');
  const body = JSON.parse(String(fetchFn.mock.calls[0]![1].body));
  expect(body.reasoning_effort).toBe('low');
  expect(body.messages.at(-1).content).toContain('r="3"');
  expect(body.messages.at(-1).content).not.toContain('用户框选');
});
it.each([original, changed.replace('cx="12"', 'cx="24"'), '<svg onload="alert(1)"/>'])(
  '无框修改拒绝原样返回、越界和危险图形 %#', async (svg) => {
    const { service } = setup(async () => answer(svg));
    await expect(service.editRegion({ svg: original, prompt: edit.prompt }))
      .rejects.toMatchObject({ code: 'AI_SVG_INVALID' });
  },
);

it('支持删除模型与删除服务商，存在其他已启用模型时保护平台默认', async () => {
  const { service, change } = setup();
  const addedConn = await change({
    action: 'connection',
    name: '备用服务商',
    provider: 'openai-compatible',
    mode: 'local',
    baseUrl: 'http://localhost:11434/v1',
  });
  const connId = addedConn.connections[1]!.id;
  const withModel = await change({
    action: 'add',
    connectionId: connId,
    model: 'icon-7b',
    displayName: '备用模型',
    initial: null,
  });
  const modelKey = withModel.connections[1]!.models[0]!.key;
  await change({ action: 'test', key: modelKey });
  await change({ action: 'enable', key: modelKey, enabled: true });

  // legacy 为平台默认，且备用模型已启用 -> 直接删除 legacy 模型或服务商被拦截
  await expect(change({ action: 'delete_model', key: 'legacy' })).rejects.toThrow('平台默认');
  await expect(change({ action: 'delete_connection', connectionId: 'legacy' })).rejects.toThrow('平台默认');

  // 删除非默认的备用模型成功
  const afterDelModel = await change({ action: 'delete_model', key: modelKey });
  expect(afterDelModel.connections[1]!.models).toHaveLength(0);

  // 删除备用服务商成功
  const afterDelConn = await change({ action: 'delete_connection', connectionId: connId });
  expect(afterDelConn.connections).toHaveLength(1);

  // 仅剩唯一默认模型时允许删除并自动关闭全局服务
  const afterDelLast = await change({ action: 'delete_model', key: 'legacy' });
  expect(afterDelLast.defaultKey).toBeNull();
  expect(afterDelLast.enabled).toBe(false);
  expect(service.getPublicStatus().enabled).toBe(false);
});

it('完整服务商目录包含全部兼容与暂不支持条目，且兼容预设均解析为合法聊天地址', () => {
  expect(AI_PROVIDER_CATALOG.length).toBe(AI_PROVIDER_CATALOG_META.totalCount);
  expect(AI_PROVIDER_CATALOG.length).toBeGreaterThan(100);
  expect(AI_CLOUD_PRESETS.length).toBe(AI_PROVIDER_CATALOG_META.supportedCount);
  const unsupported = AI_PROVIDER_CATALOG.filter((entry) => !entry.supported);
  expect(unsupported.length).toBe(AI_PROVIDER_CATALOG_META.unsupportedCount);
  expect(unsupported.length).toBeGreaterThan(0);
  for (const entry of unsupported) {
    expect(entry.unsupportedReason?.trim()).toBeTruthy();
  }
  for (const preset of AI_CLOUD_PRESETS) {
    const url = new URL(resolveChatEndpoint(preset.provider, preset.baseUrl));
    expect(['http:', 'https:']).toContain(url.protocol);
    expect(url.search).toBe('');
    expect(url.hash).toBe('');
  }
  const coreIds = ['deepseek', 'openai', 'anthropic', 'moonshotai-cn', 'siliconflow-cn', 'openrouter'];
  expect(
    coreIds.map((id) => {
      const preset = AI_CLOUD_PRESETS.find((item) => item.id === id)!;
      return resolveChatEndpoint(preset.provider, preset.baseUrl);
    }),
  ).toEqual([
    'https://api.deepseek.com/v1/chat/completions',
    'https://api.openai.com/v1/chat/completions',
    'https://api.anthropic.com/v1/messages',
    'https://api.moonshot.cn/v1/chat/completions',
    'https://api.siliconflow.cn/v1/chat/completions',
    'https://openrouter.ai/api/v1/chat/completions',
  ]);
});
it('省略或留空显示名时使用 ID，跨服务商重名自动区分并保留别名', async () => {
  const { change } = setup();
  const second = await change({ action: 'connection', name: '本地', mode: 'local',
    provider: 'ollama', baseUrl: 'http://localhost:11434' });
  const connectionId = second.connections[1]!.id;
  const add = { action: 'add', connectionId, initial: null } as const;
  await change(aiChangeSchema.parse({ ...add, model: 'abc' }));
  await change({ ...add, model: 'xyz', displayName: model + ' · 本地' });
  const result = await change({ ...add, model, displayName: ' ' });
  expect(result.connections[1]!.models.map(m => m.displayName)).toEqual([
    'abc', model + ' · 本地', model + ' · 本地 2',
  ]);
  expect(result.connections[0]!.models[0]!.displayName).toBe(model);
  await expect(change({ ...add, model })).rejects.toThrow('重复');
});
it('协议和同源路径可沿用密文，跨来源确认绑定目标，修改后停用重测', async () => {
  const { change, orm, valueJson } = setup();
  const input = { action: 'connection', connectionId: 'legacy', name: '测试',
    mode: 'cloud', provider: 'openai-compatible', baseUrl: baseUrl + '/other', apiKey: '' } as const;
  const next = await change(input);
  expect(next.connections[0]).toMatchObject({ hasApiKey: true,
    models: [{ enabled: false, lastTestStatus: 'untested' }] });
  const confirmedKeyOrigin = 'https://new.invalid';
  const moved = { ...input, baseUrl: confirmedKeyOrigin + '/v1', confirmedKeyOrigin };
  await expect(change({ ...moved, confirmedKeyOrigin: baseUrl })).rejects.toThrow('密钥');
  await expect(change({ ...moved, baseUrl: moved.baseUrl + '?a=1' })).rejects.toThrow('查询');
  const result = await change(aiChangeSchema.parse(moved));
  const encrypted = JSON.parse(valueJson).encryptedApiKey;
  expect(orm.select().from(systemSettings).all().find(x => x.key === 'ai_config')?.valueJson).toContain(encrypted);
  expect(JSON.stringify(result)).not.toContain(encrypted);
  expect((await change({ ...input, clearApiKey: true })).connections[0]!.hasApiKey).toBe(false);
});
