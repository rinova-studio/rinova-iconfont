import { aiDebugStepSchema, aiSvgCheckSchema } from '@rinova/shared';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import type {
  AiChatMessage, AiMemory, AiView,
  AiChoice,
  AiDecision,
  AiDebugStep,
  AiDebugOutput, AiDebugRequest, AiSvgCheck,
  AiGenerationError,
  AiGenerationEvent,
  AiRefineInput,
  AiRegionSelection,
  AiStatusResponse,
  AiTurnInput,
} from '@rinova/shared';
import { beginTrace, record, type Outcome } from '../../api/diagnostics';
import { aiApi, createAiChat, generationErrors, messageBlocks, messageText, type TurnBlock } from '../../api/ai';
import { ApiError, failureKind } from '../../api/client';
import { useAuthStore } from '../../stores/auth';
import { formatErrorMessage } from '../../utils/error-messages';
import { restoreEffort, saveEffort, validEffort } from './reasoning-effort';

type Unsent<T> = Omit<T, 'modelKey' | 'reasoningEffort' | 'debug' | 'debugOutput'>;
export type AiTurnBody = Unsent<AiTurnInput> | Unsent<AiRefineInput>;

export type AiRequest =
  // 对话中的一次发送。历史、来源和图形由服务端读取，结果逐步落库后用 sync 送回。
  | {
      kind: 'turn';
      prompt: string;
      body: AiTurnBody;
    }
  // 编辑已有图标。画布和历史都由界面带上，结果先作为提案等用户确认。
  | {
      kind: 'patch';
      memory?: AiMemory;
      view?: AiView;
      chatOnly?: boolean;
      prompt: string;
      selection?: AiRegionSelection;
      svg: string;
      messages?: AiChatMessage[];
    };
export interface AiRequestLog {
  sequence: number;
  time: string;
  id: string;
  model: string;
  effort: string;
  source: 'chat' | 'answer' | 'recover' | 'edit-icon' | 'edit-region';
  outcome: Outcome | 'pending';
  elapsedMs: number;
  http: number;
  steps: AiDebugStep[];
  outputs: AiDebugOutput[];
  requests: AiDebugRequest[];
  checks: AiSvgCheck[];
  retry: boolean;
  point: 'status' | 'submitted' | 'stream';
  cause?: string;
}

function requestSource(input: AiRequest): AiRequestLog['source'] {
  if (input.kind === 'patch') return input.selection ? 'edit-region' : 'edit-icon';
  if ('selection' in input.body) return 'edit-region';
  return input.body.resume ? 'recover' : input.body.answer ? 'answer' : 'chat';
}

// 首段内容迟迟不来时，超过这个时长就说明可以怎么办。
const SLOW_START = 25_000;

