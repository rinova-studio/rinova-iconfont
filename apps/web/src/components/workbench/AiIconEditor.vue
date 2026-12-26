<script setup lang="ts">
import {
  DEFAULT_TRANSFORM,
  canvasPrompt,
  outputReserve,
  type AiRegionSelection,
  type IconItem,
  type IconTransform,
  type SlugHistoryInfo,
} from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { contextMeter, estimateContext, contextStore, recentMessages, type ConversationContext } from './ai-context';
import AiDebugPanel from './AiDebugPanel.vue';
import { useRouter } from 'vue-router';
import { availableSlug, exitCandidateMulti, pickCandidate } from './ai-selection';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { aiApi } from '../../api/ai';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { isMulticolorAiSvg } from '../../utils/svg';
import { hasActivePopperLayer, shouldCloseOverlayOnEscape } from '../base/escape-guard';
import AppIcon from '../base/AppIcon.vue';
import BrandPlateIllustration from '../base/BrandPlateIllustration.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RSelect from '../base/RSelect.vue';
import RSlider from '../base/RSlider.vue';
import AiModelPicker from '../AiModelPicker.vue';
import AiEditorConversation from './AiEditorConversation.vue';
import AiGlyph from './AiGlyph.vue';
import {
  ICON_DISPLAY_NAME_MAX_LENGTH,
  ICON_SLUG_MAX_LENGTH,
  buildIndependentRenamePayload,
  isDisplayNameChanged,
  isIconSlugChanged,
  normalizeIconDisplayName,
  normalizeIconSlug,
  resolveCommitDisplayName,
  resolveIconDisplayName,
  validateIconSlugEdit,
} from './icon-rename';
import { effortOptions, validEffort } from './reasoning-effort';
import {
  appendChatTurn,
  buildConversationMessages,
  previewEdit,
  resolvePreview,
  versionFeature,
  recoveryPrompt,
  composeMessage,
  type EditPreview,
  restoreVersion,
  commit,
  render,
  same,
  travel,
  workspace,
  type ChatTurn,
  type Snapshot,
  type Workspace,
} from './ai-canvas';
import { useAiRequest, type AiRequest } from './use-ai-request';

const props = defineProps<{
  projectId: string;
  icons: IconItem[];
  icon?: IconItem | null;
  manual: boolean;
  visible: boolean;
  projectName?: string;
  groupId?: string;
  locked: boolean;
}>();
const emit = defineEmits<{ refresh: []; saved: []; adjust: []; close: [] }>();
const router = useRouter(),
  auth = useAuthStore(),
  toast = useToastStore();
const name = ref(props.icon?.displayName ?? '');
const slug = ref(props.icon?.slug ?? '');
const slugInputRef = ref<HTMLInputElement | null>(null);
const slugServerError = ref('');
const slugHistoryReuse = ref<SlugHistoryInfo | null>(null);
const confirmHistoryReuse = ref(false);
const retainedConcept = ref('');
const sessionTurns = ref<ChatTurn[]>([]),
  pendingBatchTurns = ref<ChatTurn[]>([]);
const activePrompt = ref(''),
  activeChoice = ref(false),
  liveReply = ref(''),
  createdInTurn = ref(false);
const visiblePreTurns = computed(() =>
  previous.value ? pendingBatchTurns.value : sessionTurns.value,
);
const description = ref(''),
  style = ref(''),
  reference = ref('');
const inset = ref(0),
  canvas = ref<HTMLElement>();
const failedPrompt = ref(''),
  compareId = ref<number>();
const concept = ref(''),
  proposal = ref<EditPreview>(),
  previous = ref(false);
const items = ref<Workspace[]>([]);
const index = ref(0);
const recovering = ref(false);
let savedBatch: { recovery?: AiRequest; progress: string } | undefined;
const contextFor = contextStore();
let requestContext: ConversationContext | undefined;
let turnStart = 0;
const partial = ref<ChatTurn>();
const multi = ref(false);
const chosen = ref<number[]>([]);
const added = ref(new Set<string>());
const uncertain = ref(false);
const historyWarnings = ref(new Map<string, string>());
const mobileTab = ref<'canvas' | 'talk'>(props.icon ? 'canvas' : 'talk');
function resetSelection() {
  historyWarnings.value.clear();
  multi.value = false;
  chosen.value = [];
}
function toggleMultiMode() {
  if (!multi.value) {
    multi.value = true;
    if (!chosen.value.length && items.value[index.value] && !added.value.has(candidates.value[index.value]!)) {
      chosen.value = [index.value];
    }
    return;
  }
  multi.value = false;
  const currentSvg = candidates.value[index.value];
  chosen.value = exitCandidateMulti(
    index.value,
    items.value.length,
    Boolean(currentSvg && added.value.has(currentSvg)),
  );
}
const active = computed(() => items.value[index.value]);
const editing = computed(() => !!props.icon);
const region = ref(false),
  selection = ref<AiRegionSelection>();
const grid = ref(true),
  dark = ref(false),
  focus = ref(false),
  original = ref(false);
const size = ref(20),
  expanded = ref(false),
  sizes = [16, 20, 24, 32];
const saving = ref(false),
  saveError = ref('');
