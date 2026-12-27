import { initStrokeOutline } from '@rinova/svg-engine';
import {
  AI_CHAT_TEST_FAILED,
  AI_ENDPOINT_PRESETS,
  ERROR_CODES,
  availableModels,
  conversationPrompt,
  createUlid,
  type AiCatalog,
  type AiChange,
  type AiConfigSummary,
  type AiConfigUpdateInput,
  type AiConnection,
  type AiListModelsInput,
  type AiManagedModel,
  type AiTestResult,
  type ReasoningEffort,
} from '@rinova/shared';
import { eq } from 'drizzle-orm';
import { systemSettings } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import { decryptSecret, encryptSecret, redactSecretFromText } from './crypto.js';
import { actionPrompt, resolveAction } from './model-action.js';
import { contextSpec, reasoningReserves } from './model-specs.js';
import {
  AiStreamInterrupted, callAiProvider, listAiProviderModels, type AiCompletionRequest,
} from './provider.js';
import type { AiServiceDeps } from './service.js';
import { parseCandidatesFromModelOutput, validateAndRepairAiSvg } from './validator.js';

type Connection = Omit<AiConnection, 'hasApiKey'> & { encryptedApiKey: string | null };
type State = Omit<AiCatalog, 'connections'> & { connections: Connection[]; legacy: boolean };
const setting = 'ai_config';
const debugSetting = 'ai_debug_enabled';
// 检测失败会停用模型，时限要容得下思考较久的模型。后台检测没有停止按钮，所以仍保留上限。
const testLimit = 300_000;
const untested = {
  enabled: false,
  lastTestStatus: 'untested' as const,
  lastTestMessage: null,
  lastTestedAt: null,
};
const invalid = (message: string): never => {
  throw new AppError(400, ERROR_CODES.AI_INVALID_CONFIG, message);
};
function conflict(): never {
  throw new AppError(409, ERROR_CODES.AI_INVALID_CONFIG, '配置已更新，请刷新后重新确认');
}
function endpoint(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return invalid('服务地址无效');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    invalid('服务地址仅支持 HTTP(S)，不能包含凭据、查询参数或锚点');
  return url.href.replace(/\/+$/, '');
}
function matches(c: Connection, input: AiListModelsInput) {
  return (
    c.mode === input.mode &&
    c.provider === input.provider &&
    endpoint(c.baseUrl) === endpoint(input.baseUrl)
  );
}
function expose(state: State): AiCatalog {
  const { revision, enabled, defaultKey } = state;
  return {
    revision,
    enabled,
    defaultKey,
    connections: state.connections.map(({ encryptedApiKey, ...c }) => ({
      ...c,
      hasApiKey: !!encryptedApiKey,
    })),
  };
}
function find(state: State, key: string) {
  for (const c of state.connections) {
    const m = c.models.find((row) => row.key === key);
    if (m) return { c, m };
  }
  return invalid('模型已变更，请刷新后重新选择');
}
function nameOf(input: AiListModelsInput) {
  return (
    AI_ENDPOINT_PRESETS.find((p) => p.baseUrl === input.baseUrl)?.label ??
    (input.mode === 'local' ? '本地服务' : '自定义服务')
  );
}
function legacySummary(state: State): AiConfigSummary {
  const c =
    state.connections.find((c) => c.models.some((m) => m.key === state.defaultKey)) ??
    state.connections[0];
  const m = c?.models.find((m) => m.key === state.defaultKey) ?? c?.models[0];
  return {
    enabled: state.enabled,
    mode: c?.mode ?? 'cloud',
    provider: c?.provider ?? 'openai',
    baseUrl: c?.baseUrl ?? 'https://api.openai.com/v1',
    hasApiKey: !!c?.encryptedApiKey,
    model: m?.model ?? 'gpt-4o-mini',
    lastTestedAt: m?.lastTestedAt ?? null,
    lastTestStatus: m?.lastTestStatus ?? 'untested',
    lastTestMessage: m?.lastTestMessage ?? null,
    updatedAt: state.revision || null,
  };
}
function defaultDisplayName(state: State, model: string, connection: string) {
  const used = new Set(state.connections.flatMap((c) =>
    c.models.map((m) => m.displayName.toLowerCase()),
  ));
  let name = model;
  for (let n = 1; used.has(name.toLowerCase()); n++) {
    const suffix = ' · ' + Array.from(connection).slice(0, 32).join('') + (n === 1 ? '' : ' ' + n);
    name = model.slice(0, 120 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix;
  }
  return name;
}
function uniqueName(state: State, name: string, key?: string) {
  if (
    state.connections.some((c) =>
      c.models.some((m) => m.key !== key && m.displayName.toLowerCase() === name.toLowerCase()),
    )
  )
    invalid('模型显示名已使用，请换一个名称');
}
export function createCatalog(
  { sqlite, orm, secret, fetchFn }: AiServiceDeps,
  systemPrompt: string,
) {
  function read(): State {
    const row = orm.select().from(systemSettings).where(eq(systemSettings.key, setting)).get();
    if (!row)
      return { revision: 0, enabled: false, defaultKey: null, connections: [], legacy: true };
    let old;
    try {
      old = JSON.parse(row.valueJson);
    } catch {
      return invalid('AI 配置损坏，已阻止覆盖，请检查备份');
    }
    if (!old || typeof old !== 'object') return invalid('AI 配置无效，已阻止覆盖');
    if (Array.isArray(old.connections)) return old;
    // 旧配置只在内存投影，首次成功写入才升级。未开启的服务继续关闭。
    if (typeof old.model !== 'string' || typeof old.baseUrl !== 'string')
      return invalid('旧版 AI 配置不完整，已阻止覆盖');
    const enabled =
      old.enabled === true &&
      old.lastTestStatus === 'passed' &&
      (old.mode === 'local' || !!old.encryptedApiKey);
    return {
      revision: row.updatedAt,
      enabled,
      defaultKey: enabled ? 'legacy' : null,
      legacy: true,
      connections: [
        {
          id: 'legacy',
          name: nameOf(old),
          provider: old.provider,
          mode: old.mode,
          baseUrl: old.baseUrl,
          encryptedApiKey: old.encryptedApiKey,
          models: [
            {
              key: 'legacy',
              model: old.model,
              displayName: old.model,
              initial: null,
              enabled,
              lastTestStatus: old.lastTestStatus,
              lastTestedAt: old.lastTestedAt,
              lastTestMessage: null,
            },
          ],
        },
      ],
    };
  }
  function save(state: State) {
    return withImmediateTransaction(sqlite, () => {
      if (read().revision !== state.revision) conflict();
      state.revision = Math.max(Date.now(), state.revision + 1);
      const fields = { valueJson: JSON.stringify(state), updatedAt: state.revision };
      orm
        .insert(systemSettings)
        .values({ key: setting, ...fields })
        .onConflictDoUpdate({ target: systemSettings.key, set: fields })
        .run();
      return expose(state);
    });
  }
  function plain(c: Connection) {
    if (!c.encryptedApiKey) return null;
    try {
      return decryptSecret(c.encryptedApiKey, secret);
    } catch {
      return invalid('已保存的密钥无法解密，请管理员重新填写');
    }
  }
  function connection(input: AiListModelsInput & { confirmedKeyOrigin?: string }, name: string, prev?: Connection): Connection {
    const baseUrl = endpoint(input.baseUrl);
    const key = input.apiKey?.trim();
    if (prev?.encryptedApiKey && !key && !input.clearApiKey) {
      const origin = new URL(baseUrl).origin;
      if (new URL(prev.baseUrl).origin !== origin && input.confirmedKeyOrigin !== origin)
        invalid('请确认新地址可使用已保存的密钥');
    }
    const encryptedApiKey = input.clearApiKey
      ? null
      : key
        ? encryptSecret(key, secret)
        : (prev?.encryptedApiKey ?? null);
    if (!encryptedApiKey && input.mode !== 'local' && !input.clearApiKey)
      invalid('请填写 API 密钥');
    return {
      id: prev?.id ?? createUlid(),
      name,
      baseUrl,
      mode: input.mode,
      provider: input.provider,
      encryptedApiKey,
      models: prev?.models ?? [],
    };
  }
  // 图形检测是一次非流式请求，发现不了对话阶段的问题。这里按工作台的真实流程再聊一轮，只留下结论。
  async function chatProblem(
    target: Pick<AiCompletionRequest, 'provider' | 'baseUrl' | 'model' | 'apiKey'>,
  ) {
    const question = '用一句话说说图标留白的作用。';
    const signal = AbortSignal.timeout(testLimit);
    try {
      const { action } = await resolveAction(
        {
          ...target,
          task: 'chat',
          signal,
          metrics: { phase: 'prepare', requested: 0, accepted: 0, rejected: 0, frames: 0 },
          systemPrompt: actionPrompt(false),
          userPrompt: conversationPrompt(question),
        },
        'create', fetchFn, () => {}, () => {}, question,
      );
      return action === 'reply' ? undefined : '模型把普通问题当成了出图要求';
    } catch (error) {
      if (signal.aborted) return '5 分钟内没有完成回答';
      // 失败说明后半句是写给聊天用户的处理建议，检测结果只取原因。
      return (error instanceof AiStreamInterrupted ? error : new AiStreamInterrupted()).message.split('，请')[0];
    }
  }
  async function test(c: Connection, m: AiManagedModel): Promise<AiTestResult> {
    const apiKey = plain(c);
    if (!apiKey && c.mode !== 'local') invalid('请先保存密钥');
    const target = { provider: c.provider, baseUrl: c.baseUrl, model: m.model, apiKey };
    let connected = false,
      sampleSvg: string | undefined;
    try {
      const res = await callAiProvider(
        {
          ...target,
          systemPrompt,
          userPrompt: '返回一个极简加号单色 24×24 SVG，按约定 candidates JSON 输出。',
          signal: AbortSignal.timeout(testLimit),
        },
        fetchFn,
      );
      connected = true;
      const svg = parseCandidatesFromModelOutput(res.text)[0]?.svg;
      if (svg && redactSecretFromText(svg, apiKey) === svg)
        sampleSvg = validateAndRepairAiSvg(svg, await initStrokeOutline()).svg;
    } catch {
      /* 供应商正文与解析异常均不持久化 */
    }
    const problem = sampleSvg ? await chatProblem(target) : undefined;
    const ok = !!sampleSvg && !problem;
    const message = ok
      ? '连接成功，图标和对话均已通过检测'
      : problem
        ? AI_CHAT_TEST_FAILED + problem
        : connected
          ? '已连接，返回的图标未通过校验'
          : '连接失败，请检查地址、密钥和模型';
    const testedAt = Date.now();
    Object.assign(m, {
      lastTestedAt: testedAt,
      lastTestStatus: ok ? 'passed' : 'failed',
      lastTestMessage: message,
    });
    if (!ok) m.enabled = false;
    return {
      connected, svgCompliant: !!sampleSvg, ...(sampleSvg ? { chatCompliant: !problem } : {}),
      ok, message, sampleSvg, testedAt,
    };
  }
  function requireLegacy(state: State) {
    if (!state.legacy) conflict();
  }
  function clearDefault(state: State) {
    state.defaultKey = null;
    state.enabled = false;
  }
  return {
    getCatalog: () => expose(read()),
    async mutate(revision: number, input: AiChange) {
      const state = read();
      if (state.revision !== revision) conflict();
      state.legacy = false;
      if (input.action === 'connection') {
        const prev = state.connections.find((c) => c.id === input.connectionId);
        if (input.connectionId && !prev) conflict();
        if (
          state.connections.some(
            (c) => c !== prev && c.name.toLowerCase() === input.name.toLowerCase(),
          )
        )
          invalid('服务商名称已使用');
        const next = connection(input, input.name, prev);
        if (!prev) state.connections.push(next);
        else {
          if (!matches(prev, input) || prev.encryptedApiKey !== next.encryptedApiKey) {
            if (prev.models.some((m) => m.key === state.defaultKey)) {
              if (state.connections.some((c) => c !== prev && c.models.some((m) => m.enabled)))
                invalid('请先将其他服务商的已启用模型设为平台默认');
              clearDefault(state);
            }
            for (const m of next.models) {
              Object.assign(m, untested, { key: createUlid() });
            }
          }
          Object.assign(prev, next);
        }
      } else if (input.action === 'delete_connection') {
        const prev = state.connections.find((c) => c.id === input.connectionId);
        if (!prev) conflict();
        if (prev.models.some((m) => m.key === state.defaultKey)) {
          if (state.connections.some((c) => c !== prev && c.models.some((m) => m.enabled)))
            invalid('删除含平台默认模型的服务商前，请先将其他服务商的已启用模型设为平台默认');
          clearDefault(state);
        }
        state.connections = state.connections.filter((c) => c.id !== prev.id);
      } else if (input.action === 'add') {
        const c = state.connections.find((c) => c.id === input.connectionId);
        if (!c) conflict();
        if (c.models.some((m) => m.model === input.model)) invalid('同一服务商下模型 ID 重复');
        const displayName = input.displayName?.trim() || defaultDisplayName(state, input.model, c.name);
        uniqueName(state, displayName);
        c.models.push({
          ...untested,
          key: createUlid(),
          model: input.model,
          displayName,
          initial: input.initial,
        });
      } else if (input.action === 'service') {
        if (input.enabled && !state.defaultKey) invalid('请先测试、启用模型并指定平台默认');
        state.enabled = input.enabled;
      } else {
        const { c, m } = find(state, input.key);
        if (input.action === 'test') {
          if (
            m.key === state.defaultKey &&
            state.connections.some((p) => p.models.some((x) => x !== m && x.enabled))
          )
            invalid('复测默认模型前，请先将其他已启用模型设为平台默认');
          const result = await test(c, m);
          if (!result.ok && m.key === state.defaultKey) clearDefault(state);
        } else if (input.action === 'edit') {
          uniqueName(state, input.displayName, m.key);
          m.displayName = input.displayName;
          m.initial = input.initial;
        } else if (input.action === 'delete_model') {
          if (m.key === state.defaultKey) {
            if (state.connections.some((p) => p.models.some((x) => x !== m && x.enabled)))
              invalid('删除默认模型前，请先将其他已启用模型设为平台默认');
            clearDefault(state);
          }
          c.models = c.models.filter((row) => row.key !== m.key);
        } else if (input.action === 'default') {
          if (!m.enabled || m.lastTestStatus !== 'passed') invalid('只能选用已启用的合格模型');
          state.defaultKey = m.key;
        } else {
          if (!input.enabled && state.defaultKey === m.key)
            invalid('请先将其他已启用模型设为平台默认');
          if (input.enabled && m.lastTestStatus !== 'passed') invalid('请先通过连接和合规检测');
          if (input.enabled && !state.defaultKey) {
            if (!input.makeDefault) invalid('首次启用请明确指定平台默认');
            state.defaultKey = m.key;
          }
          m.enabled = input.enabled;
        }
      }
      return save(state);
    },
    isDebugEnabled() {
      const row = orm.select().from(systemSettings).where(eq(systemSettings.key, debugSetting)).get();
      return row?.valueJson === 'true';
    },
    setDebugEnabled(enabled: boolean) {
      const fields = { valueJson: JSON.stringify(enabled), updatedAt: Date.now() };
      orm.insert(systemSettings).values({ key: debugSetting, ...fields })
        .onConflictDoUpdate({ target: systemSettings.key, set: fields }).run();
    },
    getAdminConfig: () => legacySummary(read()),
    updateAdminConfig(input: AiConfigUpdateInput) {
      const state = read();
      requireLegacy(state);
      const c = connection(input, nameOf(input), state.connections[0]);
      c.models = [
        {
          ...untested,
          key: createUlid(),
          displayName: input.model,
          model: input.model,
          initial: null,
        },
      ];
      state.connections = [c];
      clearDefault(state);
      save(state);
      return legacySummary(state);
    },
    async testAdminConfig() {
      const state = read();
      requireLegacy(state);
      const c = state.connections[0];
      if (!c) return invalid('请先保存连接');
      const result = await test(c, c.models[0]!);
      if (!result.ok) clearDefault(state);
      save(state);
      return { config: legacySummary(state), result };
    },
    toggleAdminConfig({ enabled }: { enabled: boolean }) {
      const state = read();
      requireLegacy(state);
      const m = state.connections[0]?.models[0];
      if (enabled && m?.lastTestStatus !== 'passed')
        throw new AppError(400, ERROR_CODES.AI_NOT_TESTED, '请先通过连接和合规检测');
      if (m) m.enabled = enabled;
      state.enabled = enabled;
      state.defaultKey = enabled ? m!.key : null;
      save(state);
      return legacySummary(state);
    },
    async listAdminModels(input: AiListModelsInput) {
      const state = read();
      const c = input.connectionId
        ? state.connections.find((x) => x.id === input.connectionId)
        : state.legacy
          ? state.connections[0]
          : undefined;
      if (input.connectionId && !c) conflict();
      const baseUrl = endpoint(input.baseUrl);
      const apiKey = input.clearApiKey
        ? null
        : input.apiKey?.trim() || (c && matches(c, input) ? plain(c) : null);
      if (!apiKey && input.mode !== 'local') invalid('请先保存对应服务商密钥');
      try {
        const models = await listAiProviderModels(
          { provider: input.provider, baseUrl, apiKey },
          fetchFn,
        );
        return {
          models: models.filter((m) => !apiKey || !JSON.stringify(m).includes(apiKey)),
          fetchedAt: Date.now(),
        };
      } catch {
        throw new AppError(
          502,
          ERROR_CODES.AI_PROVIDER_ERROR,
          '无法获取模型，请检查连接或手动输入 ID',
        );
      }
    },
    getPublicStatus() {
      const state = read();
      const models = availableModels(expose(state)).map(m => {
        const c = state.connections.find(connection => connection.id === m.connectionId);
        if (!c) return m;
        const target = { provider: m.provider, model: m.model, baseUrl: endpoint(c.baseUrl) };
        return { ...m, ...contextSpec(target), reasoningReserve: reasoningReserves(target) };
      });
      const selected = models.find((m) => m.key === state.defaultKey);
      return {
        enabled: !!selected,
        models: selected ? models : [],
        defaultKey: selected?.key ?? null,
        mode: selected?.mode ?? ('cloud' as const),
        provider: selected?.provider ?? ('openai' as const),
        model: selected?.model ?? '',
        reasoningEfforts: selected?.reasoningEfforts ?? [],
      };
    },
    ready(input: { modelKey?: string; reasoningEffort?: ReasoningEffort }) {
      const state = read();
      if (!state.enabled || !state.defaultKey)
        throw new AppError(400, ERROR_CODES.AI_DISABLED, 'AI 服务未启用，请联系管理员');
      const { c, m } = find(state, input.modelKey ?? state.defaultKey);
      if (!m.enabled || m.lastTestStatus !== 'passed') invalid('当前模型已停用，请重新选择');
      const stored = { baseUrl: endpoint(c.baseUrl), provider: c.provider, model: m.model };
      const apiKey = plain(c);
      if (!apiKey && c.mode !== 'local') invalid('请联系管理员配置密钥');
      return { stored, apiKey };
    },
  };
}
