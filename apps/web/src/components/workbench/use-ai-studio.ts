import {
  AI_COMPARE_MAX, AI_PROMPT_MAX, createUlid, parseIconMentions,
  type AiCommitInput, type AiConversationIcon, type AiConversationMessage, type AiConversationSummary,
  type AiConversationSync, type AiMemory, type AiRegionSelection, type AiTurnInput,
} from '@rinova/shared';
import { computed, onScopeDispose, reactive, ref, shallowRef } from 'vue';
import { aiConversationsApi } from '../../api/ai-conversations';
import { ApiError } from '../../api/client';
import { useAuthStore } from '../../stores/auth';
import { savedBlocks } from './ai-timeline';
import { useAiRequest, type AiTurnBody } from './use-ai-request';
import { useIconTune } from './use-icon-tune';

const emptyMemory = (): AiMemory => ({ through: 0, pins: [] });
// 只在当前页面有效的选择。每段对话单独一份，切换时换新，不会带进别的对话。
const createView = () => ({
  focusId: undefined as string | undefined,
  compareIds: [] as string[],
  compareOpen: false,
  pickIds: [] as string[],
  style: '',
  referenceId: '',
  earlyOpen: false,
  // 停止或没有受理的那句话，可以找回继续改。
  recall: '',
});

function merge<T extends { id: string }>(current: readonly T[], changes: readonly T[] = []): T[] {
  const next = [...current];
  for (const change of changes) {
    const at = next.findIndex(item => item.id === change.id);
    if (at < 0) next.push(change);
    else next[at] = change;
  }
  return next;
}