const pad = ref<HTMLElement>();
const drag = ref<{ x: number; y: number; id: number; start: Snapshot }>();
const {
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
  debug, logs, submitted, clearLogs,
  blocks, takeBlocks, failure,
  pending: pendingRequest, decision, clearQuestion, recovery, progress, phase, resetTurn,
  stop,
  cancel,
} = useAiRequest(
  (event) => {
    if (event.type === 'memory' && requestContext) requestContext.memory = event.memory;
    if (event.type === 'concept' && !recovering.value) concept.value = event.text;
    if (event.type === 'reply') {
      liveReply.value = event.text;
      if (createdInTurn.value) {
        for (const w of items.value.slice(turnStart)) {
          if (w.versions[0]) w.versions[0].reply = event.text;
        }
      }
      return;
    }
    if (event.type === 'done') {
      if (createdInTurn.value) {
        activePrompt.value = '';
        liveReply.value = '';
      }
      return;
    }
    if (event.type !== 'candidate') return;
    if (recovering.value && items.value.length && !previous.value) {
      createdInTurn.value = true;
    }
    if (!createdInTurn.value || previous.value || !items.value.length) {
      createdInTurn.value = true;
      if (previous.value) {
        savedBatch = undefined;
        sessionTurns.value = [...pendingBatchTurns.value];
        pendingBatchTurns.value = [];
      }
      resetSelection();
      items.value = [];
      index.value = 0;
      previous.value = false;
      original.value = false;
      selection.value = undefined;
    }
    items.value.push(
      workspace(
        event.candidate,
        DEFAULT_TRANSFORM,
        activePrompt.value || description.value.trim(),
        { reply: liveReply.value, blocks: blocks.value, choice: activeChoice.value },
      ),
    );
    contextFor(items.value.at(-1)!, requestContext);
    if (items.value.length === 1) {
      // 首枚候选出现后输入框改绑到该候选，保留等待期间新输入的内容。
      items.value[0]!.draft = description.value;
      description.value = '';
      chosen.value = [0];
      mobileTab.value = 'canvas';
    }
  },
  (svg, text) => {
    if (!subject.value) return;
    proposal.value = previewEdit(subject.value, svg, activePrompt.value, text,
      { reply: liveReply.value, blocks: takeBlocks(), choice: activeChoice.value }, proposal.value);
    activePrompt.value = liveReply.value = '';
    mobileTab.value = 'canvas';
    showCanvas();
    original.value = false;
  },
  (reply) => {
    const prompt = activePrompt.value || draft.value.trim();
    const turn = { prompt, reply, blocks: takeBlocks(), choice: activeChoice.value || undefined };
    if (partial.value?.prompt === prompt) {
      Object.assign(partial.value, turn, { incomplete: false, outcome: undefined });
    } else if (subject.value) {
      appendChatTurn(subject.value, turn);
    } else {
      const list = visiblePreTurns.value;
      list.push({ id: `turn-${list.length + 1}-${Date.now()}`, kind: 'chat', ...turn });
    }
    activePrompt.value = '';
    liveReply.value = '';
    createdInTurn.value = false;
  },
);
function createdTurns() {
  return items.value.slice(turnStart).flatMap(w => w.versions[0] ?? []);
}
watch(blocks, value => {
  if (createdInTurn.value) for (const turn of createdTurns()) turn.blocks = value;
});
// 没有生效的提问留在对话里，改写输入后仍能看到是哪句话没成功。没有正文时不进入后续上下文。
function keepUnfinished() {
  const prompt = activePrompt.value;
  const reply = liveReply.value;
  const turn: ChatTurn = {
    id: (reply ? 'partial-' : 'failed-') + Date.now(), kind: 'chat', prompt, reply, blocks: takeBlocks(),
    outcome: failure.value ? 'failed' : 'stopped',
    ...(activeChoice.value ? { choice: true } : {}), ...(reply ? { incomplete: true } : {}),
  };
  if (partial.value?.prompt === prompt) {
    // 重新生成又没收到正文时，保留上次已有的部分。
    if (reply) Object.assign(partial.value, turn, { id: partial.value.id });
    return;
  }
  dropFailed(prompt);
  if (subject.value) subject.value.entries.push(turn);
  else visiblePreTurns.value.push(turn);
  if (reply && !recovering.value) partial.value = turn;
}
// 同一句话连续重试只留最近一次。
function dropFailed(prompt: string) {
  const list = subject.value ? subject.value.entries : visiblePreTurns.value;
  const last = list.at(-1);
  if (last?.kind === 'chat' && last.outcome && !last.reply && last.prompt === prompt) list.pop();
}
watch(pendingRequest, (isRunning) => {
  if (isRunning) return;
  if (createdInTurn.value) {
    const settled = takeBlocks();
    for (const turn of createdTurns()) turn.blocks = settled;
  } else if (activePrompt.value) {
    if (!recovering.value && (!recovery.value || subject.value)) {
      failedPrompt.value = activePrompt.value;
      if (!draft.value) draft.value = failedPrompt.value;
    }
    keepUnfinished();
  }
  if (failure.value === 'context_limit') conversation.value?.showContext();
  recovering.value = false;
  createdInTurn.value = false;
  activePrompt.value = '';
  liveReply.value = '';
});
const referenceOptions = computed(() => [
  { value: '', label: '无参考' },
  ...props.icons.map((i) => ({ value: i.id, label: (i.displayName || i.slug) + ' · ' + i.slug })),
]);
function initialize() {
  requestContext = undefined;
  debug.value = false;
  resetTurn();
  failedPrompt.value = '';
  recovering.value = false;
  retainedConcept.value = '';
  added.value.clear();
  savedBatch = undefined;
  partial.value = undefined;
  resetSelection();
  const i = props.icon;
  name.value = i?.displayName ?? '';
  slug.value = i?.slug ?? '';
  slugServerError.value = '';
  slugHistoryReuse.value = null;
  confirmHistoryReuse.value = false;
  items.value = i
    ? [
        workspace(
          {
            id: i.id,
            svg: i.mode === 'font' && i.monochromeSvg ? i.monochromeSvg : i.originalSvg,
            name: i.displayName || i.slug,
            suggestedSlug: i.slug,
            repaired: false,
            pathLength: 0,
          },
          i.transform,
        ),
      ]
    : [];
  proposal.value = undefined;
  compareId.value = undefined;
  previous.value = false;
  sessionTurns.value = [];
  pendingBatchTurns.value = [];
  activePrompt.value = '';
  liveReply.value = '';
  createdInTurn.value = false;
  description.value = concept.value = style.value = reference.value = '';
  region.value = original.value = false;
  selection.value = undefined;
  index.value = 0;
  mobileTab.value = i ? 'canvas' : 'talk';
}
initialize();
watch([() => props.projectId, () => props.icon?.id, () => auth.user?.id], () => {
  cancel();
  initialize();
  if (props.visible && !props.manual) void load();
}, { flush: 'sync' });
const changed = computed(
  () =>
    !!proposal.value ||
    items.value.some((w) => !same(w.initial, w.current)) ||
    isDisplayNameChanged(name.value, props.icon?.displayName) ||
    isIconSlugChanged(slug.value, props.icon?.slug),
);
const pending = computed(
  () =>
    !!proposal.value ||
    !!running.value ||
    !!recovery.value || !!decision.value || !!failedPrompt.value || sessionTurns.value.length > 0 ||
    previous.value ||
    items.value.some((w) => !!w.draft.trim()),
);
const dirty = computed(
  () =>
    changed.value ||
    pending.value ||
    items.value.some((w) => w.versions.length > 1) ||
    (!editing.value &&
      (!!items.value.length || !!description.value.trim() || !!style.value || !!reference.value)),
);
defineExpose({
  dirty,
  pending,
  leaveMessage: computed(() => !items.value.length
    ? '离开后会丢失当前对话、输入和补缺进度。'
    : '离开后会丢失当前对话、未加入草稿的方案和未确认的修改。'),
  discard() {
    cancel();
    initialize();
  },
  saving,
});
const current = computed(() => active.value?.current);
const t = computed(() => current.value?.transform ?? DEFAULT_TRANSFORM);
const svg = computed(() => (current.value ? render(current.value) : ''));
const initial = computed(() => (active.value ? render(active.value.initial) : ''));
watch([svg, index, () => props.manual, slug, name, () => active.value?.candidate.suggestedSlug, () => active.value?.candidate.name], () => {
  saveError.value = '';
});
const candidates = computed(() =>
  items.value.map(w => render(w.current)),
);
const features = computed(() => items.value.map(versionFeature));
const subject = computed(() => (previous.value ? undefined : active.value));
const conversationContext = computed(() => contextFor(subject.value ?? visiblePreTurns.value));
const currentNameFallback = computed(() =>
  editing.value
    ? props.icon?.slug ?? ''
    : active.value?.initialName || active.value?.initialSlug || '',
);
const currentNameInput = computed({
  get: () => (editing.value ? name.value : active.value?.candidate.name ?? ''),
  set(value: string) {
    if (editing.value) {
      name.value = value;
    } else if (active.value) {
      active.value.candidate.name = value;
    }
  },
});
const currentDisplayName = computed(() =>
  resolveIconDisplayName(currentNameInput.value, currentNameFallback.value),
);
const currentSlugFallback = computed(() =>
  editing.value ? props.icon?.slug ?? '' : active.value?.initialSlug ?? '',
);
const currentSlugInput = computed({
  get: () => (editing.value ? slug.value : active.value?.candidate.suggestedSlug ?? ''),
  set(value: string) {
    slugServerError.value = '';
    if (editing.value) {
      slug.value = value;
      slugHistoryReuse.value = null;
      confirmHistoryReuse.value = false;
    } else if (active.value) {
      active.value.candidate.suggestedSlug = value;
      active.value.slugTouched = true;
      const currentSvg = candidates.value[index.value];
      if (currentSvg) {
        historyWarnings.value.delete(currentSvg);
      }
    }
  },
});
const existingSlugsForActive = computed(() => {
  if (editing.value) {
    return props.icons.filter((item) => item.id !== props.icon?.id).map((item) => item.slug);
  }
  const siblingSlugs = items.value
    .filter((_, idx) => idx !== index.value)
    .map((w) => normalizeIconSlug(w.candidate.suggestedSlug))
    .filter(Boolean);
  return [...props.icons.map((item) => item.slug), ...siblingSlugs];
});
const editSlugChanged = computed(
  () => editing.value && isIconSlugChanged(slug.value, props.icon?.slug),
);
const currentSlugValidation = computed(() => {
  if (!subject.value) {
    return { ok: true as const, slug: '' };
  }
  if (editing.value) {
    if (!editSlugChanged.value) {
      return { ok: true as const, slug: props.icon?.slug ?? '' };
    }
    return validateIconSlugEdit(slug.value, {
      currentSlug: props.icon?.slug,
      existingSlugs: existingSlugsForActive.value,
    });
  }
  // 已加入草稿的方案不再改名，也不把它自己的标识当成重复。
  if (!active.value?.slugTouched || isCurrentCandidateAdded.value) {
    return { ok: true as const, slug: active.value?.candidate.suggestedSlug ?? '' };
  }
  return validateIconSlugEdit(active.value.candidate.suggestedSlug, {
    currentSlug: null,
    existingSlugs: existingSlugsForActive.value,
  });
});
const currentSlugClientError = computed(() =>
  currentSlugValidation.value.ok ? '' : currentSlugValidation.value.error,
);
const effectiveSlugError = computed(
  () => currentSlugClientError.value || slugServerError.value,
);
const isCurrentCandidateAdded = computed(() => {
  if (editing.value) return false;
  const currentSvg = candidates.value[index.value];
  return Boolean(currentSvg && added.value.has(currentSvg));
});
const renameDisabled = computed(() => frozen.value || isCurrentCandidateAdded.value);
function candidateLabel(i: number): string {
  const w = items.value[i];
  if (!w) return '方案 0' + (i + 1);
  if ((w.current.version ?? 1) > 1 && (!w.candidate.name.trim() || w.candidate.name === w.initialName)) {
    return '方案 ' + (i + 1);
  }
  return resolveIconDisplayName(w.candidate.name, w.initialName || '方案 0' + (i + 1));
}
watch(index, () => {
  slugServerError.value = '';
});
function onRenameEnter() {
  if (editing.value && changed.value && !locked.value) {
    void save('save');
  }
}
const draft = computed({
  get: () => subject.value?.draft ?? description.value,
  set(value: string) {
    if (subject.value) subject.value.draft = value;
    else description.value = value;
  },
});
const version = computed(() => current.value?.version ?? 1);
const compared = computed(() =>
  compareId.value ? active.value?.versions[compareId.value - 1] : undefined,
);
const comparing = computed(() => !!proposal.value || !!compared.value);
const pair = computed(() =>
  proposal.value
    ? [svg.value, proposal.value.svg]
    : [compared.value ? render(compared.value.working) : initial.value, svg.value],
);
// 看历史对比或原图时只暂停输入，历史列表的收起、对比和回退照常可用。
const paused = computed(() => !!compared.value || original.value);
const talkLocked = computed(() => props.locked || saving.value);
const conversationBlocked = computed(() => talkLocked.value || paused.value);
const blocked = computed(() => props.locked || saving.value || !!proposal.value);
const previewVersion = computed(() => (active.value?.versions.length ?? 0) + 1);
const frozen = computed(() => blocked.value || running.value === 'patch' || !!compared.value);
const locked = computed(() => frozen.value || original.value || previous.value || !active.value);
const sendReady = computed(
  () =>
    !!model.value &&
    !loading.value &&
    !pendingRequest.value &&
    !conversationBlocked.value &&
    (!region.value || !!selection.value),
);
const canSend = computed(() => sendReady.value && !overLimit.value && draft.value.length <= 400 && draft.value.trim().length >= 1);
const sendLabel = '发送';
function showCanvas() {
  mobileTab.value = 'canvas';
  if (window.matchMedia('(max-width:760px)').matches)
    void nextTick(() => canvas.value?.scrollIntoView({ block: 'start' }));
}
function compare(id: number) {
  if (running.value || blocked.value || drag.value) return;
  original.value = false;
  compareId.value = id === compareId.value ? undefined : id;
  if (compareId.value) showCanvas();
}
function restore(id: number) {
  if (running.value || blocked.value || drag.value || !active.value) return;
  restoreVersion(active.value, id);
  compareId.value = undefined;
  select(index.value);
  showCanvas();
}
function returnToBatch() {
  clearLogs();
  resetTurn();
  progress.value = savedBatch?.progress ?? '';
  recovery.value = savedBatch?.recovery;
  savedBatch = undefined;
  concept.value = retainedConcept.value;
}
function newBatch() {
  if (running.value || frozen.value || drag.value) return;
  if (!previous.value) {
    clearLogs();
    savedBatch = { recovery: recovery.value, progress: progress.value };
    resetTurn();
    retainedConcept.value = concept.value;
    concept.value = '';
    pendingBatchTurns.value = [];
  } else returnToBatch();
  partial.value = undefined;
  failedPrompt.value = '';
  previous.value = !previous.value;
  if (previous.value) {
    mobileTab.value = 'talk';
  }
  activePrompt.value = '';
  liveReply.value = '';
  createdInTurn.value = false;
  selection.value = undefined;
  original.value = region.value = false;
  message.value = error.value = '';
}
const readout = computed(() =>
  selection.value
    ? selection.value.width + ' × ' + selection.value.height + ' / 24 × 24'
    : '请在画布上拖动框选',
);
const batchProgress = computed(() => region.value || proposal.value || running.value === 'patch' ? '' : progress.value);
const addLabel = computed(() => (historySlugs.value.length ? '确认复用并加入' : '加入') + props.projectName + '草稿' +
  (chosen.value.length > 1 ? '（' + chosen.value.length + ' 枚）' : ''));
