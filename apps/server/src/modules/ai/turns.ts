import {
  conversationHistory,
  conversationTitle,
  ERROR_CODES,
  iconMention,
  parseIconMentions,
  quantityQuestion,
  type AiConversationIcon,
  type AiConversationMessage,
  type AiGenerationError,
  type AiGenerationEvent,
  type AiMessageBlock,
  type AiMessageDecision,
  type AiRefineInput,
  type AiTurnInput,
  type AuthUser,
  type SvgRule,
} from '@rinova/shared';
import type { GenerationMetrics } from '../../diagnostics.js';
import { AppError } from '../../errors.js';
import type {
  ConversationsService, ConversationState, ConversationTarget, MessagePayload, NewIcon, StoredMessage, TurnRequest,
} from './conversations.js';
import type { ActionScene } from './model-action.js';
import { closeProcess, createProcessLog } from './process.js';
import { AiStreamInterrupted } from './provider.js';
import { generationErrorCode, type AiService, type AiTurn } from './service.js';

export interface TurnRunnerDeps {
  aiService: AiService;
  conversations: ConversationsService;
}
export interface TurnOutcome {
  mode: 'generate' | 'edit' | 'reply';
  missingCount?: number;
  rejectedCount: number;
}
interface Reply { text: string; decision?: AiMessageDecision }
interface Draft {
  user?: { content: string; payload: MessagePayload };
  request: TurnRequest;
  // 不需要模型就能给出的答复。
  reply?: Reply;
  answered?: { id: string; payload: MessagePayload };
  lock?: string[];
  resumed?: StoredMessage;
}
interface Run {
  target: ConversationTarget;
  turn: number;
  assistantId: string;
  state: ConversationState;
  model: AiTurn;
  payload: MessagePayload;
  resumed?: StoredMessage;
  source?: AiConversationIcon;
  emit(event: AiGenerationEvent): void;
  save(): void;
}
type Turn = { signal: AbortSignal; emit: (event: AiGenerationEvent) => void; metrics: GenerationMetrics };

const expired = () => new AppError(409, ERROR_CODES.AI_QUESTION_EXPIRED, '对话已有新的进展，请按最新内容继续');
const unique = (ids: readonly string[]) => [...new Set(ids)];
const isMade = (icon: AiConversationIcon) => icon.kind !== 'tuned';
const shown = ({ payload: { request: _, ...payload }, ...message }: StoredMessage): AiConversationMessage => ({ ...message, ...payload });

const lastReply = (messages: readonly StoredMessage[]) => messages.filter((message) => message.role === 'assistant').at(-1);

// 单枚都难以完成的失败，补缺时改为逐枚请求。
const heavyFailures: AiGenerationError[] = ['idle_timeout', 'first_text_timeout', 'output_limit', 'empty_output', 'candidate_action'];

