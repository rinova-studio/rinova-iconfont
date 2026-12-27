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
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { aiApi } from '../../api/ai';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { hasActivePopperLayer, shouldCloseOverlayOnEscape } from '../base/escape-guard';
import AppIcon from '../base/AppIcon.vue';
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
} from './ai-canvas';
import { useAiRequest } from './use-ai-request';

// 编辑已有图标：手动微调，或通过对话改图。画布与版本只在本页保留，确认后保存到草稿。
const props = defineProps<{
  projectId: string;
  icons: IconItem[];
  icon: IconItem;
  manual: boolean;
  visible: boolean;
  locked: boolean;
}>();
const emit = defineEmits<{ saved: []; adjust: []; close: [] }>();
const router = useRouter(),
  auth = useAuthStore(),
  toast = useToastStore();
const name = ref(props.icon.displayName);
const slug = ref(props.icon.slug);
const slugInputRef = ref<HTMLInputElement | null>(null);
const slugServerError = ref('');
const slugHistoryReuse = ref<SlugHistoryInfo | null>(null);
const confirmHistoryReuse = ref(false);
const activePrompt = ref(''),
  activeChoice = ref(false),
  liveReply = ref('');
const inset = ref(0),
  canvas = ref<HTMLElement>();
const failedPrompt = ref(''),
  compareId = ref<number>();
const proposal = ref<EditPreview>();
const active = ref(openIcon());
const contextFor = contextStore();
let requestContext: ConversationContext | undefined;
const partial = ref<ChatTurn>();
const mobileTab = ref<'canvas' | 'talk'>('canvas');
const region = ref(false),
  selection = ref<AiRegionSelection>();
const grid = ref(true),
  dark = ref(false),
  focus = ref(false),
  original = ref(false);