// 对话内容以服务端为准，界面只保留临时选择和还没发出的输入。
export function useAiStudio(projectId: string) {
  const auth = useAuthStore();
  const storageKey = 'rinova:ai:conversation:' + JSON.stringify([auth.user?.id ?? '', projectId]);

  const list = ref<AiConversationSummary[]>([]);
  const listState = ref<'loading' | 'ready' | 'failed'>('loading');
  // 新对话先有编号，首条消息落库后才出现在列表里。
  const openId = ref(createUlid());
  const conversation = shallowRef<AiConversationSummary>();
  const messages = shallowRef<AiConversationMessage[]>([]);
  const icons = shallowRef<AiConversationIcon[]>([]);
  const memory = shallowRef(emptyMemory());
  const state = ref<'ready' | 'loading' | 'failed'>('ready');
  const view = ref(createView());
  const draft = ref('');
  const drafts = ref(new Map<string, string>());
  const restored = ref(false);
  const problem = ref<{ id: string; text: string }>();

  // 本页正在处理的对话。切到别的对话时它继续画，结果照常落库。
  const turnId = ref<string>();
  const outgoing = shallowRef<AiConversationMessage>();
  let delivered = false;
  let cancelled = false;
  const request = useAiRequest(event => {
    if (event.type !== 'sync') return;
    delivered = true;
    outgoing.value = undefined;
    apply(event);
  });

  const focused = computed(() => icons.value.find(icon => icon.id === view.value.focusId));
  const tuning = useIconTune({
    icon: () => focused.value,
    icons: () => icons.value,
    async save(iconId, tune) {
      const result = await aiConversationsApi.tune(projectId, openId.value, iconId, tune);
      apply(result.sync);
      return result.iconId;
    },
    moved(from, to) {
      if (view.value.focusId === from) view.value.focusId = to;
    },
  });

  const archived = computed(() => conversation.value?.status === 'archived');
  const working = computed(() => turnId.value === openId.value);
  const elsewhere = computed(() => (turnId.value && !working.value ? turnId.value : undefined));
  // 同一段对话正在别的页面处理，这里只跟着更新。
  const remote = computed(() => !working.value && !!conversation.value?.running);
  const ready = computed(() => !turnId.value && !remote.value && !archived.value && state.value === 'ready' &&
    !!request.model.value && !request.loading.value);
  const live = computed(() => (working.value ? request.blocks.value : []));
  const dirty = computed(() => !!turnId.value || !!draft.value.trim() || drafts.value.size > 0);

  function remember(id?: string) {
    try {
      if (id) sessionStorage.setItem(storageKey, id);
      else sessionStorage.removeItem(storageKey);
    } catch {
      // 存储不可用时，刷新后从对话列表重新选择。
    }
  }
  function upsert(summary: AiConversationSummary) {
    list.value = [summary, ...list.value.filter(item => item.id !== summary.id)]
      .sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id));
  }

  let reading = 0;
  let fetching = false;
  // 读取期间到达的变化在读取结果之后重放，避免较旧的内容盖掉新的。
  const queued: AiConversationSync[] = [];
  function apply(sync: AiConversationSync) {
    upsert(sync.conversation);
    if (sync.conversation.id !== openId.value) return;
    if (fetching) queued.push(sync);
    if (state.value !== 'loading') patch(sync);
  }
  function patch(sync: AiConversationSync) {
    if (!conversation.value) remember(sync.conversation.id);
    conversation.value = sync.conversation;
    messages.value = merge(messages.value, sync.messages);
    icons.value = merge(icons.value, sync.icons);
    if (sync.memory) memory.value = sync.memory;
    keepValid();
  }
  function keepValid() {
    const has = (id: string) => icons.value.some(icon => icon.id === id);
    const { focusId } = view.value;
    if (focusId && !has(focusId)) view.value.focusId = undefined;
    view.value.compareIds = view.value.compareIds.filter(has);
    view.value.pickIds = view.value.pickIds.filter(id => icons.value.some(icon => icon.id === id && !icon.committedIconId));
  }

  async function loadList() {
    if (!list.value.length) listState.value = 'loading';
    try {
      list.value = await aiConversationsApi.list(projectId);
      listState.value = 'ready';
    } catch {
      if (listState.value !== 'ready') listState.value = 'failed';
    }
  }

  // 本页在处理时读一次即可，之后由数据流更新。别的页面在处理时持续跟进，直到结束。
  async function read(id: string) {
    const token = ++reading;
    const current = () => token === reading && openId.value === id;
    for (let round = 0; current(); round++) {
      fetching = true;
      queued.length = 0;
      try {
        const detail = await aiConversationsApi.detail(projectId, id);
        if (!current()) return;
        fetching = false;
        state.value = 'ready';
        messages.value = [];
        icons.value = [];
        upsert(detail.conversation);
        patch(detail);
        for (const sync of queued.splice(0)) patch(sync);
      } catch (error) {
        if (!current()) return;
        fetching = false;
        if (missing(error)) {
          // 不是在这里删除的，没发出去的话带到新对话里。
          await forget(id, draft.value);
          problem.value = { id: openId.value, text: '这段对话不存在或已被删除，已回到新对话。' };
        } else if (state.value === 'loading') state.value = 'failed';
        return;
      }
      if (!conversation.value?.running || working.value) return;
      await new Promise(resolve => setTimeout(resolve, round < 5 ? 400 : 3000));
    }
  }

  async function show(id: string, summary?: AiConversationSummary) {
    // 刚松手的微调先存到原来的对话，再切换。
    await tuning.flush();
    if (draft.value.trim()) drafts.value.set(openId.value, draft.value);
    else drafts.value.delete(openId.value);
    reading++;
    fetching = false;
    openId.value = id;
    conversation.value = summary;
    messages.value = [];
    icons.value = [];
    memory.value = emptyMemory();
    view.value = createView();
    draft.value = drafts.value.get(id) ?? '';
    drafts.value.delete(id);
    tuning.reset();
    restored.value = false;
    problem.value = undefined;
    state.value = summary ? 'loading' : 'ready';
    remember(summary?.id);
  }
  async function open(id: string) {
    if (id === openId.value && state.value !== 'failed') return;
    const summary = list.value.find(item => item.id === id);
    if (!summary) return;
    await show(id, summary);
    await read(id);
  }
  // 当前就是还没开始的新对话时不再另开一段。
  async function create() {
    if (conversation.value || working.value) await show(createUlid());
  }
  // 对话已经不在，没存的微调随之放弃。
  async function forget(id: string, unsent = '') {
    list.value = list.value.filter(item => item.id !== id);
    drafts.value.delete(id);
    if (openId.value !== id) return;
    draft.value = '';
    tuning.reset();
    await show(createUlid());
    draft.value = unsent;
  }

  async function start() {
    void request.load();
    await loadList();
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(storageKey);
    } catch {
      // 读不到时从新对话开始。
    }
    if (!saved || conversation.value || turnId.value || draft.value) return;
    await open(saved);
    restored.value = openId.value === saved && messages.value.length > 0;
  }

  const missing = (error: unknown) => error instanceof ApiError && error.status === 404;
  async function setArchived(id: string, value: boolean) {
    const summary = await aiConversationsApi.setArchived(projectId, id, value).catch(async error => {
      if (missing(error)) await forget(id);
      throw error;
    });
    upsert(summary);
    if (openId.value !== id) return;
    if (value) await show(createUlid());
    else conversation.value = summary;
  }
  async function remove(id: string) {
    await aiConversationsApi.remove(projectId, id).catch(error => {
      // 已经在别处删除，结果相同。
      if (!missing(error)) throw error;
    });
    await forget(id);
  }

  function giveBack(id: string, text: string) {
    if (openId.value !== id) {
      if (!drafts.value.has(id)) drafts.value.set(id, text);
    } else if (!draft.value.trim()) draft.value = text;
    else view.value.recall = text;
  }
  async function run(prompt: string, typed: boolean, body: () => Partial<AiTurnBody>) {
    if (!ready.value) return;
    const id = openId.value;
    turnId.value = id;
    delivered = cancelled = false;
    problem.value = undefined;
    view.value.recall = '';
    outgoing.value = typed ? preview(prompt) : undefined;
    await tuning.flush();
    if (!cancelled) {
      await request.submit({ kind: 'turn', prompt, body: { projectId, conversationId: id, ...body() } as AiTurnBody });
    }
    await settle(id, prompt, typed);
  }
  async function settle(id: string, prompt: string, typed: boolean) {
    const blocks = savedBlocks(request.takeBlocks());
    turnId.value = undefined;
    outgoing.value = undefined;
    if (!delivered) {
      // 服务端没有受理，输入原样还给用户。
      if (typed) giveBack(id, prompt);
      const text = request.error.value;
      if (!cancelled && text) problem.value = { id, text };
      if (!cancelled && conversation.value && openId.value === id) await read(id);
      return;
    }
    if (cancelled && typed && openId.value === id) view.value.recall = prompt;
    // 停止或断线时收不到最后一次同步。先按已停止显示，再以库中的结果为准。
    const summary = list.value.find(item => item.id === id);
    if (!summary?.running) return;
    upsert({ ...summary, running: false });
    if (openId.value !== id) return;
    conversation.value = { ...summary, running: false };
    messages.value = messages.value.map(message => message.status !== 'running' ? message : {
      ...message, status: cancelled ? 'stopped' : 'failed', ...(cancelled ? {} : { error: 'interrupted' }),
      blocks: [...message.blocks ?? [], ...blocks],
    });
    await read(id);
  }
  function stop() {
    cancelled = true;
    request.stop();
  }

  // 当前关注和对比只说明用户正在看什么，不等于引用。
  function look() {
    const { focusId, compareIds } = view.value;
    return { ...(focusId ? { focusIconId: focusId } : {}), ...(compareIds.length ? { compareIconIds: [...compareIds] } : {}) };
  }
  function opening() {
    const style = view.value.style.trim();
    const { referenceId } = view.value;
    return messages.value.length ? {} : { ...(style ? { style } : {}), ...(referenceId ? { referenceIconId: referenceId } : {}) };
  }
  // 服务端确认之前先把这句话显示出来。
  function preview(prompt: string): AiConversationMessage {
    const refs = parseIconMentions(prompt).map(({ code, name }) => {
      const icon = icons.value.find(item => item.code === code);
      return { code, name: icon?.name ?? name, iconId: icon?.id ?? null };
    });
    return {
      id: 'outgoing', seq: (messages.value.at(-1)?.seq ?? 0) + 1, turn: (messages.value.at(-1)?.turn ?? 0) + 1,
      role: 'user', status: 'done', content: prompt, createdAt: Date.now(), refs,
    };
  }
  // 不传内容时发送输入栏里的话，传入的是起手示例。
  function send(text?: string) {
    const prompt = (text ?? draft.value).trim();
    if (!prompt || prompt.length > AI_PROMPT_MAX || !ready.value) return;
    if (text === undefined) draft.value = '';
    const first = opening();
    return run(prompt, true, () => ({ prompt, ...first, ...look() }));
  }
  // 点选的答复由服务端写成一句话，这里的说明只用于诊断记录。
  function answer(value: NonNullable<AiTurnInput['answer']>) {
    const label = value.kind === 'count' ? value.count + ' 个' : value.kind === 'option' ? value.option
      : '#' + (icons.value.find(icon => icon.id === value.iconId)?.code ?? '');
    return run(label, false, () => ({ answer: value, ...look() }));
  }
  // 按原要求补齐或重试，结果写回原来的回复。
  function resume(messageId: string) {
    const turn = messages.value.find(message => message.id === messageId)?.turn;
    const asked = messages.value.find(message => message.role === 'user' && message.turn === turn);
    return run(asked?.content ?? '', false, () => ({ resume: messageId }));
  }
  function refine(iconId: string, selection: AiRegionSelection, prompt: string) {
    return run(prompt, false, () => ({ prompt, iconId, selection }));
  }

  function toggleCompare(id: string): boolean {
    const { compareIds } = view.value;
    if (compareIds.includes(id)) {
      view.value.compareIds = compareIds.filter(item => item !== id);
      return true;
    }
    if (compareIds.length >= AI_COMPARE_MAX) return false;
    view.value.compareIds = [...compareIds, id];
    return true;
  }
  function togglePick(id: string) {
    const { pickIds } = view.value;
    view.value.pickIds = pickIds.includes(id) ? pickIds.filter(item => item !== id) : [...pickIds, id];
    keepValid();
  }
  async function commit(input: AiCommitInput) {
    const { results, sync } = await aiConversationsApi.commit(projectId, openId.value, input);
    apply(sync);
    return results;
  }
  function discard() {
    stop();
    draft.value = '';
    drafts.value.clear();
  }
  onScopeDispose(() => { reading++; });

  // 整体作为一个对象交给各个面板，读写时不必逐个解包。
  return reactive({
    request, tuning,
    list, listState, loadList,
    openId, turnId, conversation, messages, icons, memory, state, view, draft, restored, problem, outgoing,
    focused, archived, working, elsewhere, remote, ready, live, dirty,
    start, open, create, reload: () => read(openId.value), setArchived, remove,
    send, answer, resume, refine, stop, toggleCompare, togglePick, commit, discard,
  });
}
export type AiStudio = ReturnType<typeof useAiStudio>;