const stopLabel = computed(() => running.value === 'create' && progress.value ? '停止生成' : '停止回复');
function configure() {
  const returnTo =
    '/workbench/' +
    props.projectId +
    '/draft?openCreator=' +
    (props.icon ? 'ai-adjust&icon=' + encodeURIComponent(props.icon.slug) : 'ai');
  void router.push({ path: '/admin', query: { tab: 'ai', returnTo } });
}
watch(
  [() => props.visible, () => props.manual],
  () => {
    end();
    cancel();
    focus.value = false;
    original.value = false;
    compareId.value = undefined;
    if (props.manual) {
      region.value = false;
      selection.value = undefined;
    }
    if (props.visible && !props.manual) void load();
  },
  { flush: 'sync', immediate: true },
);
function answerQuestion(id: string, value: string) {
  if (decision.value?.id !== id || running.value || conversationBlocked.value || loading.value || !model.value ||
      !props.visible || props.manual || original.value || drag.value) return;
  const choice = decision.value.options.findIndex(option => option === value);
  if (choice < 0) return;
  if (decision.value.kind === 'replace' && choice === 1) return clearQuestion();
  send(value, choice);
}
function retryLast() {
  if (failedPrompt.value) send(failedPrompt.value, undefined, true);
}
function recover() {
  const request = recovery.value;
  if (!request || running.value || frozen.value || loading.value || !model.value ||
      !props.visible || props.manual || region.value || drag.value || original.value) return;
  turnStart = previous.value ? 0 : items.value.length;
  recovering.value = true;
  activePrompt.value = request.kind === 'create' && request.count
    ? recoveryPrompt(request.count, request.retained?.length ?? 0) : request.prompt;
  dropFailed(activePrompt.value);
  liveReply.value = '';
  activeChoice.value = false;
  createdInTurn.value = false;
  requestContext = conversationContext.value;
  void submit(request);
}
function canvasState() {
  return {
    view: { version: version.value, pending: !!proposal.value,
      description: (versionFeature(subject.value!) ?? subject.value!.versions[version.value - 1]?.summary ?? '').slice(0, 400),
      preview: proposal.value?.changes.join(' · ').slice(-400) },
    svg: proposal.value?.svg ?? svg.value,
    selection: selection.value ? { ...selection.value } : undefined,
  };
}
const contextEstimate = computed(() => estimateContext(
  buildConversationMessages(visiblePreTurns.value, subject.value, Infinity),
  conversationContext.value.memory, model.value?.instructionTokens, subject.value ? canvasState() : undefined,
));
const reasoningReserve = computed(() => model.value?.reasoningReserve?.[validEffort(effort.value) ?? 'default'] ?? 0);
const contextUsage = computed(() => {
  const state = subject.value && canvasState();
  const body = state ? outputReserve('edit', canvasPrompt(state.svg, '', state.selection)) : outputReserve('chat');
  return contextMeter(contextEstimate.value, model.value?.contextLimit ?? model.value?.contextReference?.context,
    model.value ? reasoningReserve.value + body : undefined);
});
// 只有部署配置的容量会被服务端拦下。对话还能整理时先交给服务端压缩，已经没有可压缩的历史才提前拦截。
const overLimit = computed(() => {
  const limit = model.value?.contextLimit;
  const least = contextMeter(contextEstimate.value, limit, reasoningReserve.value + outputReserve('chat'));
  return least.tone === 'overflow' && historySize.value - 2 * conversationContext.value.memory.through < 4;
});
const historySize = computed(() => buildConversationMessages(visiblePreTurns.value, subject.value, Infinity).length);
const effortLabel = computed(() => effortOptions().find(option => option.value === effort.value)?.label ?? '默认');
const conversation = ref<InstanceType<typeof AiEditorConversation>>();
function send(supplied?: string, choice?: number, retry = false) {
  if (!sendReady.value || drag.value || !props.visible || props.manual) return;
  if (overLimit.value) return conversation.value?.showContext();
  const outgoing = composeMessage(draft.value, supplied);
  if (!outgoing) return;
  const promptText = outgoing.prompt;
  if (!retry || partial.value?.prompt !== promptText || !partial.value?.incomplete) partial.value = undefined;
  const replyOnly = !!partial.value;
  requestContext = conversationContext.value;
  const contextMessages = recentMessages(buildConversationMessages(visiblePreTurns.value, subject.value, Infinity, partial.value?.id), requestContext);
  const memory = requestContext.memory;
  saveError.value = '';
  turnStart = 0;
  dropFailed(promptText);
  activePrompt.value = promptText;
  activeChoice.value = choice !== undefined;
  failedPrompt.value = '';
  draft.value = outgoing.remaining;
  liveReply.value = '';
  createdInTurn.value = false;
  if (subject.value) {
    // 上一批已全部完成，进入修改后不再带着批次计数。
    if (!recovery.value) progress.value = '';
    void submit({
      kind: 'patch', memory,
      ...canvasState(),
      prompt: promptText,
      chatOnly: replyOnly || undefined,
      ...(contextMessages.length ? { messages: contextMessages } : {}),
    }, choice, retry);
  } else {
    concept.value = '';
    void submit({
      kind: 'create', memory,
      replacePending: previous.value || undefined,
      chatOnly: replyOnly || undefined,
      projectId: props.projectId,
      prompt: promptText,
      style: style.value.trim() || undefined,
      referenceIconId: reference.value || undefined,
      ...(contextMessages.length ? { messages: contextMessages } : {}),
    }, choice, retry);
  }
}
function decide(accept: boolean) {
  const w = active.value;
  if (!proposal.value || !w || running.value || saving.value || props.locked) return;
  resolvePreview(w, proposal.value, accept);
  clearQuestion();
  partial.value = undefined;
  failedPrompt.value = '';
  if (accept) {
    selection.value = undefined;
    region.value = false;
  }
  proposal.value = undefined;
  activePrompt.value = '';
  liveReply.value = '';
  message.value = accept ? '' : '已放弃本次修改。';
}
function select(i: number) {
  if (!items.value[i] || frozen.value || drag.value) return;
  if (previous.value && running.value) return;
  if (i !== index.value || previous.value) {
    if (previous.value) returnToBatch();
    clearQuestion();
    failedPrompt.value = '';
    partial.value = undefined;
  }
  if (!running.value) message.value = error.value = '';
  previous.value = false;
  index.value = i;
  selection.value = undefined;
  original.value = false;
  region.value = false;
}
function chooseCard(i: number) {
  if (frozen.value || drag.value || (previous.value && running.value)) return;
  if (!added.value.has(candidates.value[i]!)) {
    chosen.value = pickCandidate(chosen.value, index.value, i, multi.value);
  }
  select(i);
}
// 多选时点勾选区只改选中项，不切换画布。
function togglePick(i: number) {
  if (frozen.value || added.value.has(candidates.value[i]!)) return;
  chosen.value = chosen.value.includes(i) ? chosen.value.filter(id => id !== i) : [...chosen.value, i];
}
watch(candidates, images => {
  chosen.value = chosen.value.filter(i => images[i] && !added.value.has(images[i]!));
});
function versionLabel(i: number) {
  const w = items.value[i]!;
  const id = w.current.version ?? 1;
  return 'V' + id + (same(w.current, w.versions[id - 1]!.base) ? '' : ' · 手调');
}
const historySlugs = computed(() => chosen.value.map(i => historyWarnings.value.get(candidates.value[i]!)).filter(Boolean));
const cannotAdd = computed(() => locked.value || !!running.value || region.value ||
  !!drag.value || !chosen.value.length || uncertain.value);
