import { createServer, type ServerResponse } from 'node:http';
import { expect, type Page } from '@playwright/test';

export const ICONS = Object.entries({
  方框: 'M4 4h16v16H4z',
  圆环: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z',
  三角: 'M12 3 21 20H3z',
  菱形: 'M12 2 22 12 12 22 2 12z',
}).map(([name, d]) => ({
  name,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="' + d + '" fill="currentColor"/></svg>',
}));

export interface AiCall {
  // 取自系统指令开头的标记：action 判断，verify 枚数复核，reply 正文，icons 出图。没有标记的是后台图标检测。
  stage: string;
  // 用户这次说的话。
  text: string;
  // 出图阶段要求的枚数，其他阶段为 0。
  count: number;
  // 完整请求，用于核对带给模型的上下文。
  raw: string;
}
export type AiMock = Awaited<ReturnType<typeof startAiMock>>;

// 一行 Ollama 流式输出。传对象可写正文以外的字段。
export const line = (message: string | object, done = false) =>
  JSON.stringify({ message: typeof message === 'string' ? { content: message } : message, done }) + '\n';

// 模型认定用户明确要 count 枚。回答枚数提问时要说明仍是原来的主题。
export const draw = (count: number, context?: 'continue') =>
  ({ action: 'generate', quantity: 'explicit_candidates', currentUserConfirmed: true, count, context });

// 模拟 Ollama 上游。用例只写明模型对哪句话怎么答，返回 undefined 时按普通聊天、复核一致和正常出图处理。
// 返回 null 表示用例已自行写出内容，之后不补结束标记，用来模拟断流和一直不返回。
export async function startAiMock(answer: (call: AiCall, res: ServerResponse) => unknown) {
  let planned = 0;
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { stream, messages } = JSON.parse(raw);
    const user: string = messages.at(-1).content;
    const quoted = /"latestUserMessage":("(?:\\.|[^"\\])*")/.exec(user)?.[1];
    const call: AiCall = {
      stage: /^RINOVA_([A-Z]+)_V1/.exec(messages[0].content)?.[1]?.toLowerCase() ?? 'test',
      text: quoted ? JSON.parse(quoted) : /用户输入：(.*)/.exec(user)?.[1] ?? '',
      count: Number(/本次只生成 (\d) 枚/.exec(user)?.[1] ?? 0),
      raw,
    };
    mock.calls.push(call);
    res.on('close', () => {
      if (!res.writableEnded) mock.aborted++;
    });
    res.setHeader('Content-Type', stream ? 'application/x-ndjson' : 'application/json');
    const usual: Record<string, unknown> = {
      action: { action: 'respond' },
      verify: { quantity: 'explicit_candidates', currentUserConfirmed: true, count: planned },
      reply: '好的。',
      icons: { candidates: ICONS.slice(0, call.count) },
      test: { candidates: ICONS.slice(0, 1) },
    };
    let result = answer(call, res);
    if (result === null) return;
    result ??= usual[call.stage];
    if (call.stage === 'action') planned = (result as { count?: number }).count ?? 0;
    const content = typeof result === 'string' ? result : JSON.stringify(result);
    if (stream) res.write(line(content));
    res.end(line(stream ? '' : content, true));
  });
  const mock = {
    url: '',
    calls: [] as AiCall[],
    // 没等模型说完就被平台断开的次数。
    aborted: 0,
    stages: () => mock.calls.map(call => call.stage).join(' '),
    drawn: () => mock.calls.filter(call => call.stage === 'icons').map(call => call.count),
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('模拟上游未监听');
  mock.url = 'http://127.0.0.1:' + address.port;
  return mock;
}

const CATALOG = '/api/admin/ai-config/catalog';
interface Connection {
  id: string;
  name: string;
  models: { key: string; lastTestStatus: string; lastTestMessage: string }[];
}
async function changeCatalog(page: Page, change: object): Promise<Connection[]> {
  const { revision } = await (await page.request.get(CATALOG)).json();
  const res = await page.request.post(CATALOG, { data: { revision, change } });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()).connections;
}

// 清空已有的 AI 配置，让用例从首次启用开始。含平台默认模型的服务商只能最后删。
export async function clearAiCatalog(page: Page) {
  const { connections, defaultKey } = await (await page.request.get(CATALOG)).json();
  const isDefault = (c: Connection) => Number(c.models.some(m => m.key === defaultKey));
  connections.sort((a: Connection, b: Connection) => isDefault(a) - isDefault(b));
  for (const { id } of connections) await changeCatalog(page, { action: 'delete_connection', connectionId: id });
}

// 经真实管理接口登记、检测、启用并设为默认。检测产生的调用不计入记录。
export async function enableAiMock(page: Page, mock: AiMock, name: string, model = 'qa'): Promise<string> {
  const change = async (input: object) => (await changeCatalog(page, input)).find(c => c.name === name)!;
  const { id: connectionId } = await change({ action: 'connection', name, mode: 'local', provider: 'ollama', baseUrl: mock.url });
  const { key } = (await change({ action: 'add', connectionId, model, displayName: name, initial: null })).models[0]!;
  const tested = (await change({ action: 'test', key })).models[0]!;
  expect(tested.lastTestStatus, tested.lastTestMessage).toBe('passed');
  await change({ action: 'enable', key, enabled: true, makeDefault: true });
  await change({ action: 'default', key });
  await change({ action: 'service', enabled: true });
  mock.calls.length = 0;
  return key;
}