const sizes = [16, 20, 24, 32];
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
  pending: pendingRequest, decision, clearQuestion, phase, resetTurn,
  stop,
  cancel,
} = useAiRequest(
  (event) => {
    if (event.type === 'memory' && requestContext) requestContext.memory = event.memory;
    if (event.type === 'reply') liveReply.value = event.text;
  },
  (svg, text) => {
    proposal.value = previewEdit(active.value, svg, activePrompt.value, text,
      { reply: liveReply.value, blocks: takeBlocks(), choice: activeChoice.value }, proposal.value);
    activePrompt.value = liveReply.value = '';
    showCanvas();
    original.value = false;
  },
  (reply) => {
    const prompt = activePrompt.value || draft.value.trim();
    const turn = { prompt, reply, blocks: takeBlocks(), choice: activeChoice.value || undefined };
    if (partial.value?.prompt === prompt) {
      Object.assign(partial.value, turn, { incomplete: false, outcome: undefined });
    } else {
      appendChatTurn(active.value, turn);
    }
    activePrompt.value = liveReply.value = '';
  },
);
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
  active.value.entries.push(turn);
  if (reply) partial.value = turn;
}
// 同一句话连续重试只留最近一次。
function dropFailed(prompt: string) {
  const { entries } = active.value;
  const last = entries.at(-1);
  if (last?.kind === 'chat' && last.outcome && !last.reply && last.prompt === prompt) entries.pop();
}
watch(pendingRequest, (isRunning) => {
  if (isRunning) return;
  if (activePrompt.value) {
    failedPrompt.value = activePrompt.value;
    if (!draft.value) draft.value = failedPrompt.value;
    keepUnfinished();
  }
  if (failure.value === 'context_limit') conversation.value?.showContext();
  activePrompt.value = liveReply.value = '';
});
function openIcon() {
  const i = props.icon;
  return workspace(
    {
      id: i.id,
      svg: i.mode === 'font' && i.monochromeSvg ? i.monochromeSvg : i.originalSvg,
      name: i.displayName || i.slug,
      suggestedSlug: i.slug,
      repaired: false,
      pathLength: 0,
    },
    i.transform,
  );
}
function initialize() {
  requestContext = undefined;
  debug.value = false;
  resetTurn();
  failedPrompt.value = '';
  partial.value = undefined;
  name.value = props.icon.displayName;
  slug.value = props.icon.slug;
  slugServerError.value = '';
  slugHistoryReuse.value = null;
  confirmHistoryReuse.value = false;
  active.value = openIcon();
  proposal.value = undefined;
  compareId.value = undefined;
  activePrompt.value = liveReply.value = '';
  region.value = original.value = false;
  selection.value = undefined;
  mobileTab.value = 'canvas';
}
watch([() => props.projectId, () => props.icon.id, () => auth.user?.id], () => {
  cancel();
  initialize();
  if (props.visible && !props.manual) void load();
}, { flush: 'sync' });
const changed = computed(
  () =>
    !!proposal.value ||
    !same(active.value.initial, active.value.current) ||
    isDisplayNameChanged(name.value, props.icon.displayName) ||
    isIconSlugChanged(slug.value, props.icon.slug),
);
const pending = computed(() => !!proposal.value || !!running.value || !!decision.value || !!failedPrompt.value || !!draft.value.trim());
const dirty = computed(() => changed.value || pending.value || active.value.versions.length > 1);
defineExpose({
  dirty,
  pending,
  leaveMessage: '离开后会丢失当前对话、未保存的版本和未确认的修改。',
  discard() {
    cancel();
    initialize();
  },
  saving,
});
const current = computed(() => active.value.current);
const t = computed(() => current.value.transform);
const svg = computed(() => render(current.value));
const initial = computed(() => render(active.value.initial));
watch([svg, () => props.manual, slug, name], () => {
  saveError.value = '';
});
const feature = computed(() => versionFeature(active.value));
const conversationContext = computed(() => contextFor(active.value));
const displayName = computed(() => resolveIconDisplayName(name.value, props.icon.slug));
const slugInput = computed({
  get: () => slug.value,
  set(value: string) {
    slug.value = value;
    slugServerError.value = '';
    slugHistoryReuse.value = null;
    confirmHistoryReuse.value = false;
  },
});
const slugChanged = computed(() => isIconSlugChanged(slug.value, props.icon.slug));
const slugValidation = computed(() => slugChanged.value
  ? validateIconSlugEdit(slug.value, {
      currentSlug: props.icon.slug,
      existingSlugs: props.icons.filter(item => item.id !== props.icon.id).map(item => item.slug),
    })
  : { ok: true as const, slug: props.icon.slug });
