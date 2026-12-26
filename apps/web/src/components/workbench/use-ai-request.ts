import { aiDebugStepSchema, aiSvgCheckSchema } from '@rinova/shared';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import type {
  AiChatMessage, AiMemory, AiView,
  AiChoice,
  AiDecision,
  AiDebugStep,
  AiDebugOutput, AiDebugRequest, AiSvgCheck, SvgRule,
  AiGenerationError,
  AiGenerationEvent,
  AiRegionSelection,
  AiStatusResponse,
} from '@rinova/shared';
import { beginTrace, record, type Outcome } from '../../api/diagnostics';
import { aiApi, createAiChat, generationErrors, messageBlocks, messageText, type TurnBlock } from '../../api/ai';
import { ApiError, failureKind } from '../../api/client';
import { useAuthStore } from '../../stores/auth';
import { formatErrorMessage } from '../../utils/error-messages';
import { restoreEffort, saveEffort, validEffort } from './reasoning-effort';

export type AiRequest =
  | {
      kind: 'create';
      memory?: AiMemory;
      boundTurns?: number;
      count?: number;
      command?: 'choose-count' | 'recover' | 'replace';
      replacePending?: boolean;
      answer?: string;
      retained?: string[];
      repairRules?: SvgRule[];
      singleRecovery?: true;
      chatOnly?: boolean;
      prompt: string;
      style?: string;
      projectId: string;
      referenceIconId?: string;
      messages?: AiChatMessage[];
    }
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
  source: 'chat' | 'edit-icon' | 'edit-region' | 'recover' | 'choose-count' | 'replace';
  outcome: Outcome | 'pending';
  elapsedMs: number;
  http: number;
  steps: AiDebugStep[];
  outputs: AiDebugOutput[];
  requests: AiDebugRequest[];
  checks: AiSvgCheck[];
  retry: boolean;
  point: 'status' | 'submitted' | 'stream';
  target?: number;
  kept?: number;
  cause?: string;
}

// 首段内容迟迟不来时，超过这个时长就说明可以怎么办。
const SLOW_START = 25_000;