async function addChosen() {
  if (cannotAdd.value) return;
  saveError.value = '';
  slugServerError.value = '';
  const taken = new Set(props.icons.map(i => i.slug));
  const ids = [...chosen.value];
  const resolvedSlugs = new Map<number, string>();
  // 标识先在本地核对。进入保存后输入框会被禁用，无法把焦点交还给用户。
  for (const i of ids) {
    const w = items.value[i]!;
    if (!w.slugTouched) continue;
    const validation = validateIconSlugEdit(w.candidate.suggestedSlug, { currentSlug: null, existingSlugs: taken });
    if (!validation.ok) {
      index.value = i;
      mobileTab.value = 'talk';
      // 切换方案会清掉上一枚的标识提示，等切换完成再写入，只在标识输入框旁提示一次。
      await nextTick();
      slugServerError.value = validation.error;
      slugInputRef.value?.focus();
      return;
    }
    taken.add(validation.slug);
    resolvedSlugs.set(i, validation.slug);
  }
  saving.value = true;
  let writing = false;
  try {
    const batch = ids.map(i => {
      const w = items.value[i]!;
      const candidate = w.candidate;
      const slug = resolvedSlugs.get(i) ?? availableSlug(candidate.suggestedSlug, taken);
      return {
        svg: candidates.value[i]!,
        displayName: resolveCommitDisplayName(candidate.name, w.initialName, slug),
        slug,
        groupId: props.groupId,
        confirmHistoryReuse: historyWarnings.value.get(candidates.value[i]!) === slug,
        sourceMeta: { kind: 'ai' as const, sourceName: 'AI 创作', license: 'Team-Owned (AI Generated)' },
      };
    });
    for (const row of batch) await aiApi.checkCanvas(row.svg);
    writing = true;
    const result = await projectsApi.commitImportBatch(props.projectId, batch);
    const failures: string[] = [];
    for (const row of result.results) {
      const item = batch[row.index]!;
      if (row.status === 'created') added.value.add(item.svg);
      else if (row.status === 'skipped' && row.reason === 'HISTORY_REUSE_UNCONFIRMED') {
        historyWarnings.value.set(item.svg, item.slug);
      } else if (row.status === 'skipped' && row.reason === 'DUPLICATE_GRAPHIC') {
        failures.push(item.displayName + ' · 图形重复，请调整图形或移除此项');
      } else failures.push(item.displayName + ' · ' + (row.message || '请检查图形或标识是否重复'));
    }
    chosen.value = ids.filter(i => !added.value.has(candidates.value[i]!));
    if (!chosen.value.length) resetSelection();
    const createdCount = result.results.filter(row => row.status === 'created').length;
    if (createdCount) {
      toast.show('已加入 ' + createdCount + ' 枚图标到「' + props.projectName + '」草稿');
      emit('refresh');
    }
    saveError.value = failures.join('，');
  } catch (error) {
    if (writing && (!(error instanceof ApiError) || !error.status || error.status >= 500)) {
      uncertain.value = true;
      emit('refresh');
    } else saveError.value = formatErrorMessage(error, '加入失败，请检查图形与项目状态');
  } finally {
    saving.value = false;
  }
}
function mode(local: boolean) {
  if (locked.value || (running.value && local)) return;
  if (local && props.manual) emit('adjust');
  region.value = local;
  selection.value = undefined;
}
function transform(change: Partial<IconTransform>) {
  const w = active.value;
  if (!w || locked.value || drag.value) return;
  selection.value = undefined;
  commit(w, { ...w.current, transform: { ...w.current.transform, ...change } });
}
function history(action: 'reset' | 'undo' | 'redo') {
  const w = active.value;
  if (!w || locked.value || drag.value) return;
  selection.value = undefined;
  if (action === 'reset')
    commit(
      w,
      props.manual
        ? { ...w.current, transform: { ...DEFAULT_TRANSFORM } }
        : w.versions[version.value - 1]!.base,
    );
  else travel(w, action === 'undo');
}
function rotate() {
  transform({ rotate: ((t.value.rotate + 90) % 360) as IconTransform['rotate'] });
}
function flip() {
  transform(t.value.rotate % 180 ? { flipV: !t.value.flipV } : { flipH: !t.value.flipH });
}
function switchItem(e: KeyboardEvent, i: number) {
  const count = items.value.length;
  if (!count || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const next = (i + (e.key === 'ArrowLeft' ? -1 : 1) + count) % count;
  select(next);
  ((e.currentTarget as HTMLElement).parentElement?.children[next] as HTMLElement)?.focus();
}
const minimum = computed(() => (editing.value ? 60 : 50));
function zoom(delta: number) {
  transform({ scale: Math.min(140, Math.max(minimum.value, t.value.scale + delta)) });
}
function move(x: number, y: number) {
  transform({
    offsetX: t.value.offsetX + (x * 100) / 24,
    offsetY: t.value.offsetY + (y * 100) / 24,
  });
}
function nudge(e: KeyboardEvent) {
  if (locked.value || !e.key.startsWith('Arrow')) return;
  e.preventDefault();
  const step = e.shiftKey ? 1 : 0.25;
  move(
    e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
    e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
  );
}
function point(e: PointerEvent) {
  const r = pad.value!.getBoundingClientRect();
  const grid = (v: number) => Math.max(0, Math.min(24, Math.round(v * 4) / 4));
  return {
    x: grid(((e.clientX - r.left) * 24) / r.width),
    y: grid(((e.clientY - r.top) * 24) / r.height),
  };
}

function down(e: PointerEvent) {
  if (locked.value || !active.value || drag.value || e.button !== 0) return;
  pad.value!.focus({ preventScroll: true });
  pad.value!.setPointerCapture(e.pointerId);
  drag.value = { ...point(e), id: e.pointerId, start: active.value.current };
  selection.value = undefined;
}
function motion(e: PointerEvent) {
  const d = drag.value,
    w = active.value;
  if (!d || !w || e.pointerId !== d.id) return;
  const { x, y } = point(e),
    dx = x - d.x,
    dy = y - d.y;
  if (region.value) {
    selection.value =
      Math.abs(dx) >= 1 && Math.abs(dy) >= 1
        ? { x: Math.min(x, d.x), y: Math.min(y, d.y), width: Math.abs(dx), height: Math.abs(dy) }
        : undefined;
  } else {
    const a = d.start.transform;
    w.current = {
      ...d.start,
      transform: {
        ...a,
        offsetX: a.offsetX + (dx * 100) / 24,
        offsetY: a.offsetY + (dy * 100) / 24,
      },
    };
  }
}
function end(e?: PointerEvent) {
  const d = drag.value,
    w = active.value;
  if (!d || !w || (e && e.pointerId !== d.id)) return;
  if (e?.type === 'pointerup') motion(e);
  const final = w.current;
  w.current = d.start;
  if (e?.type === 'pointerup') commit(w, final);
  else selection.value = undefined;
  drag.value = undefined;
}
// 下拉框会在自己的按键处理里先关闭，冒泡到这里时已查不到。捕获阶段先记下，同一次 Esc 只关闭最上层。
let layered = false;
function noteLayer(e: KeyboardEvent) {
  layered = e.key === 'Escape' && hasActivePopperLayer(document);
}
function escape(e: KeyboardEvent) {
  if (props.visible && !editing.value && /^[1-4]$/.test(e.key) && !e.isComposing &&
      !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && decision.value?.kind !== 'replace' &&
      !(e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable],[role="combobox"]') &&
      !document.querySelector('[role="dialog"],[role="listbox"]')) {
    select(Number(e.key) - 1);
    return;
  }
  if (!props.visible || layered || !shouldCloseOverlayOnEscape(e, 'drawer')) return;
  if (conversation.value?.closeContext()) return e.preventDefault();
  if (decision.value?.kind === 'replace') clearQuestion();
  else if (drag.value) end();
  else if (compared.value) compareId.value = undefined;
  else if (focus.value) focus.value = false;
  else if (original.value) original.value = false;
  else if (proposal.value) decide(false);
  else if (region.value && !running.value) {
    selection.value = undefined;
    region.value = false;
  } else if (!saving.value) emit('close');
  e.preventDefault();
}
onMounted(() => {
  window.addEventListener('keydown', noteLayer, true);
  window.addEventListener('keydown', escape);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', noteLayer, true);
  window.removeEventListener('keydown', escape);
});
function download() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([svg.value], { type: 'image/svg+xml' }));
  const downloadSlug = editing.value
    ? normalizeIconSlug(slug.value) || props.icon?.slug || 'icon'
    : normalizeIconSlug(active.value?.candidate.suggestedSlug ?? '') || active.value?.initialSlug || 'icon';
  a.download = downloadSlug + '.svg';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function save(action: 'save' | 'copy') {
  const w = active.value,
    i = props.icon;
  if (!w || locked.value || drag.value) return;
  if (action === 'save') {
    if (!currentSlugValidation.value.ok) {
      slugInputRef.value?.focus();
      return;
    }
    if (slugHistoryReuse.value && editSlugChanged.value && !confirmHistoryReuse.value) {
      slugServerError.value = '该英文标识曾被使用，请勾选确认复用后再保存';
      slugInputRef.value?.focus();
      return;
    }
  }
  saving.value = true;
  saveError.value = '';
  slugServerError.value = '';
  const final = svg.value;
  try {
    if (
      !i ||
      w.current.svg !== w.initial.svg ||
      (i.sourceMeta?.kind === 'ai' && !same(w.current, w.initial))
    )
      await aiApi.checkCanvas(final);
    else if (!same(w.current, w.initial)) {
      const canvas = pad.value?.querySelector('svg');
      const box = canvas?.getBBox();
      if (
        !box ||
        box.x < -0.001 ||
        box.y < -0.001 ||
        box.x + box.width > 24.001 ||
        box.y + box.height > 24.001
      )
        throw new Error('图形超出画板，请调整位置或缩放。');
    }
    if (!i) return;
    const displayName = normalizeIconDisplayName(name.value);
    const graphicChanged = !same(w.current, w.initial);
    if (action === 'save') {
      const renamePayload = buildIndependentRenamePayload({
        draftName: name.value,
        savedDisplayName: i.displayName,
        draftSlug: slug.value,
        savedSlug: i.slug,
        confirmHistoryReuse: confirmHistoryReuse.value,
      });
      await projectsApi.updateIcon(props.projectId, i.id, {
        ...renamePayload,
        expectedVersion: i.version,
        ...(graphicChanged
          ? {
              adjustment: {
                transform: w.current.transform,
                svg: w.current.svg === w.initial.svg ? undefined : w.current.svg,
              },
            }
          : {}),
      });
    } else {
      let n = 2;
      const used = new Set(props.icons.map((x) => x.slug));
      const baseSlug = currentSlugValidation.value.ok && currentSlugValidation.value.slug
        ? currentSlugValidation.value.slug
        : i.slug;
      const base = baseSlug.slice(0, 54).replace(/-+$/, '');
      while (used.has(base + '-v' + n)) n++;
      const result = await projectsApi.commitImportBatch(props.projectId, [
        {
          svg: final,
          displayName: (displayName || i.slug).slice(0, 37) + ' 副本',
          slug: base + '-v' + n,
          groupId: i.groupId ?? undefined,
          allowDuplicateGraphic: true,
          sourceMeta: {
            kind: 'ai',
            sourceName: '基于草稿另存',
            license: i.sourceMeta?.license ?? 'Team-Owned',
          },
        },
      ]);
      if (result.results[0]?.status !== 'created')
        throw new Error(result.results[0]?.message || '另存失败');
    }
    toast.show(action === 'save' ? '已保存到草稿' : '已另存为新图标');
    emit('saved');
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.code === 'ICON_SLUG_CONFLICT') {
        slugServerError.value = '英文标识已存在，请更换';
        slugInputRef.value?.focus();
        return;
      }
      if (e.code === 'SLUG_HISTORY_CONFIRMATION_REQUIRED') {
        const details = e.details as { history?: SlugHistoryInfo } | undefined;
        slugHistoryReuse.value = details?.history ?? null;
        slugServerError.value = '该英文标识曾被使用，请勾选确认复用后再保存';
        slugInputRef.value?.focus();
        return;
      }
    }
    saveError.value = formatErrorMessage(e, '草稿未保存，请核对项目状态后重试。');
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <div
    class="studio"
    :class="{
      focus,
      chatting: !manual,
      'mobile-canvas': mobileTab === 'canvas',
      'mobile-talk': mobileTab === 'talk',
    }"
    :style="{ '--inset': inset + 'px' }"
  >
    <div v-if="!manual" class="ai-mobile-tabs" role="tablist" aria-label="创作视图切换">
      <button
        type="button"
        role="tab"
        class="ai-mobile-tab"
        :class="{ on: mobileTab === 'canvas' }"
        :aria-selected="mobileTab === 'canvas'"
        data-testid="ai-tab-canvas"
        @click="mobileTab = 'canvas'"
      >
        <AppIcon name="grid" :size="15" />
        <span>画布</span>
      </button>
      <button
        type="button"
        role="tab"
        class="ai-mobile-tab"
        :class="{ on: mobileTab === 'talk' }"
        :aria-selected="mobileTab === 'talk'"
        data-testid="ai-tab-talk"
        @click="mobileTab = 'talk'"
      >
        <AppIcon name="sparkle" :size="15" />
        <span>对话记录</span>
      </button>
      <button
        v-if="!editing && active"
        type="button"
        class="ai-mobile-new"
        :disabled="frozen || !!running"
        @click="newBatch"
      >
        {{ previous ? '返回上批' : '新创作' }}
      </button>
    </div>
    <aside v-if="manual">
      <header><h2>手动微调</h2></header>
      <div class="form">
        <div v-if="editing" class="ai-identity-fields">
          <div class="ai-identity-row">
            <label class="ai-identity-field">
              <span class="ai-identity-label">显示名称</span>
              <input
                v-model="currentNameInput"
                type="text"
                class="input ai-identity-input"
                :maxlength="ICON_DISPLAY_NAME_MAX_LENGTH"
                :disabled="frozen"
                :placeholder="currentNameFallback"
                data-testid="ai-display-name"
                @keydown.enter.prevent="onRenameEnter"
              />
            </label>
            <label class="ai-identity-field">
              <span class="ai-identity-label">英文标识</span>
              <input
                ref="slugInputRef"
                v-model="currentSlugInput"
                type="text"
                class="input ai-identity-input"
                :class="{ 'has-error': Boolean(effectiveSlugError) }"
                :maxlength="ICON_SLUG_MAX_LENGTH"
                autocomplete="off"
                :spellcheck="false"
                :aria-invalid="Boolean(effectiveSlugError)"
                :disabled="frozen"
                :placeholder="currentSlugFallback"
                data-testid="ai-slug-input"
                @keydown.enter.prevent="onRenameEnter"
              />
            </label>
          </div>
          <span v-if="effectiveSlugError" class="field-error ai-identity-error" role="alert">
            {{ effectiveSlugError }}
          </span>
          <div
            v-if="slugHistoryReuse && editSlugChanged"
            class="ai-slug-history"
            data-testid="ai-slug-history-confirm"
          >
            <RCheckbox v-model="confirmHistoryReuse">
              确认复用历史标识「{{ slugHistoryReuse.slug }}」（原记录将保留）
            </RCheckbox>
          </div>
        </div>
        <template v-if="manual && !proposal">
          <label
            >缩放 · {{ t.scale }}%<RSlider
              :model-value="t.scale"
              :min="minimum"
              :max="140"
              :step="5"
              :disabled="locked"
              aria-label="缩放"
              @update:model-value="transform({ scale: $event })"
          /></label>
          <label v-for="axis in ['offsetX', 'offsetY'] as const" :key="axis"
            >{{ axis === 'offsetX' ? '水平' : '垂直' }} · {{ (t[axis] * 0.24).toFixed(2) }}
            <RSlider
              :model-value="t[axis] * 0.24"
              :min="-12"
              :max="12"
              :step="0.25"
              :disabled="locked"
              :aria-label="axis === 'offsetX' ? '水平' : '垂直'"
              @update:model-value="transform({ [axis]: ($event * 100) / 24 })"
            />
          </label>
          <label
            >旋转 · {{ t.rotate }}°<RSlider
              :model-value="t.rotate"
              :min="0"
              :max="270"
              :step="90"
              :disabled="locked"
              aria-label="旋转"
              @update:model-value="transform({ rotate: $event as IconTransform['rotate'] })"
          /></label>
          <p>拖动画布或用方向键微调。按住 Shift 可每次移动 1 格。</p>
        </template>
        <p v-else>请先接受或放弃当前提案。</p>
      </div>
    </aside>
    <AiEditorConversation
      v-else
      ref="conversation"
      v-model="draft"
      v-model:inset="inset"
      :subject="subject"
      :subject-name="currentDisplayName"
      :pre-turns="visiblePreTurns"
      :meter="contextUsage"
      :model="model"
      :effort="effortLabel"
      :compressed="conversationContext.memory.through > 0"
      :over-limit="overLimit"
      :pending-reference="decision?.kind === 'count' && decision.request.kind === 'create' && decision.request.boundTurns ? decision.request.messages?.slice().reverse().find(m => m.role === 'assistant')?.content : undefined"
      :pending-topic="decision?.kind === 'count' ? decision.request.prompt : undefined"
      :decision="original || loading || !model ? undefined : decision"
      @answer="answerQuestion"
      :active-prompt="activePrompt"
      :active-choice="activeChoice"
      :live-blocks="blocks"
      :live-in-subject="createdInTurn"
      :has-proposal="!!proposal"
      :preview-version="previewVersion"
      :version="version"
      :comparing="compareId"
      :editing="editing"
      :busy="!!running"
      :blocked="talkLocked"
      :paused="paused"
      :can-send="canSend"
      :region="region"
      :concept="concept"
      :elapsed="elapsed"
      :send-label="sendLabel"
      :stop-label="stopLabel"
      @stop="stop"
      @send="send()"
      @compare="compare"
      @restore="restore"
    >
      <template #diagnostics>
        <button type="button" class="debug-toggle" :aria-pressed="debug" :aria-expanded="debug"
          :aria-label="debug ? '关闭 Debug 并清空当前诊断' : '开启 Debug 查看后续模型公开输出原文'"
          :title="debug ? '关闭并清空诊断及原文' : '从下一次请求开始记录公开输出原文'" @click="debug = !debug">
          <span>Debug</span><span aria-hidden="true">{{ debug ? '×' : '›' }}</span>
        </button>
        <AiDebugPanel v-if="debug" :logs="logs" :submitted="submitted" />
      </template>
      <template #actions>
        <button
          v-if="!editing && active"
          class="minor"
          :disabled="frozen || !!running"
          @click="newBatch"
        >
          {{ previous ? '返回上批' : '新创作' }}
        </button>
      </template>
      <template #identity>
        <div v-if="subject" class="ai-identity-fields">
          <div class="ai-identity-row">
            <label class="ai-identity-field">
              <span class="ai-identity-label">显示名称</span>
              <input
                v-model="currentNameInput"
                type="text"
                class="input ai-identity-input"
                :maxlength="ICON_DISPLAY_NAME_MAX_LENGTH"
                :disabled="renameDisabled"
                :placeholder="currentNameFallback"
                data-testid="ai-display-name"
                @keydown.enter.prevent="onRenameEnter"
              />
            </label>
            <label class="ai-identity-field">
              <span class="ai-identity-label">英文标识</span>
              <input
                ref="slugInputRef"
                v-model="currentSlugInput"
                type="text"
                class="input ai-identity-input"
                :class="{ 'has-error': Boolean(effectiveSlugError) }"
                :maxlength="ICON_SLUG_MAX_LENGTH"
                autocomplete="off"
                :spellcheck="false"
                :aria-invalid="Boolean(effectiveSlugError)"
                :disabled="renameDisabled"
                :placeholder="currentSlugFallback"
                data-testid="ai-slug-input"
                @keydown.enter.prevent="onRenameEnter"
              />
            </label>
          </div>
          <span v-if="effectiveSlugError" class="field-error ai-identity-error" role="alert">
            {{ effectiveSlugError }}
          </span>
          <div
            v-if="editing && slugHistoryReuse && editSlugChanged"
            class="ai-slug-history"
            data-testid="ai-slug-history-confirm"
          >
            <RCheckbox v-model="confirmHistoryReuse">
              确认复用历史标识「{{ slugHistoryReuse.slug }}」（原记录将保留）
            </RCheckbox>
          </div>
        </div>
      </template>
      <template #intro>
        <div v-if="!subject" class="intro">
          <b>想画一枚什么样的图标？</b>
          <p>支持不限话题自由聊天与配色探讨，意图明确后生成 1–4 枚单色或彩色图标。</p>
          <div class="two">
            <label
              >风格偏好<input
                v-model="style"
                class="input"
                placeholder="自由探索"
                maxlength="120"
                :disabled="!!running || frozen"
            /></label>
            <label
              >参考图标<RSelect
                v-model="reference"
                :options="referenceOptions"
                aria-label="参考图标"
                :disabled="!!running || frozen"
            /></label>
          </div>
          <p v-if="previous">首枚新方案通过校验后将替换上批会话及手调。已加入的草稿会保留。</p>
        </div>
        <p v-if="subject" class="scope-note">
          可自由聊天或探讨配色，明确要求修改或上色后才改动当前图形并保留透明背景。
        </p>
        <div v-if="!model && !loading" class="notice" data-testid="ai-disabled-notice">
          AI 服务暂不可用，请联系管理员启用模型。
          <button @click="load">刷新</button>
          <button v-if="auth.isAdmin" @click="configure">前往 AI 配置</button>
        </div>
      </template>
      <template #feedback>
        <div class="feedback">
          <p v-if="running" class="request-phase" role="status">
            <span>{{ phase }}</span> <span class="mono">{{ elapsed }} 秒</span>
          </p>
          <p v-if="batchProgress" role="status">
            {{ batchProgress }}
            <button v-if="recovery && !running" class="retry-btn"
              :disabled="frozen || loading || !model || region || original" @click="recover">{{ recovery.kind === 'create' && recovery.singleRecovery ? '补齐下一枚' : '补齐缺项' }}</button>
          </p>
          <p v-if="message" role="status">{{ message }}</p>
          <p v-if="failedPrompt && draft !== failedPrompt" class="interrupted-prompt">
            上次输入 · {{ failedPrompt }}
            <button type="button" class="retry-btn" :disabled="!!draft" @click="draft = failedPrompt">找回输入</button>
          </p>
          <div v-if="error" class="error-line" role="alert">
            <span>{{ error }}</span>
            <button
              v-if="!running && !loading && (failedPrompt || !model)"
              type="button"
              class="retry-btn"
              @click="model ? retryLast() : load()"
            >
              <AppIcon name="refresh" :size="13" />
              <span>{{ model ? (partial?.incomplete ? '重新生成回复' : '重试') : '重新连接' }}</span>
            </button>
          </div>
        </div>
      </template>
      <template v-if="proposal || region || compared || original" #hints>
        <template v-if="proposal">
          <span>基于待确认的 V{{ previewVersion }} 继续对话或修改</span>
          <button aria-label="在对话区放弃修改" :disabled="!!running" @click="decide(false)">放弃修改</button>
          <button aria-label="在对话区接受修改" :disabled="!!running" @click="decide(true)">接受修改</button>
        </template>
        <button v-else-if="compared" @click="compareId = undefined">
          收起对比 · 保留 V{{ version }}
        </button>
        <button v-else-if="original" @click="original = false">返回当前版本</button>
        <template v-else>
          <span>{{ readout }}。建议比要改的部分外扩 1–2 格</span>
          <button :disabled="!!running" @click="mode(false)">退出框选</button>
        </template>
      </template>
      <template #options>
        <div class="picker">
          <AiModelPicker
            :model-value="key"
            :models="models"
            :default-key="status?.defaultKey"
            :disabled="!!running || frozen || loading"
            @update:model-value="choose"
          />
        </div>
        <label
          class="effort"
          title="请按模型文档选择强度。服务商可能忽略设置，平台无法确认是否生效。"
        >
          <span class="effort-label">推理强度</span><RSelect
            :model-value="effort"
            :options="effortOptions()"
            size="sm"
            aria-label="推理强度"
            :disabled="!!running || frozen || !model || loading"
            @change="setEffort"
          />
        </label>
      </template>
    </AiEditorConversation>
    <main :class="{ dark }" ref="canvas">
      <p v-if="saveError" class="save-error" role="alert">{{ saveError }}</p>
      <div class="stage">
        <div class="bar">
          <div class="heading">
            <small v-if="active">{{ previous ? '上次候选' : 'V' + version }}</small>
            <b>{{
              original
                ? '原图'
                : compared
                  ? '版本对比'
                  : proposal
                    ? '前后对比'
                    : active && !editing ? candidateLabel(index) + ' · ' + versionLabel(index) : currentDisplayName || '图标画布'
            }}</b>
            <span :title="proposal?.summary || features[index]">{{ region ? '拖动框选完整图形' : proposal?.summary || features[index] }}</span>
          </div>
          <div class="tools">
            <button v-if="compared" @click="compareId = undefined">关闭对比</button>
            <template v-else-if="!proposal && !focus">
              <button
                v-if="!editing && active"
                aria-label="下载 SVG"
                :disabled="locked"
                @click="download"
              >
                <AppIcon name="download" />
              </button>
              <button v-if="editing" :disabled="locked" @click="save('copy')">另存为新图标</button>
              <button
                v-if="editing"
                class="btn btn-blue"
                :disabled="!changed || Boolean(currentSlugClientError) || locked"
                @click="save('save')"
              >
                {{ saving ? '正在保存' : '保存到草稿' }}
              </button>
            </template>
            <button v-if="running" class="canvas-stop" @click="stop">
              {{ stopLabel }} {{ elapsed }}s
            </button>
            <button
              :disabled="!active || previous || comparing || running === 'patch'"
              :aria-pressed="original"
              @click="original = !original"
            >
              <AppIcon name="eye" />原图
            </button>
            <button aria-label="网格" :aria-pressed="grid" @click="grid = !grid">
              <AppIcon name="grid" />
            </button>
            <button :aria-label="dark ? '切换为浅色预览' : '切换为深色预览'" :aria-pressed="dark" @click="dark = !dark">
              <AppIcon name="theme" />
            </button>
            <button
              :aria-label="focus ? '退出专注' : '专注视图'"
              :aria-pressed="focus"
              @click="focus = !focus"
            >
              <AppIcon name="focus" />
            </button>
          </div>
        </div>
        <div
          class="space"
          :class="{ compare: comparing }"
          :data-testid="
            proposal ? 'ai-region-compare' : compared ? 'ai-history-compare' : 'ai-canvas'
          "
        >
          <div
            v-if="!comparing"
            ref="pad"
            class="board"
            :class="{ grid, region, locked }"
            tabindex="0"
            aria-label="图标画布，方向键微调"
            @keydown="nudge"
            @pointerdown="down"
            @pointermove="motion"
            @pointerup="end"
            @pointercancel="end"
            @lostpointercapture="end"
          >
            <AiGlyph v-if="svg" :svg="original ? initial : svg" />
            <div v-else class="empty-art">
              <BrandPlateIllustration />
              <span>{{ running === 'create' && progress ? '正在绘制方案…' : '输入描述，开始多轮图标创作' }}</span>
            </div>
            <div
              v-if="selection && !original"
              class="selection"
              :style="{
                left: (selection.x / 24) * 100 + '%',
                top: (selection.y / 24) * 100 + '%',
                width: (selection.width / 24) * 100 + '%',
                height: (selection.height / 24) * 100 + '%',
              }"
            />
          </div>
          <div v-for="(image, n) in comparing ? pair : []" :key="n" class="board" :class="{ grid }">
            <AiGlyph :svg="image" /><b>{{
              compared
                ? n
                  ? 'V' + version + ' · 当前'
                  : 'V' + compared.id + ' · 历史'
                : n
                  ? 'V' + previewVersion + ' · 待确认'
                  : 'V' + version + ' · 当前'
            }}</b>
          </div>
        </div>
        <div class="bottom">
          <small v-if="proposal" class="preview-check">
            <AiGlyph :svg="proposal.svg" :size="16" /> 16px
            <span>细节难辨时，可增强对比或搭配文字。</span>
          </small>
          <small v-else>24 × 24　SVG</small>
          <div v-if="compared" class="toolbar">
            <button class="btn btn-blue" @click="restore(compared.id)">
              回退到 V{{ compared.id }} 继续改
            </button>
            <button @click="compareId = undefined">保留当前</button>
          </div>
          <div v-else-if="proposal" class="toolbar">
            <button :disabled="!!running" @click="decide(false)">放弃修改</button
            ><button class="btn btn-blue" :disabled="!!running" @click="decide(true)">接受修改</button>
          </div>
          <div v-else class="toolbar">
            <button
              aria-label="移动"
              :aria-pressed="!region"
              :disabled="locked"
              @click="mode(false)"
            >
              <AppIcon name="move" />
            </button>
            <button
              :aria-pressed="region"
              aria-label="框选局部精修"
              :disabled="locked || !!running"
              @click="mode(true)"
            >
              <AppIcon name="crop" /><span>局部精修</span>
            </button>
            <button aria-label="顺时针旋转 90°" :disabled="locked" @click="rotate">
              <AppIcon name="refresh" />90°
            </button>
            <button aria-label="水平翻转" :disabled="locked" @click="flip">
              <AppIcon name="flip" />
            </button>
            <button aria-label="缩小" :disabled="locked || t.scale <= minimum" @click="zoom(-5)">
              −
            </button>
            <b class="mono">{{ Math.round(t.scale) }}%</b>
            <button aria-label="放大" :disabled="locked || t.scale >= 140" @click="zoom(5)">
              ＋
            </button>
            <button
              aria-label="撤销"
              :disabled="locked || !active?.undo.length"
              @click="history('undo')"
            >
              <AppIcon name="undo" />
            </button>
            <button
              aria-label="重做"
              :disabled="locked || !active?.redo.length"
              @click="history('redo')"
            >
              <AppIcon name="redo" />
            </button>
            <button :disabled="locked" @click="history('reset')">
              <AppIcon name="undo" />复位
            </button>
          </div>
          <small
            >X {{ (t.offsetX * 0.24).toFixed(2) }}　Y {{ (t.offsetY * 0.24).toFixed(2) }}</small
          >
        </div>
      </div>
      <template v-if="!editing && !proposal && items.length">
      <div class="choices" :style="{ gridTemplateColumns: 'repeat(' + items.length + ', minmax(0,1fr))' }" role="group" aria-label="选择图标方案">
        <button
          v-for="(image, i) in candidates"
          :key="i"
          :aria-pressed="chosen.includes(i)"
          :class="{ current: index === i }"
          :disabled="!image || frozen || (previous && !!running)"
          @click="chooseCard(i)"
          @keydown="switchItem($event, i)"
        >
          <small>{{ index === i ? '当前画布' : '0' + (i + 1) }}</small
          ><AiGlyph v-if="image" :svg="image" :size="58" />
          <span
            ><b>{{ candidateLabel(i) }} · {{ versionLabel(i) }}</b>
            <span :title="features[i]">{{
              features[i] ||
              (image
                ? isMulticolorAiSvg(image)
                  ? '彩色图标'
                  : '单色图标'
                : running
                  ? '等待生成'
                  : '暂无方案')
            }}</span></span
          >
          <i v-if="added.has(image)">已加入</i>
          <i v-else-if="multi" class="pick" :class="{ on: chosen.includes(i) }" title="只勾选，不切换画布"
            :aria-label="chosen.includes(i) ? '已选中' : undefined" @click.stop="togglePick(i)">{{ chosen.includes(i) ? '✓' : '' }}</i>
          <i v-else-if="chosen.includes(i)" aria-label="已选中">✓</i>
        </button>
      </div>
      <div class="pick-tools summary" aria-live="polite">
        <span v-if="batchProgress && !previous" class="mobile-progress">{{ batchProgress }}</span>
        <button v-if="items.length > 1" :aria-pressed="multi" :disabled="frozen" @click="toggleMultiMode">
          {{ !multi ? '多选' : '退出多选' }}
        </button>

        <span v-if="!chosen.length">{{ multi ? '点卡片可累加并预览，点右上角只勾选' : '点选方案，尺寸样例仅预览' }}</span>
        <button v-for="i in chosen" :key="i" :disabled="frozen"
          @click="chosen = chosen.filter(id => id !== i)">
          <AiGlyph :svg="candidates[i]!" :size="18" />
          {{ candidateLabel(i) }} {{ versionLabel(i) }} ×
        </button>
        <span v-if="historySlugs.length" role="alert">曾使用的标识 {{ historySlugs.join('、') }}</span>
        <button class="btn btn-blue" :disabled="cannotAdd" @click="addChosen">
          {{ saving ? '加入中…' : addLabel }}
        </button>
        <small class="save-note">{{ groupId ? '存入当前分组的草稿' : '默认存入未分组草稿' }}，发布版本后同步到广场</small>
      </div>
      <p v-if="uncertain" role="alert">加入结果未知，请先返回项目核对草稿。</p>
      </template>
      <section class="samples" :class="{ 'sample-dark': dark }">
        <strong
          >{{ editing || proposal ? '实际尺寸预览' : '工具栏预览' }}
          <small v-if="!editing && !proposal">实际尺寸</small></strong
        >
        <div v-if="editing || proposal" class="pairs">
          <div v-for="n in sizes" :key="n">
            <small>{{ n }}px</small>
            <div><AiGlyph :svg="pair[0]!" :size="n" />→<AiGlyph :svg="pair[1]!" :size="n" /></div>
          </div>
        </div>
        <div v-else class="strips">
          <div v-for="n in expanded ? sizes : [size]" :key="n" class="strip">
            <small v-if="expanded">{{ n }}px</small><AppIcon name="search" :size="n" /><AppIcon
              name="folder"
              :size="n"
            />
            <button
              v-for="(image, i) in candidates"
              :key="i"
              :aria-label="n + 'px 方案 ' + (i + 1)"
              :aria-pressed="!!image && i === index"
              :disabled="!image || frozen || (previous && !!running)"
              @click="select(i)"
            >
              <AiGlyph v-if="image" :svg="image" :size="n" /><span v-else>·</span>
            </button>
            <AppIcon name="sliders" :size="n" />
          </div>
        </div>
        <div class="tools">
          <template v-if="!editing && !proposal">
            <button
              v-for="n in sizes"
              :key="n"
              :aria-pressed="size === n && !expanded"
              @click="
                size = n;
                expanded = false;
              "
            >
              {{ n }}</button
            >px
            <button :aria-pressed="expanded" @click="expanded = !expanded">
              {{ expanded ? '收起' : '全部' }}
            </button> </template
          ><small v-else>{{
            proposal ? '修改前 → 修改后' : compared ? '历史 → 当前' : '已保存 → 当前'
          }}</small>
        </div>
      </section>
    </main>
  </div>
</template>
<style scoped src="./ai-icon-editor.css"></style>