const slugClientError = computed(() => slugValidation.value.ok ? '' : slugValidation.value.error);
const slugError = computed(() => slugClientError.value || slugServerError.value);
function onRenameEnter() {
  if (changed.value && !locked.value) void save('save');
}
const draft = computed({
  get: () => active.value.draft,
  set(value: string) {
    active.value.draft = value;
  },
});
const version = computed(() => current.value.version ?? 1);
const compared = computed(() =>
  compareId.value ? active.value.versions[compareId.value - 1] : undefined,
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
const previewVersion = computed(() => active.value.versions.length + 1);
const frozen = computed(() => blocked.value || !!running.value || !!compared.value);
const locked = computed(() => frozen.value || original.value);
const sendReady = computed(
  () =>
    !!model.value &&
    !loading.value &&
    !pendingRequest.value &&
    !conversationBlocked.value &&
    (!region.value || !!selection.value),
);
const canSend = computed(() => sendReady.value && !overLimit.value && draft.value.length <= 400 && draft.value.trim().length >= 1);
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
  if (running.value || blocked.value || drag.value) return;
  restoreVersion(active.value, id);
  compareId.value = selection.value = undefined;
  original.value = region.value = false;
  message.value = error.value = '';
  showCanvas();
}
const readout = computed(() =>
  selection.value
    ? selection.value.width + ' × ' + selection.value.height + ' / 24 × 24'
    : '请在画布上拖动框选',
);
function configure() {
  const returnTo =
    '/workbench/' +
    props.projectId +
    '/draft?openCreator=ai-adjust&icon=' +
    encodeURIComponent(props.icon.slug);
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
  send(value, choice);
}
function retryLast() {
  if (failedPrompt.value) send(failedPrompt.value, undefined, true);
}
function canvasState() {
  return {
    view: { version: version.value, pending: !!proposal.value,
      description: (feature.value ?? active.value.versions[version.value - 1]?.summary ?? '').slice(0, 400),
      preview: proposal.value?.changes.join(' · ').slice(-400) },
    svg: proposal.value?.svg ?? svg.value,
    selection: selection.value ? { ...selection.value } : undefined,
  };
}
const contextEstimate = computed(() => estimateContext(
  buildConversationMessages(active.value, Infinity),
  conversationContext.value.memory, model.value?.instructionTokens, canvasState(),
));
const reasoningReserve = computed(() => model.value?.reasoningReserve?.[validEffort(effort.value) ?? 'default'] ?? 0);
const contextUsage = computed(() => {
  const state = canvasState();
  const body = outputReserve('edit', canvasPrompt(state.svg, '', state.selection));
  return contextMeter(contextEstimate.value, model.value?.contextLimit ?? model.value?.contextReference?.context,
    model.value ? reasoningReserve.value + body : undefined);
});
// 只有部署配置的容量会被服务端拦下。对话还能整理时先交给服务端压缩，已经没有可压缩的历史才提前拦截。
const overLimit = computed(() => {
  const limit = model.value?.contextLimit;
  const least = contextMeter(contextEstimate.value, limit, reasoningReserve.value + outputReserve('chat'));
  return least.tone === 'overflow' && historySize.value - 2 * conversationContext.value.memory.through < 4;
});
const historySize = computed(() => buildConversationMessages(active.value, Infinity).length);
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
  const contextMessages = recentMessages(buildConversationMessages(active.value, Infinity, partial.value?.id), requestContext);
  const memory = requestContext.memory;
  saveError.value = '';
  dropFailed(promptText);
  activePrompt.value = promptText;
  activeChoice.value = choice !== undefined;
  failedPrompt.value = '';
  draft.value = outgoing.remaining;
  liveReply.value = '';
  void submit({
    kind: 'patch', memory,
    ...canvasState(),
    prompt: promptText,
    chatOnly: replyOnly || undefined,
    ...(contextMessages.length ? { messages: contextMessages } : {}),
  }, choice, retry);
}
function decide(accept: boolean) {
  if (!proposal.value || running.value || saving.value || props.locked) return;
  resolvePreview(active.value, proposal.value, accept);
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
function mode(local: boolean) {
  if (locked.value || (running.value && local)) return;
  if (local && props.manual) emit('adjust');
  region.value = local;
  selection.value = undefined;
}
function transform(change: Partial<IconTransform>) {
  const w = active.value;
  if (locked.value || drag.value) return;
  selection.value = undefined;
  commit(w, { ...w.current, transform: { ...w.current.transform, ...change } });
}
function history(action: 'reset' | 'undo' | 'redo') {
  const w = active.value;
  if (locked.value || drag.value) return;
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
const minimum = 60;
function zoom(delta: number) {
  transform({ scale: Math.min(140, Math.max(minimum, t.value.scale + delta)) });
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
  if (locked.value || drag.value || e.button !== 0) return;
  pad.value!.focus({ preventScroll: true });
  pad.value!.setPointerCapture(e.pointerId);
  drag.value = { ...point(e), id: e.pointerId, start: active.value.current };
  selection.value = undefined;
}
function motion(e: PointerEvent) {
  const d = drag.value,
    w = active.value;
  if (!d || e.pointerId !== d.id) return;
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
  if (!d || (e && e.pointerId !== d.id)) return;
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
  if (!props.visible || layered || !shouldCloseOverlayOnEscape(e, 'drawer')) return;
  if (conversation.value?.closeContext()) return e.preventDefault();
  if (drag.value) end();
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
async function save(action: 'save' | 'copy') {
  const w = active.value,
    i = props.icon;
  if (locked.value || drag.value) return;
  if (action === 'save') {
    if (!slugValidation.value.ok) {
      slugInputRef.value?.focus();
      return;
    }
    if (slugHistoryReuse.value && slugChanged.value && !confirmHistoryReuse.value) {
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
    const copyName = normalizeIconDisplayName(name.value);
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
      const baseSlug = slugValidation.value.ok ? slugValidation.value.slug : i.slug;
      const base = baseSlug.slice(0, 54).replace(/-+$/, '');
      while (used.has(base + '-v' + n)) n++;
      const result = await projectsApi.commitImportBatch(props.projectId, [
        {
          svg: final,
          displayName: (copyName || i.slug).slice(0, 37) + ' 副本',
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
    <div v-if="!manual" class="ai-mobile-tabs" role="tablist" aria-label="编辑视图切换">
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
    </div>
    <aside v-if="manual">
      <header><h2>手动微调</h2></header>
      <div class="form">
        <div class="ai-identity-fields">
          <div class="ai-identity-row">
            <label class="ai-identity-field">
              <span class="ai-identity-label">显示名称</span>
              <input
                v-model="name"
                type="text"
                class="input ai-identity-input"
                :maxlength="ICON_DISPLAY_NAME_MAX_LENGTH"
                :disabled="frozen"
                :placeholder="icon.slug"
                data-testid="ai-display-name"
                @keydown.enter.prevent="onRenameEnter"
              />
            </label>
            <label class="ai-identity-field">
              <span class="ai-identity-label">英文标识</span>
              <input
                ref="slugInputRef"
                v-model="slugInput"
                type="text"
                class="input ai-identity-input"
                :class="{ 'has-error': Boolean(slugError) }"
                :maxlength="ICON_SLUG_MAX_LENGTH"
                autocomplete="off"
                :spellcheck="false"
                :aria-invalid="Boolean(slugError)"
                :disabled="frozen"
                :placeholder="icon.slug"
                data-testid="ai-slug-input"
                @keydown.enter.prevent="onRenameEnter"
              />
            </label>
          </div>
          <span v-if="slugError" class="field-error ai-identity-error" role="alert">
            {{ slugError }}
          </span>
          <div
            v-if="slugHistoryReuse && slugChanged"
            class="ai-slug-history"
            data-testid="ai-slug-history-confirm"
          >
            <RCheckbox v-model="confirmHistoryReuse">
              确认复用历史标识「{{ slugHistoryReuse.slug }}」（原记录将保留）
            </RCheckbox>
          </div>
        </div>
        <template v-if="!proposal">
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
      :subject="active"
      :subject-name="displayName"
      :meter="contextUsage"
      :model="model"
      :effort="effortLabel"
      :compressed="conversationContext.memory.through > 0"
      :over-limit="overLimit"
      :decision="original || loading || !model ? undefined : decision"
      @answer="answerQuestion"
      :active-prompt="activePrompt"
      :active-choice="activeChoice"
      :live-blocks="blocks"
      :has-proposal="!!proposal"
      :preview-version="previewVersion"
      :version="version"
      :comparing="compareId"
      :busy="!!running"
      :blocked="talkLocked"
      :paused="paused"
      :can-send="canSend"
      :region="region"
      :elapsed="elapsed"
      @stop="stop"
      @send="send()"
      @compare="compare"
      @restore="restore"
    >
      <template #diagnostics>
        <button v-if="status?.debugEnabled" type="button" class="debug-toggle" :aria-pressed="debug" :aria-expanded="debug"
          :aria-label="debug ? '关闭 Debug 并清空当前诊断' : '开启 Debug 查看后续模型公开输出原文'"
          :title="debug ? '关闭并清空诊断及原文' : '从下一次请求开始记录公开输出原文'" @click="debug = !debug">
          <span>Debug</span><span aria-hidden="true">{{ debug ? '×' : '›' }}</span>
        </button>
        <AiDebugPanel v-if="debug" v-model="debug" :logs="logs" :submitted="submitted" :model="model?.displayName"
          :effort="effortLabel" :meter="contextUsage" @clear="clearLogs" />
      </template>
      <template #identity>
        <div class="ai-identity-fields">
          <div class="ai-identity-row">
            <label class="ai-identity-field">
              <span class="ai-identity-label">显示名称</span>
              <input
                v-model="name"
                type="text"
                class="input ai-identity-input"
                :maxlength="ICON_DISPLAY_NAME_MAX_LENGTH"
                :disabled="frozen"
                :placeholder="icon.slug"
                data-testid="ai-display-name"
                @keydown.enter.prevent="onRenameEnter"
              />
            </label>
            <label class="ai-identity-field">
              <span class="ai-identity-label">英文标识</span>
              <input
                ref="slugInputRef"
                v-model="slugInput"
                type="text"
                class="input ai-identity-input"
                :class="{ 'has-error': Boolean(slugError) }"
                :maxlength="ICON_SLUG_MAX_LENGTH"
                autocomplete="off"
                :spellcheck="false"
                :aria-invalid="Boolean(slugError)"
                :disabled="frozen"
                :placeholder="icon.slug"
                data-testid="ai-slug-input"
                @keydown.enter.prevent="onRenameEnter"
              />
            </label>
          </div>
          <span v-if="slugError" class="field-error ai-identity-error" role="alert">
            {{ slugError }}
          </span>
          <div
            v-if="slugHistoryReuse && slugChanged"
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
        <p class="scope-note">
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
            <small>V{{ version }}</small>
            <b>{{
              original
                ? '原图'
                : compared
                  ? '版本对比'
                  : proposal
                    ? '前后对比'
                    : displayName || '图标画布'
            }}</b>
            <span :title="proposal?.summary || feature">{{ region ? '拖动框选完整图形' : proposal?.summary || feature }}</span>
          </div>
          <div class="tools">
            <button v-if="compared" @click="compareId = undefined">关闭对比</button>
            <template v-else-if="!proposal && !focus">
              <button :disabled="locked" @click="save('copy')">另存为新图标</button>
              <button
                class="btn btn-blue"
                :disabled="!changed || Boolean(slugClientError) || locked"
                @click="save('save')"
              >
                {{ saving ? '正在保存' : '保存到草稿' }}
              </button>
            </template>
            <button v-if="running" class="canvas-stop" @click="stop">
              停止回复 {{ elapsed }}s
            </button>
            <button
              :disabled="comparing || !!running"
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
            <AiGlyph :svg="original ? initial : svg" />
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
              :disabled="locked"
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
              :disabled="locked || !active.undo.length"
              @click="history('undo')"
            >
              <AppIcon name="undo" />
            </button>
            <button
              aria-label="重做"
              :disabled="locked || !active.redo.length"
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
      <section class="samples" :class="{ 'sample-dark': dark }">
        <strong>实际尺寸预览</strong>
        <div class="pairs">
          <div v-for="n in sizes" :key="n">
            <small>{{ n }}px</small>
            <div><AiGlyph :svg="pair[0]!" :size="n" />→<AiGlyph :svg="pair[1]!" :size="n" /></div>
          </div>
        </div>
        <div class="tools">
          <small>{{ proposal ? '修改前 → 修改后' : compared ? '历史 → 当前' : '已保存 → 当前' }}</small>
        </div>
      </section>
    </main>
  </div>
</template>
<style scoped src="./ai-icon-editor.css"></style>