// 正文与过程记录按实际先后交错保存。代码块没有写完时不拆开，否则两段都无法正常显示。
function createRecorder(prior: readonly AiMessageBlock[]) {
  const blocks = [...prior];
  const places = new Map<string, number>();
  let text = '';
  let at = -1;
  return {
    blocks,
    record(event: AiGenerationEvent) {
      if (event.type === 'reply' && event.text !== text) {
        if (at < 0) at = blocks.push({ type: 'text', text: '' }) - 1;
        const block = blocks[at] as Extract<AiMessageBlock, { type: 'text' }>;
        blocks[at] = { type: 'text', text: block.text + event.text.slice(text.length) };
        text = event.text;
      } else if (event.type === 'process') {
        const place = places.get(event.process.id);
        if (place !== undefined) blocks[place] = { type: 'process', process: event.process };
        else {
          places.set(event.process.id, blocks.push({ type: 'process', process: event.process }) - 1);
          if ((text.match(/^\s*(?:```|~~~)/gm)?.length ?? 0) % 2 === 0) at = -1;
        }
      }
    },
  };
}

function readRefs(icons: readonly AiConversationIcon[], text: string) {
  const refs = new Map<string, NonNullable<MessagePayload['refs']>[number]>();
  for (const { code, name } of parseIconMentions(text)) {
    const icon = icons.find((item) => item.code === code);
    refs.set(code, { code, name: icon?.name ?? name, iconId: icon?.id ?? null });
  }
  const list = [...refs.values()];
  return {
    refs: list.length ? list : undefined,
    found: list.flatMap((ref) => ref.iconId ?? []),
    missing: list.flatMap((ref) => (ref.iconId ? [] : ['#' + ref.code])),
  };
}

function askCount(request: TurnRequest, asked?: number): Reply {
  return {
    text: quantityQuestion(asked).reply,
    decision: { kind: 'count', requirement: request.prompt, ...(asked && asked > 4 ? { asked } : {}) },
  };
}
function askTarget(request: TurnRequest, targets: string[]): Reply {
  return {
    text: '要改哪一张？点选其中一张，或输入 @ 指明。',
    decision: { kind: 'source', requirement: request.prompt, targets, ...(request.count ? { count: request.count } : {}) },
  };
}

// 把提问的答复并回原要求。换了主题就以答复为准，补充要求就接在原要求后面，只报数量时原要求不变。
function bind(request: TurnRequest, context: string | undefined, turns: number | undefined, turn: number): TurnRequest {
  const { answer, answerRefs = [], question: _, ...rest } = request;
  const next: TurnRequest = answer === undefined ? rest
    : context === 'new' ? { ...rest, prompt: answer, refs: answerRefs, before: turn, turns: undefined }
    : { ...rest, prompt: context === 'refine' ? rest.prompt + '\n' + answer : rest.prompt, refs: unique([...(rest.refs ?? []), ...answerRefs]) };
  return turns === undefined ? next : { ...next, turns };
}

export function createTurnRunner({ aiService, conversations }: TurnRunnerDeps) {
  // 先决定这次发送要做什么，再落库。参数有误或对话已有新进展时直接拒绝，不留下空的轮次。
  function plan(state: ConversationState | undefined, input: AiTurnInput, turn: number): Draft {
    const messages = state?.messages ?? [];
    const icons = state?.icons ?? [];
    const known = (ids: readonly string[]) => ids.filter((id) => icons.some((icon) => icon.id === id));
    const look = {
      focus: known(input.focusIconId ? [input.focusIconId] : [])[0],
      compare: known(input.compareIconIds ?? []),
    };
    const last = lastReply(messages);

    if (input.resume) {
      const resumed = messages.find((message) => message.id === input.resume && message.role === 'assistant');
      const { request, target } = resumed?.payload ?? {};
      const made = icons.filter((icon) => icon.messageId === input.resume && isMade(icon)).length;
      if (!resumed || !request || resumed.status === 'done' || (target ? made >= target : resumed !== last)) throw expired();
      return { request, resumed };
    }

    // 只有最后一条回复中的提问还能回答。
    const open = last?.payload.decision && !last.payload.decision.answer ? last : undefined;
    const { decision, request: asking } = open?.payload ?? {};
    const close = (label: string) => open && { id: open.id, payload: { ...open.payload, decision: { ...decision!, answer: label } } };
    const say = (content: string) => ({ content, payload: { refs: readRefs(icons, content).refs } });

    if (input.answer) {
      const { answer } = input;
      const kind = { count: 'count', source: 'source', option: 'discussion' }[answer.kind];
      if (!open || !decision || !asking || open.id !== answer.messageId || decision.kind !== kind) throw expired();
      if (answer.kind === 'count') {
        return {
          user: say('先画 ' + answer.count + ' 个：' + asking.prompt),
          request: { ...asking, count: answer.count },
          answered: close('已确认 · ' + (decision.asked ? '已改为 ' : '已选 ') + answer.count + ' 个'),
        };
      }
      if (answer.kind === 'source') {
        const icon = decision.targets?.includes(answer.iconId) ? icons.find((item) => item.id === answer.iconId) : undefined;
        if (!icon) throw expired();
        const request = { ...asking, source: icon.id };
        return {
          user: say('改 ' + iconMention(icon) + ' 这张，按「' + asking.prompt + '」' + (request.count ? '出 ' + request.count + ' 个' : '来画')),
          request,
          reply: request.count ? undefined : askCount(request),
          answered: close('已确认 · 已指定 #' + icon.code + (icon.note ? '（' + icon.note + '）' : '')),
          lock: [icon.id],
        };
      }
      if (!decision.options?.includes(answer.option)) throw expired();
      return {
        user: say(answer.option),
        request: { prompt: answer.option, before: turn, chatOnly: true, ...look },
        answered: close('已确认 · ' + answer.option),
      };
    }

    const text = input.prompt!;
    const { refs, found, missing } = readRefs(icons, text);
    // 第一次出图之前，开头选的风格和参考图标一直有效。
    const opening = icons.length ? undefined
      : messages.filter(({ payload }) => payload.request?.style || payload.request?.reference).at(-1)?.payload.request;
    const reference = input.referenceIconId ? aiService.referenceIcon(input.projectId, input.referenceIconId) : undefined;
    const pending = decision && decision.kind !== 'discussion' ? asking : undefined;
    const request: TurnRequest = pending
      ? { ...pending, ...look, answer: text, answerRefs: found, question: { kind: decision!.kind as 'count', targets: decision!.targets } }
      : { prompt: text, refs: found, before: turn, style: input.style || opening?.style, reference: reference ?? opening?.reference, ...look };
    const draft: Draft = {
      user: { content: text, payload: {
        refs, ...(input.style ? { style: input.style } : {}),
        ...(reference ? { reference: { id: reference.id, name: reference.name } } : {}),
      } },
      request,
      answered: close('已在对话中回复'),
      lock: found,
    };
    // 引用的图读不到时不找别的图代替，保留原要求等用户重新指明。
    if (missing.length) return { ...draft, request: pending ?? request, reply: {
      text: missing.join('、') + ' 暂时无法读取，未用其他图标替代。请重新 @ 选择，或直接描述新需求。',
      decision: { kind: 'missing', missing, requirement: (pending ?? request).prompt },
    } };
    return draft;
  }

  function finishWith(run: Run, request: TurnRequest, { text, decision }: Reply): TurnOutcome {
    Object.assign(run.payload, { request, decision });
    run.emit({ type: 'reply', text });
    return { mode: 'reply', rejectedCount: 0 };
  }

  async function execute(run: Run, request: TurnRequest, turn: Turn): Promise<TurnOutcome> {
    const { state, model } = run;
    const { icons } = state;
    const history = (range: { after?: number; before: number }) => conversationHistory(state.messages.map(shown), icons, range);
    const scene = (refs: string[] | undefined): ActionScene => ({
      icons, refs, focus: request.focus, compare: request.compare, source: request.source,
    });
    if (request.selection) return refine(run, request, history({ after: state.memory.through, before: request.before }), turn);

    // 上次在问改哪一张，用户用文字回答。
    if (request.answer !== undefined && request.question && request.question.kind !== 'count') {
      const { answer, question } = request;
      const result = await model.locate(scene(request.answerRefs), {
        prompt: request.prompt, targets: question.targets ?? [], count: request.count, countUnchecked: question.kind === 'missing',
      }, answer);
      if (result.relation === 'new') {
        const { style, reference, focus, compare, answerRefs: refs } = request;
        request = { prompt: answer, refs, before: run.turn, style, reference, focus, compare };
      } else {
        request = bind(request, result.relation, undefined, run.turn);
        if ('targets' in result) return finishWith(run, request, askTarget(request, result.targets));
        request = { ...request, source: result.source, count: result.count };
        if (!request.count) return finishWith(run, request, askCount(request, result.asked));
      }
    }

    if (request.count === undefined || request.source === undefined) {
      const result = await model.decide({
        prompt: request.prompt, answer: request.answer, chatOnly: request.chatOnly, boundTurns: request.turns,
        memory: state.memory, messages: history({ after: state.memory.through, before: request.before }),
        scene: icons.length ? scene(request.answer === undefined ? request.refs : request.answerRefs) : undefined,
      });
      if (result.action === 'reply') {
        const { decision } = result;
        if (decision?.kind !== 'count') return finishWith(run, request, { text: result.reply, decision });
        const next = { ...bind(request, decision.context, decision.historyTurns, run.turn), source: result.source ?? null };
        return finishWith(run, next, { text: result.reply, decision: askCount(next, result.asked).decision });
      }
      if (result.action === 'locate') {
        const next = { ...bind(request, result.context, result.historyTurns, run.turn), source: undefined, count: result.count };
        return finishWith(run, next, askTarget(next, result.targets));
      }
      if (result.action !== 'generate') throw new AiStreamInterrupted('format');
      request = {
        ...(result.context === 'new' ? bind(request, 'new', result.historyTurns, run.turn)
          : { ...request, question: undefined, turns: result.historyTurns ?? request.turns }),
        count: result.count, source: result.source ?? null,
      };
    }
    return draw(run, request, history({ before: request.before }));
  }

  async function draw(run: Run, request: TurnRequest, messages: ReturnType<typeof conversationHistory>): Promise<TurnOutcome> {
    const { icons, memory } = run.state;
    const source = icons.find((icon) => icon.id === request.source);
    const refs = unique([...(request.refs ?? []), ...(request.answerRefs ?? [])]).filter((id) => id !== source?.id);
    // 上次已经开始画的才算补缺，合格的图保留并参与去重。
    const retained = run.resumed?.payload.target
      ? icons.filter((icon) => icon.messageId === run.assistantId && isMade(icon)).map((icon) => icon.svg) : undefined;
    run.source = source;
    Object.assign(run.payload, { request, target: request.count, ...(source ? { sourceId: source.id } : {}) });
    if (source) conversations.lockIcons(run.target.id, [source.id]);
    run.save();
    const result = await run.model.draw({
      prompt: request.prompt, answer: request.answer, target: request.count!, historyTurns: request.turns, memory, messages,
      style: request.style, referenceSvg: request.reference?.svg, source,
      references: refs.flatMap((id) => icons.find((icon) => icon.id === id) ?? []),
      retained, repairRules: request.rules, single: request.single,
    });
    return { mode: 'generate', missingCount: result.missingCount, rejectedCount: result.rejectedCount };
  }

  async function refine(run: Run, request: TurnRequest, messages: ReturnType<typeof conversationHistory>, { signal, metrics }: Turn): Promise<TurnOutcome> {
    const source = run.state.icons.find((icon) => icon.id === request.source)!;
    run.source = source;
    Object.assign(run.payload, { request, target: 1, sourceId: source.id });
    run.save();
    const result = await aiService.editRegion({
      ...run.model.choice, svg: source.svg, selection: request.selection!, prompt: request.prompt, memory: run.state.memory, messages,
    }, signal, run.emit, metrics);
    if (result.mode !== 'reply') return { mode: 'edit', rejectedCount: 0 };
    // 模型只回答了问题，没有改图，这一轮就不算有缺额。
    delete run.payload.target;
    delete run.payload.sourceId;
    run.payload.decision = result.decision?.kind === 'discussion' ? result.decision : undefined;
    return { mode: 'reply', rejectedCount: 0 };
  }

  async function perform(actor: AuthUser, input: AiTurnInput | AiRefineInput, turn: Turn,
    prepare: (state: ConversationState | undefined, turn: number) => Draft): Promise<TurnOutcome> {
    const { signal, metrics } = turn;
    const target: ConversationTarget = { projectId: input.projectId, ownerId: actor.id, id: input.conversationId };
    let receive = turn.emit;
    // 模型不可用时在落库前就拒绝，输入留给用户继续编辑。
    const model = aiService.openTurn(input, signal, (event) => receive(event), metrics);
    await conversations.settle(target.id);
    signal.throwIfAborted();
    const release = conversations.claim(target.id, signal);
    try {
      const state = conversations.load(target);
      const number = (state?.messages.at(-1)?.turn ?? 0) + 1;
      const draft = prepare(state, number);
      const prior = draft.resumed?.payload.blocks ?? [];
      const { error: _error, rejected: _rejected, decision: _decision, ...kept } = draft.resumed?.payload ?? {};
      const payload: MessagePayload = { ...kept, request: draft.request };
      const { userId, assistantId } = conversations.begin(target, {
        title: conversationTitle(draft.request.prompt), turn: number, user: draft.user, assistant: payload,
        assistantId: draft.resumed?.id, answered: draft.answered, lock: draft.lock,
      });
      const recorder = createRecorder(prior);
      const rules = new Set<SvgRule>(draft.request.rules);
      let made = 0;
      const publish = (change: { messages?: string[]; icons?: string[]; memory?: boolean } = {}) =>
        turn.emit({ type: 'sync', ...conversations.sync(target.id, { ...change, messages: [...(change.messages ?? []), assistantId] }) });
      const run: Run = {
        target, turn: draft.resumed?.turn ?? number, assistantId, state: state ?? { messages: [], icons: [], memory: { through: 0, pins: [] } },
        model, payload, resumed: draft.resumed,
        // 进行中只保存已知的目标和来源。过程与正文由数据流展示，结束时一次写入。
        save() {
          conversations.saveMessage(assistantId, 'running', { ...payload, blocks: prior.length ? prior : undefined });
          publish();
        },
        emit(event) {
          switch (event.type) {
            case 'candidate': {
              const { name, feature, suggestedSlug, svg } = event.candidate;
              return add({ kind: run.source ? 'derived' : 'original', name, slug: suggestedSlug, note: feature, svg });
            }
            case 'proposal':
              return add({ kind: 'refined', name: run.source!.name, slug: run.source!.slug, note: event.summary.slice(0, 40), svg: event.svg });
            case 'rejected':
              payload.rejected = (payload.rejected ?? 0) + 1;
              if (event.rule) rules.add(event.rule);
              return run.save();
            case 'memory':
              conversations.saveMemory(target.id, event.memory);
              return publish({ memory: true });
            // 提问随回复一起落库，由 sync 送达。
            case 'decision':
              return;
            default:
              turn.emit(event);
              recorder.record(event);
          }
        },
      };
      // 合格一枚保存一枚，之后停止、断线或失败都不会丢。
      function add(icon: Omit<NewIcon, 'messageId'>) {
        const topic = run.source?.topic || conversationTitle(payload.request!.prompt);
        const id = conversations.addIcon(target.id, { messageId: assistantId, parentId: run.source?.id, topic, ...icon });
        made++;
        publish({ icons: [id] });
      }
      function finish(status: AiConversationMessage['status'], error?: AiGenerationError) {
        const request = payload.request!;
        const own = made + run.state.icons.filter((icon) => icon.messageId === assistantId && isMade(icon)).length;
        if (error && !own && (payload.target ?? 0) > 1 && heavyFailures.includes(error)) request.single = true;
        if (rules.size) request.rules = [...rules].slice(0, 32);
        conversations.saveMessage(assistantId, status, {
          ...payload, blocks: recorder.blocks.length ? recorder.blocks : undefined, ...(error ? { error } : {}),
        });
        conversations.touch(target.id);
        // 结果已经写完，先释放占用，最后一次同步才会标明已结束。
        release();
        publish();
      }

      receive = run.emit;
      metrics.process = createProcessLog((process) => run.emit({ type: 'process', process }),
        prior.filter((block) => block.type === 'process').length);
      publish({ messages: [...(draft.answered ? [draft.answered.id] : []), ...(userId ? [userId] : [])], icons: draft.lock });
      try {
        const outcome = draft.reply ? finishWith(run, draft.request, draft.reply) : await execute(run, draft.request, turn);
        if (outcome.missingCount) finish('failed', 'incomplete');
        else finish('done');
        return outcome;
      } catch (error) {
        closeProcess(metrics, signal.aborted ? undefined : error);
        if (signal.aborted) finish('stopped');
        else finish('failed', generationErrorCode(error));
        throw error;
      }
    } finally {
      release();
    }
  }

  return {
    send(actor: AuthUser, input: AiTurnInput, turn: Turn): Promise<TurnOutcome> {
      return perform(actor, input, turn, (state, number) => {
        if (!state && !input.prompt) throw new AppError(404, ERROR_CODES.AI_CONVERSATION_NOT_FOUND, '对话不存在或已被删除');
        return plan(state, input, number);
      });
    },
    // 只改框选范围内的图形，结果另存为精修版本，来源保持不变。
    refine(actor: AuthUser, input: AiRefineInput, turn: Turn): Promise<TurnOutcome> {
      return perform(actor, input, turn, (state, number) => {
        const source = state?.icons.find((icon) => icon.id === input.iconId);
        if (!source) throw new AppError(404, ERROR_CODES.ICON_NOT_FOUND, '图标不在当前对话中，请刷新后重试');
        const last = lastReply(state!.messages);
        const decision = last?.payload.decision;
        return {
          user: { content: input.prompt, payload: {
            refs: [{ code: source.code, name: source.name, iconId: source.id }], region: input.selection,
          } },
          request: { prompt: input.prompt, refs: [source.id], source: source.id, count: 1, selection: input.selection, before: number },
          answered: decision && !decision.answer
            ? { id: last!.id, payload: { ...last!.payload, decision: { ...decision, answer: '已在对话中回复' } } } : undefined,
          lock: [source.id],
        };
      });
    },
  };
}
export type TurnRunner = ReturnType<typeof createTurnRunner>;