export function useAiRequest(
  receive: (event: AiGenerationEvent) => void,
  propose: (svg: string, summary: string) => void,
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
  const decision = shallowRef<(AiDecision & { id: string; request: AiRequest })>();
  let answering: typeof decision.value;
  const recovery = shallowRef<AiRequest>();
  const progress = ref('');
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
  // 距上次收到正文或候选的时间。等待期间只说还没有内容，不把连接或思考说成有效进展。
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
    if (answering && !recovery.value && !liveText.value) decision.value = answering;
    message.value = liveText.value && !progress.value ? '已停止，正文未完成。'
      : pending.value === 'patch' ? '已停止请求，原图已保留。' : '已停止请求。';
    void chat.value?.stop();
    active.abort();
    finish();
  }
  function clearQuestion() {
    decision.value = undefined;
  }
  function resetTurn() {
    clearQuestion();
    recovery.value = undefined;
    progress.value = '';
    failure.value = error.value = message.value = '';
    chat.value = undefined;
  }
  async function submit(input: AiRequest, choice?: number, retry = false) {
    const userInput = input.prompt;
    const previous = model.value;
    if (active || loading.value || !previous) return;
    const question = input.kind === 'create' && input.retained ? undefined : decision.value;
    if (choice !== undefined) {
      if (!question || question.options[choice] !== input.prompt || question.request.kind !== input.kind) return;
      if (question.kind === 'discussion') {
        input = { ...input, chatOnly: true };
      } else if (question.request.kind === 'create') {
        if (question.kind === 'replace') {
          if (choice !== 0) return clearQuestion();
          input = { ...question.request, command: 'replace', count: question.count, replacePending: false };
        } else {
          input = { ...question.request, command: 'choose-count', count: choice + 1 };
        }
      } else return;
    } else if (question?.kind === 'count' && question.request.kind === 'create' && input.kind === 'create') {
      input = { ...question.request, command: undefined, count: undefined,
        answer: input.prompt, messages: question.request.messages };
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
        source: input.kind === 'patch' ? (input.selection ? 'edit-region' : 'edit-icon') : input.command ?? 'chat',
        outcome: 'pending', elapsedMs: 0, http: 0, steps: [], outputs: [], retry,
        requests: [], checks: [], point: 'status',
        target: input.kind === 'create' ? input.count : undefined,
        kept: input.kind === 'create' ? input.retained?.length : undefined,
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
    const retained = input.kind === 'create' ? [...(input.retained ?? [])] : [];
    let target = 0;
    const rules = new Set<SvgRule>(input.kind === 'create' ? input.repairRules : undefined);
    failure.value = error.value = message.value = '';
    if (input.kind === 'create' && !input.retained) resetTurn();
    answering = question;
    const reasoningEffort = validEffort(effort.value);
    let request = input;
    function bindHistory(value: AiRequest, turns: number | undefined): AiRequest {
      return turns == null ? value : { ...value, ...(value.kind === 'create' ? { boundTurns: turns } : {}), messages: turns ? value.messages?.slice(-2 * turns) : undefined };
    }
    function bindTopic(value: AiRequest, context?: 'new' | 'latest' | 'continue' | 'refine', turns?: number): AiRequest {
      if (value.kind !== 'create' || !value.answer) return value;
      if (context === 'new') {
        const next = { ...value, prompt: value.answer, answer: undefined };
        // 换了画什么，但仍要参考前文定下的方案时保留对话，由 bindHistory 截取。
        return turns ? { ...next, boundTurns: undefined } : { ...next, messages: undefined, memory: undefined, boundTurns: 0 };
      }
      if (context === 'latest') return { ...value, prompt: value.answer, answer: undefined, boundTurns: undefined };
      const prompt = context === 'refine' ? value.prompt + '\n' + value.answer : value.prompt;
      return { ...value, prompt, answer: undefined };
    }
    function updateProgress() {
      if (!target || request.kind !== 'create') return;
      const missing = target - retained.length;
      progress.value = `已完成 ${retained.length}/${target}` + (missing ? `，还缺 ${missing} 枚` : '');
      recovery.value = missing ? { ...request, command: 'recover', replacePending: false, count: target, retained: [...retained],
        repairRules: rules.size ? [...rules].slice(0, 32) : undefined } : undefined;
    }
    try {
      const next = await aiApi.getStatus(signal);
      if (active !== token) return;
      update(next, previous);
      phase.value = '正在发送请求';
      const { kind, messages, prompt, ...body } = input;
      const path = input.kind === 'patch' ? (input.selection ? '/api/ai/edit-region' : '/api/ai/edit-icon')
        : input.command ? '/api/ai/generate' : '/api/ai/chat';
      if (log) log.point = 'submitted';
      const session = createAiChat(path, messages ?? [], trace, event => {
        if (active !== token) return;
        if (log) log.point = 'stream';
        if (event.type === 'debug-request') {
          if (log && logs.value.includes(log)) {
            if (!event.request.messages) submitted.value.delete(log.sequence);
            // 渠道拒绝额度后会调低重发，同一次调用只保留实际采用的请求。
            const same = log.requests.findIndex(item => item.call === event.request.call);
            if (same >= 0) log.requests[same] = event.request;
            else if (log.requests.length < 5) log.requests.push(event.request);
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
          if (log && logs.value.includes(log) && log.steps.length < 32) {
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
            if (!request.memory || event.drop > (request.messages?.length ?? 0) ||
                request.memory.through + event.drop / 2 !== event.memory.through) throw new Error('format');
            request = { ...request, memory: event.memory, messages: request.messages?.slice(event.drop) };
            break;
          case 'progress':
            if (event.writing) quiet = performance.now();
            phase.value = !event.writing ? waitingPhase() : target ? '正在接收候选' : '正在接收正文';
            break;
          case 'started':
            if (target || options || (event.target && (request.kind !== 'create' || request.chatOnly || request.replacePending ||
                (request.command && request.count !== event.target)))) throw new Error('format');
            target = event.target ?? 0;
            if (target) request = bindHistory(event.context === 'new' ? bindTopic(request, 'new', event.historyTurns) : request, event.historyTurns);
            quiet = performance.now();
            phase.value = target ? '正在生成候选' : '正在理解请求';
            updateProgress();
            record(stage, 'started', trace, counts);
            break;
          case 'rechecking':
            message.value = '首次判断夹带额外内容，已丢弃并重新判断一次。';
            phase.value = '正在重新判断';
            break;
          case 'connected': phase.value = '已连接，等待内容'; break;
          case 'activity': phase.value = '已收到响应，正在处理'; break;
          case 'candidates': quiet = performance.now(); phase.value = '正在接收候选'; break;
          case 'candidate':
            quiet = performance.now();
            phase.value = '正在接收候选';
            if (!target || retained.length >= target || retained.includes(event.candidate.svg)) return;
            retained.push(event.candidate.svg);
            counts.accepted++;
            updateProgress();
            break;
          case 'rejected':
            counts.rejected++;
            if (event.rule) rules.add(event.rule);
            updateProgress();
            break;
          case 'process':
            if (!since.has(event.process.id)) since.set(event.process.id, Date.now());
            break;
          case 'proposal':
            if (kind !== 'patch' || proposal || options || input.chatOnly) throw new Error('format');
            proposal = event;
            break;
          case 'decision':
            if (options || proposal || target || (event.decision.kind !== 'discussion' &&
              (request.kind !== 'create' || request.chatOnly ||
                (event.decision.kind === 'replace' && !request.replacePending)))) throw new Error('format');
            options = event.decision;
            break;
        }
        receive(event);
      });
      const sending = session.sendMessage({ role: 'user', parts: [{ type: 'text', text: prompt }] }, {
        body: { ...body, process: true, ...(log && logs.value.includes(log) ? { debug: true, debugOutput: true } : {}), modelKey: previous.key,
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
      if (done.mode === 'reply' && text.trim() && !proposal && !target && !counts.accepted && !counts.rejected) {
        if (options) {
          // 再次出现数量问题时冻结这一次的主题。原始历史只作上下文，不将旧答复当成新主题的数量。
          let bound = request;
          if (options.kind === 'count') bound = bindTopic(request, options.context, options.historyTurns);
          if (options.kind === 'replace' && options.context === 'new') bound = bindTopic(request, 'new', options.historyTurns);
          if (options.kind !== 'discussion') bound = bindHistory(bound, options.historyTurns);
          decision.value = { ...options, id: last!.id, request: bound };
        }
        onReply?.(text);
      } else if (done.mode === 'edit' && kind === 'patch' && proposal?.svg && !input.chatOnly) {
        propose(proposal.svg, proposal.summary);
      } else if (done.mode !== 'generate' || kind !== 'create' || !target || target !== retained.length) {
        throw new Error('format');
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
        : code === 'incomplete' && target && !retained.length ? '本轮尚未收到有效候选，可重试补齐。'
        : generationErrors[code];
      if (code === 'incomplete' && request.kind === 'create' && request.singleRecovery &&
          counts.accepted === 1 && retained.length < target) {
        error.value = '';
        message.value = '本次已补齐 1 枚，剩余缺项可继续逐枚补齐。';
      }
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
      if (target > 1 && !retained.length && recovery.value?.kind === 'create' &&
          ['idle_timeout', 'first_text_timeout', 'output_limit', 'empty_output', 'candidate_action'].includes(code)) {
        recovery.value = { ...recovery.value, singleRecovery: true };
      }
      if (log && !chat.value && !(e instanceof ApiError) && e instanceof Error) {
        if (e.message.startsWith('当前模型已停用')) log.cause = '模型已停用';
        if (e.message.startsWith('默认强度已变更')) log.cause = '默认强度已变更';
      }
      if (input.kind === 'patch') message.value = '原图已保留。';
      if (liveText.value && !target && code !== 'safety') message.value = '正文未完成，无法可靠续接，可重新生成回复。';
      if (question && !target && !liveText.value) decision.value = question;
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
    chat, blocks, takeBlocks, failure, pending, decision, clearQuestion, recovery, progress, phase, resetTurn, debug, logs, submitted, clearLogs,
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