export function useAiRequest(
  receive: (event: AiGenerationEvent) => void,
  propose?: (svg: string, summary: string) => void,
  onReply?: (reply: string) => void,
) {
  const auth = useAuthStore();
  const debug = ref(false);
  const logs = ref<AiRequestLog[]>([]);
  const submitted = ref(new Map<number, string>());
  function release(log: AiRequestLog) {
    log.outputs.length = log.requests.length = log.checks.length = log.steps.length = 0;
    submitted.value.delete(log.sequence);
  }
  let sequence = 0;
  function clearLogs() {
    for (const log of logs.value) release(log);
    logs.value = [];
    sequence = 0;
  }
  watch(debug, clearLogs, { flush: 'sync' });
  const status = ref<AiStatusResponse>();
  const models = computed(() => status.value?.models ?? []);
  const key = ref('');
  const model = computed(() => models.value.find((m) => m.key === key.value));
  const effort = ref('');
  const account = computed(() => auth.user?.id ?? '');
  const chat = shallowRef<ReturnType<typeof createAiChat>>();
  const pending = ref<AiRequest['kind']>();
  // 状态复核在创建 SDK 请求前完成，流式阶段以 Chat 的状态为准。
  const running = computed(() => {
    const state = chat.value?.status;
    return !state || state === 'submitted' || state === 'streaming' ? pending.value : undefined;
  });
  const decision = shallowRef<(AiDecision & { id: string })>();
  let answering: typeof decision.value;
  const phase = ref('');
  const liveText = computed(() => messageText(chat.value?.lastMessage));
  const since = new Map<string, number>();
  const blocks = computed<TurnBlock[]>(() => messageBlocks(chat.value?.lastMessage).map(block =>
    block.type === 'process' ? { ...block, since: since.get(block.process.id) } : block));
  // 归档当前过程。停止或断线时服务端来不及收尾，仍在进行的记录按已停止保存，不留下一直走的计时。
  function takeBlocks(): TurnBlock[] {
    return blocks.value.map(block => {
      if (block.type === 'text' || block.process.state !== 'running') return block;
      return { ...block, process: { ...block.process, state: 'stopped',
        elapsed: block.process.elapsed ?? (block.since == null ? undefined : Date.now() - block.since) } };
    });
  }
  const failure = ref<Outcome | ''>('');
  // 距上次收到正文或图标的时间。等待期间只说还没有内容，不把连接或思考说成有效进展。
  let quiet = 0;
  function waitingPhase() {
    return performance.now() - quiet < SLOW_START ? '模型仍在处理，还没有输出内容'
      : '模型仍在处理，还没有输出内容。思考不设时限，可随时停止';
  }
  watch(liveText, text => {
    if (active && chat.value?.status === 'streaming' && text) {
      quiet = performance.now();
      phase.value = '正在接收正文';
      receive({ type: 'reply', text });
    }
  }, { flush: 'sync' });
  const message = ref(''),
    error = ref(''),
    elapsed = ref(0),
    loading = ref(false);
  let active: AbortController | undefined;
  let refresh: AbortController | undefined;
  let timer: number | undefined;

  let explicit = false;
  function choose(value: string) {
    key.value = value;
    const m = model.value;
    const saved = m && restoreEffort(account.value, m);
    explicit = !!saved;
    effort.value = saved ?? (m && validEffort(m.initial)) ?? '';
  }
  function setEffort(value: string) {
    if (!model.value) return;
    explicit = true;
    effort.value = value;
    saveEffort(account.value, model.value, value);
  }
  function update(next: AiStatusResponse, previous?: AiChoice) {
    status.value = next;
    if (next.debugEnabled !== true) debug.value = false;
    const m = model.value;
    if (!previous || !m) {
      choose(m?.key ?? next.defaultKey ?? '');
      if (previous) throw new Error('当前模型已停用，请确认模型和强度后重新提交。');
    } else if (!explicit && previous.initial !== m.initial) {
      choose(m.key);
      throw new Error('默认强度已变更，请确认后重新提交。');
    }
  }
  async function load() {
    if (active) return;
    refresh?.abort();
    const token = (refresh = new AbortController());
    loading.value = true;
    error.value = '';
    try {
      const next = await aiApi.getStatus(token.signal);
      if (refresh === token) update(next, model.value);
    } catch (e) {
      if (refresh === token) error.value = formatErrorMessage(e, '无法读取可用模型');
    } finally {
      if (refresh === token) {
        loading.value = false;
        refresh = undefined;
      }
    }
  }
  function finish() {
    active = undefined;
    answering = undefined;
    pending.value = undefined;
    phase.value = '';
    window.clearInterval(timer);
  }
  function stop() {
    if (!active) return;
    if (answering && !liveText.value) decision.value = answering;
    message.value = liveText.value ? '已停止，正文未完成。' : '已停止请求，原图已保留。';
    void chat.value?.stop();
    active.abort();
    finish();
  }
  function clearQuestion() {
    decision.value = undefined;
  }
  function resetTurn() {
    clearQuestion();
    failure.value = error.value = message.value = '';
    chat.value = undefined;
  }
  async function submit(input: AiRequest, choice?: number, retry = false) {
    const userInput = input.prompt;
    const previous = model.value;
    if (active || loading.value || !previous) return;
    const question = decision.value;
    if (choice !== undefined) {
      if (!question || input.kind !== 'patch' || question.options[choice] !== input.prompt) return;
      input = { ...input, chatOnly: true };
    }
    clearQuestion();
    const token = (active = new AbortController());
    const { signal } = token;
    const started = performance.now();
    elapsed.value = 0;
    quiet = started;
    since.clear();
    timer = window.setInterval(() => {
      if (active !== token) return;
      elapsed.value = Math.floor((performance.now() - started) / 1000);
      if (chat.value && performance.now() - quiet >= SLOW_START) phase.value = waitingPhase();
    }, 500);
    chat.value = undefined;
    pending.value = input.kind;
    phase.value = '正在检查服务状态';
    const trace = beginTrace();
    let log: AiRequestLog | undefined;
    if (debug.value) {
      logs.value.unshift({
        sequence: ++sequence, time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        id: trace.requestId, model: previous.model, effort: validEffort(effort.value) ?? 'default',
        source: requestSource(input),
        outcome: 'pending', elapsedMs: 0, http: 0, steps: [], outputs: [], retry,
        requests: [], checks: [], point: 'status',
      });
      for (const old of logs.value.splice(30)) release(old);
      log = logs.value[0];
      if (log && !/(?:Bearer\s|sk-|rin_|api[-_]?key|Authorization:|Cookie:|<think)/i.test(userInput))
        submitted.value.set(log.sequence, userInput);
      signal.addEventListener('abort', () => finishLog('cancelled'), { once: true });
    }
    function finishLog(result: Outcome) {
      if (!log || log.outcome !== 'pending') return;
      Object.assign(log, { id: trace.requestId, http: trace.status, outcome: result,
        elapsedMs: Math.round(performance.now() - started) });
    }
    const stage = input.kind === 'patch' ? 'ai.edit' : 'ai.generate';
    const counts = { accepted: 0, rejected: 0 };
    let outcome: Outcome = 'interrupted';
    let proposal: Extract<AiGenerationEvent, { type: 'proposal' }> | undefined;
    let options: AiDecision | undefined;
    let target = 0;
    failure.value = error.value = message.value = '';
    answering = question;
    const reasoningEffort = validEffort(effort.value);
    // 编辑器的早期对话整理后，用它核对服务端回报的滑窗范围。
    let memory = input.kind === 'patch' ? input.memory : undefined;
    let messages = input.kind === 'patch' ? input.messages ?? [] : undefined;
    try {
      const next = await aiApi.getStatus(signal);
      if (active !== token) return;
      update(next, previous);
      phase.value = '正在发送请求';
      let path = '/api/ai/chat';
      let body: Record<string, unknown>;
      if (input.kind === 'patch') {
        const { kind: _, prompt: __, messages: ___, ...canvas } = input;
        path = input.selection ? '/api/ai/edit-region' : '/api/ai/edit-icon';
        body = { ...canvas, process: true };
      } else {
        if ('selection' in input.body) path = '/api/ai/edit-region';
        body = input.body;
      }
      if (log) log.point = 'submitted';
      const session = createAiChat(path, messages, trace, event => {
        if (active !== token) return;
        if (log) log.point = 'stream';
        if (event.type === 'debug-request') {
          if (log && logs.value.includes(log)) {
            if (!event.request.messages) submitted.value.delete(log.sequence);
            // 渠道拒绝额度后会调低重发，同一次调用只保留实际采用的请求。
            const same = log.requests.findIndex(item => item.call === event.request.call);
            if (same >= 0) log.requests[same] = event.request;
            else if (log.requests.length < 8) log.requests.push(event.request);
          }
          return;
        }
        if (event.type === 'debug-check') {
          if (log && logs.value.includes(log) && log.checks.length < 36) log.checks.push(event.check);
          return;
        }
        if (event.type === 'debug-output') {
          if (debug.value && log && logs.value.includes(log) &&
            event.output.call === log.outputs.length + 1) log.outputs.push(event.output);
          return;
        }
        if (event.type === 'debug') {
          if (log && logs.value.includes(log) && log.steps.length < 48) {
            log.id = trace.requestId;
            log.http = trace.status;
            log.steps.push(event.step);
          }
          return;
        }
        switch (event.type) {
          case 'usage': break;
          case 'compressing': phase.value = '正在整理早期对话'; break;
          case 'memory':
            if (!memory || event.drop > (messages?.length ?? 0) ||
                memory.through + event.drop / 2 !== event.memory.through) throw new Error('format');
            memory = event.memory;
            messages = messages?.slice(event.drop);
            break;
          case 'progress':
            if (event.writing) quiet = performance.now();
            phase.value = !event.writing ? waitingPhase() : target ? '正在接收图标' : '正在接收正文';
            break;
          case 'started':
            if (event.target && input.kind === 'patch') throw new Error('format');
            target = event.target ?? 0;
            quiet = performance.now();
            phase.value = target ? '正在绘制图标' : '正在理解要求';
            record(stage, 'started', trace, counts);
            break;
          case 'rechecking':
            message.value = '首次判断夹带额外内容，已丢弃并重新判断一次。';
            phase.value = '正在重新判断';
            break;
          case 'connected': phase.value = '已连接，等待内容'; break;
          case 'activity': phase.value = '已收到响应，正在处理'; break;
          case 'candidates': quiet = performance.now(); phase.value = '正在接收图标'; break;
          case 'sync': {
            // 每次同步都带上正在处理的回复，本轮新增的图标都归在它名下。
            const reply = event.messages?.at(-1);
            const made = event.icons?.filter(icon => icon.messageId === reply?.id).length ?? 0;
            if (made) quiet = performance.now();
            counts.accepted += made;
            counts.rejected = reply?.rejected ?? counts.rejected;
            break;
          }
          case 'rejected': counts.rejected++; break;
          case 'process':
            if (!since.has(event.process.id)) since.set(event.process.id, Date.now());
            break;
          case 'proposal':
            if (input.kind !== 'patch' || proposal || options || input.chatOnly) throw new Error('format');
            proposal = event;
            break;
          case 'decision':
            if (options || proposal || event.decision.kind !== 'discussion') throw new Error('format');
            options = event.decision;
            break;
        }
        receive(event);
      });
      const sending = session.sendMessage({ role: 'user', parts: [{ type: 'text', text: input.prompt }] }, {
        body: { ...body, ...(log && logs.value.includes(log) ? { debug: true, debugOutput: true } : {}), modelKey: previous.key,
          ...(reasoningEffort ? { reasoningEffort } : {}) },
      });
      chat.value = session;
      await sending;
      if (active !== token) return;
      if (session.error) throw session.error;
      const last = session.lastMessage;
      const done = last?.metadata;
      const text = messageText(last);
      if (done?.type !== 'done') throw new Error('interrupted');
      if (input.kind === 'patch') {
        if (done.mode === 'reply' && text.trim() && !proposal && !counts.rejected) {
          if (options) decision.value = { ...options, id: last!.id };
          onReply?.(text);
        } else if (done.mode === 'edit' && proposal?.svg && !input.chatOnly) propose?.(proposal.svg, proposal.summary);
        else throw new Error('format');
      }
      receive(done);
      outcome = 'success';
    } catch (e) {
      if (active !== token) return;
      const code = e instanceof Error && Object.hasOwn(generationErrors, e.message)
        ? e.message as AiGenerationError : 'interrupted';
      const reason = e instanceof ApiError && e.details && typeof e.details === 'object' &&
        'reason' in e.details ? e.details.reason : undefined;
      outcome = typeof reason === 'string' && Object.hasOwn(generationErrors, reason)
        ? reason as AiGenerationError : e instanceof ApiError ? failureKind(e, signal) : code;
      failure.value = outcome;
      error.value = e instanceof ApiError || !chat.value ? formatErrorMessage(e)
        : code === 'invalid' && input.kind === 'patch' ? '没有收到通过校验的完整修改，请调整描述后重试。'
        : generationErrors[code];
      if (log && logs.value.includes(log) && e instanceof ApiError) {
        const extra = e.details as { debug?: unknown; checks?: unknown } | undefined;
        const blocked = aiDebugStepSchema.safeParse(extra?.debug);
        if (blocked.success) log.steps.push(blocked.data);
        const prechecks = aiSvgCheckSchema.array().max(4).safeParse(extra?.checks);
        if (prechecks.success) log.checks.push(...prechecks.data);
        log.cause = ['AI_DISABLED', 'AI_INVALID_CONFIG', 'AI_INVALID_REQUEST', 'AI_SVG_INVALID',
          'VALIDATION_ERROR', 'AI_PROVIDER_ERROR', 'UNAUTHENTICATED'].includes(e.code) ? e.code : undefined;
        if (!trace.status) trace.status = e.status;
      }
      if (log && !chat.value && !(e instanceof ApiError) && e instanceof Error) {
        if (e.message.startsWith('当前模型已停用')) log.cause = '模型已停用';
        if (e.message.startsWith('默认强度已变更')) log.cause = '默认强度已变更';
      }
      message.value = liveText.value && code !== 'safety' ? '正文未完成，无法可靠续接，可重新生成回复。' : '原图已保留。';
      if (question && !liveText.value) decision.value = question;
      if (e instanceof ApiError && ['AI_DISABLED', 'AI_INVALID_CONFIG', 'AI_INVALID_REQUEST'].includes(e.code)) {
        try {
          const next = await aiApi.getStatus(signal);
          if (active === token) update(next, previous);
        } catch { /* 保留原始提示 */ }
      }
    } finally {
      finishLog(signal.aborted ? 'cancelled' : outcome);
      record(stage, signal.aborted ? 'cancelled' : outcome, trace, counts);
      if (active === token) finish();
    }
  }
  watch(account, () => {
    debug.value = false;
    stop();
    resetTurn();
    choose(status.value?.defaultKey ?? '');
  }, { flush: 'sync' });
  function cancel() {
    debug.value = false;
    refresh?.abort();
    refresh = undefined;
    loading.value = false;
    stop();
    clearQuestion();
  }

  onScopeDispose(() => {
    cancel();
    clearLogs();
  });
  return {
    chat, blocks, takeBlocks, failure, pending, decision, clearQuestion, phase, resetTurn, debug, logs, submitted, clearLogs,
    status,
    models,
    model,
    key,
    effort,
    running,
    message,
    error,
    elapsed,
    loading,
    load,
    choose,
    setEffort,
    submit,
    stop,
    cancel,
  };
}
