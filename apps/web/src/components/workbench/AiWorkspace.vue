<script setup lang="ts">
import { AI_COMPARE_MAX, outputReserve, type AiConversationIcon, type AiConversationSummary, type IconItem, type ProjectSummary } from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { hasActivePopperLayer, shouldCloseOverlayOnEscape } from '../base/escape-guard';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';
import AiBatchCommitModal from './AiBatchCommitModal.vue';
import AiCompareDrawer from './AiCompareDrawer.vue';
import AiComposer from './AiComposer.vue';
import AiContextDock from './AiContextDock.vue';
import AiConversation from './AiConversation.vue';
import AiDraftPickTray from './AiDraftPickTray.vue';
import AiNewSessionStage from './AiNewSessionStage.vue';
import AiRightInspector from './AiRightInspector.vue';
import AiSessionRail from './AiSessionRail.vue';
import { contextMeter, estimateTimeline } from './ai-context';
import { effortOptions, validEffort } from './reasoning-effort';
import { useAiStudio } from './use-ai-studio';
import { usePanels } from './use-panels';

// AI 创作：左侧对话记录，中间时间线，右侧详情与诊断。图标只有确认后才写入草稿。
const props = defineProps<{
  project: ProjectSummary;
  icons: IconItem[];
  groupId?: string;
  visible: boolean;
  locked: boolean;
}>();
const emit = defineEmits<{ refresh: []; close: [] }>();
const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();
const studio = useAiStudio(props.project.id);
const panels = usePanels();
const { left, right, narrow, drawer } = panels;

const conversation = ref<InstanceType<typeof AiConversation>>();
const composer = ref<InstanceType<typeof AiComposer>>();
const dock = ref<InstanceType<typeof AiContextDock>>();
const tab = ref<'detail' | 'debug'>('detail');
const fresh = computed(() => studio.state === 'ready' && !studio.conversation && !studio.messages.length && !studio.working);
const reference = computed(() => (fresh.value ? props.icons.find(icon => icon.id === studio.view.referenceId) : undefined));
const pickable = (ids: readonly string[]) => ids.flatMap(id => studio.icons.find(icon => icon.id === id) ?? []);
const compared = computed(() => pickable(studio.view.compareIds));
const picked = computed(() => pickable(studio.view.pickIds));
const frozen = computed(() => props.locked || studio.archived);

// 关注只改变右侧预览，不写草稿，也不当作引用。
function showDetail() {
  tab.value = 'detail';
  panels.show('right');
}
function focusIcon(id: string) {
  studio.view.focusId = id;
  showDetail();
}
function locate(id: string) {
  focusIcon(id);
  void conversation.value?.reveal(id);
}
watch(() => studio.view.referenceId, id => { if (id) showDetail(); });
function compare(id: string) {
  if (!studio.toggleCompare(id)) toast.show(`最多同时对比 ${AI_COMPARE_MAX} 个图标`, 'warn');
}
watch(() => studio.view.compareIds.length, count => { if (!count) studio.view.compareOpen = false; });
// 刚调过的参数先存好，引用和入稿用的都是最终图形。
async function settled(icon: AiConversationIcon) {
  const focused = studio.view.focusId === icon.id;
  await studio.tuning.flush();
  return (focused ? studio.focused : undefined) ?? studio.icons.find(item => item.id === icon.id);
}
async function mention(icon: AiConversationIcon) {
  const target = await settled(icon);
  if (!target) return;
  if (narrow.value) panels.closeDrawer();
  await nextTick();
  if (composer.value?.mention(target) === false) studio.problem = { id: studio.openId, text: '输入内容快到 400 字上限，放不下这个引用，请先精简。' };
}

const openSession = async (id: string) => {
  if (narrow.value) panels.closeDrawer();
  await studio.open(id);
};
async function createSession() {
  if (narrow.value) panels.closeDrawer();
  await studio.create();
  composer.value?.focus();
}
async function archive(item: Pick<AiConversationSummary, 'id' | 'title'>, value: boolean) {
  try {
    await studio.setArchived(item.id, value);
    if (value) toast.show(`已归档「${item.title}」`, { tone: 'ok', action: { label: '恢复', onClick: () => void archive(item, false) } });
  } catch (error) {
    toast.show(formatErrorMessage(error, value ? '对话没有归档，请重试' : '对话没有恢复，请重试'), 'danger');
  }
}
const removing = ref<AiConversationSummary>();
const removeBusy = ref(false);
const removeError = ref('');
function askRemove(item: AiConversationSummary) {
  remember();
  removeError.value = '';
  removing.value = item;
}
async function confirmRemove() {
  const item = removing.value;
  if (!item || removeBusy.value) return;
  removeBusy.value = true;
  removeError.value = '';
  try {
    await studio.remove(item.id);
    removing.value = undefined;
    restore();
  } catch (error) {
    removeError.value = formatErrorMessage(error, '对话没有删除，请重试');
  } finally {
    removeBusy.value = false;
  }
}
function closeRemove() {
  removing.value = undefined;
  restore();
}

const committing = ref<AiConversationIcon[]>([]);
const announcement = ref('');
async function commitOne(icon: AiConversationIcon) {
  remember();
  const target = await settled(icon);
  if (target && !target.committedIconId) committing.value = [target];
}
async function commitPicked() {
  remember();
  await studio.tuning.flush();
  committing.value = picked.value;
}
function closeCommit() {
  committing.value = [];
  restore();
}
function written(count: number) {
  announcement.value = `已加入草稿 ${count} 个`;
  emit('refresh');
}
// 结果不明时先回项目核对，不在这里重发。
function review() {
  committing.value = [];
  emit('refresh');
  emit('close');
}
// 弹窗关闭后焦点回到打开它的按钮，按钮已消失时回到输入栏。
let opener: Element | null = null;
function remember() {
  opener = document.activeElement;
}
function restore() {
  void nextTick(() => {
    if (opener instanceof HTMLElement && opener.isConnected && !opener.matches(':disabled')) opener.focus({ preventScroll: true });
    else composer.value?.focus();
    opener = null;
  });
}

const model = computed(() => studio.request.model);
const effort = computed(() => effortOptions().find(option => option.value === studio.request.effort)?.label ?? '默认');
const estimate = computed(() => estimateTimeline(studio.messages, studio.memory,
  { icons: studio.icons, focus: studio.view.focusId, compare: studio.view.compareIds }, model.value?.instructionTokens));
const reserve = computed(() => (model.value?.reasoningReserve?.[validEffort(studio.request.effort) ?? 'default'] ?? 0) + outputReserve('chat'));
const meter = computed(() => contextMeter(estimate.value, model.value?.contextLimit ?? model.value?.contextReference?.context,
  model.value ? reserve.value : undefined));
// 只有部署配置的容量会被服务端拦下。还有旧对话可以整理时交给服务端压缩，不提前拦截。
const over = computed(() => estimate.value.turns < 2 && contextMeter(estimate.value, model.value?.contextLimit, reserve.value).tone === 'overflow');
const contextOpen = ref(false);
watch(over, value => { if (value) contextOpen.value = true; });
watch(() => studio.request.failure, value => { if (value === 'context_limit') contextOpen.value = true; });

const elsewhere = computed(() => studio.list.find(item => item.id === studio.elsewhere));
const problem = computed(() => (studio.problem?.id === studio.openId ? studio.problem.text : ''));
function recall() {
  studio.draft = studio.view.recall;
  studio.view.recall = '';
  composer.value?.focus();
}
function configure() {
  void router.push({ path: '/admin', query: { tab: 'ai', returnTo: `/workbench/${props.project.id}/draft?openCreator=ai` } });
}

// 下拉框会在自己的按键处理里先关闭，冒泡到这里时已查不到。捕获阶段先记下，同一次 Esc 只关闭最上层。
let layered = false;
function noteLayer(event: KeyboardEvent) {
  layered = event.key === 'Escape' && hasActivePopperLayer(document);
}
function escape(event: KeyboardEvent) {
  if (!props.visible || layered || !shouldCloseOverlayOnEscape(event, 'drawer')) return;
  if (contextOpen.value) {
    contextOpen.value = false;
    dock.value?.focus();
  } else if (studio.view.compareOpen) studio.view.compareOpen = false;
  else if (drawer.value) panels.closeDrawer();
  else return;
  event.preventDefault();
}
onMounted(() => {
  window.addEventListener('keydown', noteLayer, true);
  window.addEventListener('keydown', escape);
  void studio.start();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', noteLayer, true);
  window.removeEventListener('keydown', escape);
});

const leaveMessage = computed(() => (studio.turnId
  ? '正在画的内容会停止，已经画好的图标会留在对话记录里。还没发送的文字不会保留。'
  : '还没发送的文字不会保留。对话和已经画好的图标都已保存，下次可以接着聊。'));
defineExpose({
  dirty: computed(() => studio.dirty), leaveMessage, discard: () => studio.discard(),
  leftOpen: left, rightOpen: right, toggle: panels.toggle,
});
</script>
<template>
  <div class="ai-workspace" data-testid="ai-workspace">
    <div class="tl-body" :class="{ 'left-closed': !left, 'right-closed': !right }">
      <aside class="tl-rail" aria-label="历史对话列表" :inert="!left">
        <div class="tl-rail-inner">
          <AiSessionRail :studio="studio" @open="openSession" @create="createSession" @archive="archive" @remove="askRemove" @close="panels.close('left')" />
        </div>
      </aside>
      <section class="tl-center" :class="{ 'specimen-surface-dark': studio.dark }" aria-label="对话时间线" :inert="drawer">
        <div v-if="studio.restored" class="restore-banner" role="status">
          <span>已恢复上次对话进度</span><button type="button" class="btn btn-xs" @click="studio.restored = false">知道了</button>
        </div>
        <div v-if="studio.state !== 'ready'" class="reading">
          <p v-if="studio.state === 'loading'" role="status">正在读取对话…</p>
          <template v-else>
            <p role="alert">没有读取到这段对话，请重试。</p>
            <button type="button" class="btn" @click="studio.reload()">重新读取</button>
          </template>
        </div>
        <AiNewSessionStage v-else-if="fresh" v-model:style="studio.view.style" v-model:reference-id="studio.view.referenceId"
          :project="project" :icons="icons" :disabled="!studio.ready" @send="studio.send($event)" />
        <AiConversation v-else ref="conversation" :studio="studio" :locked="frozen" @focus="focusIcon" @compare="compare" @reselect="composer?.search()" />
        <AiDraftPickTray v-if="picked.length" :icons="picked" :locked="frozen" @locate="locate" @remove="studio.togglePick"
          @clear="studio.view.pickIds = []" @commit="commitPicked" />
        <AiCompareDrawer v-if="compared.length" v-model:open="studio.view.compareOpen" :icons="compared" :pick-ids="studio.view.pickIds" :locked="frozen"
          @locate="locate" @pick="studio.togglePick" @mention="mention" @remove="studio.toggleCompare" />
        <AiContextDock ref="dock" v-model:open="contextOpen" class="context" :meter="meter" :model="model?.displayName || model?.model" :effort="effort"
          :configured="!!model?.contextLimit" :reference="model?.contextReference" :compressed="studio.memory.through > 0" :blocked="over" />
        <div v-if="studio.view.recall" class="bar warn" data-testid="ai-recall">
          <span class="clip">上次输入 · {{ studio.view.recall }}</span>
          <button type="button" class="btn btn-xs" :disabled="!!studio.draft.trim()" :title="studio.draft.trim() ? '先清空或发送当前输入' : undefined" @click="recall">找回输入</button>
        </div>
        <div v-if="problem" class="bar danger" role="alert">
          <span>{{ problem }}</span>
          <button type="button" class="dismiss" aria-label="关闭提示" @click="studio.problem = undefined"><AppIcon name="close" :size="12" /></button>
        </div>
        <div v-if="studio.archived" class="bar" data-testid="ai-archived-bar">
          <span>这段对话已归档，只能查看。</span>
          <button type="button" class="btn btn-xs" @click="studio.conversation && archive(studio.conversation, false)">恢复对话</button>
        </div>
        <div v-else-if="studio.elsewhere" class="bar" role="status">
          <span class="clip">「{{ elsewhere?.title ?? '另一段对话' }}」还在处理，完成或停止后再发送</span>
          <button v-if="elsewhere" type="button" class="btn btn-xs" @click="openSession(elsewhere.id)">去看看</button>
          <button type="button" class="btn btn-xs" @click="studio.stop()">停止</button>
        </div>
        <div v-else-if="studio.remote" class="bar" role="status"><span>这段对话正在其他页面处理，完成后可继续。</span></div>
        <div v-else-if="!model && !studio.request.loading" class="bar danger" role="alert" data-testid="ai-disabled-notice">
          <span>{{ studio.request.error || 'AI 服务暂不可用，请联系管理员启用模型。' }}</span>
          <button type="button" class="btn btn-xs" @click="studio.request.load()">刷新</button>
          <button v-if="auth.isAdmin" type="button" class="btn btn-xs" @click="configure">前往 AI 配置</button>
        </div>
        <AiComposer ref="composer" :studio="studio" :over="over" @blocked="contextOpen = true" />
      </section>
      <aside class="tl-inspector" :aria-label="tab === 'debug' ? '请求诊断 Debug' : '图标预览与操作'" :inert="!right">
        <div class="tl-inspector-inner">
          <AiRightInspector v-model:tab="tab" :studio="studio" :project="project" :reference="reference" :meter="meter" :effort="effort"
            @close="panels.close('right')" @compare="compare" @mention="mention" @locate="locate" @commit="commitOne" @refine="narrow && panels.closeDrawer()" />
        </div>
      </aside>
      <div v-if="drawer" class="tl-mask" aria-hidden="true" @click="panels.closeDrawer()" />
    </div>
    <p class="visually-hidden" role="status">{{ announcement }}</p>
    <AiBatchCommitModal v-if="committing.length" :project="project" :selected="committing" :icons="studio.icons" :existing="icons" :locked="locked"
      :commit="items => studio.commit({ items, groupId })" :reload="studio.reload" @close="closeCommit" @written="written" @review="review" />
    <RModal :open="!!removing" title="删除这段对话？" size="xs" :closable="!removeBusy" @close="closeRemove">
      <p v-if="removeError" class="form-error" role="alert">{{ removeError }}</p>
      <p class="remove-note">「{{ removing?.title }}」的全部消息和 {{ removing?.iconCount }} 个图标会一起删除，无法恢复。已经加入草稿的图标不受影响。</p>
      <p class="remove-note">只是暂时不看，可以改用归档。</p>
      <template #footer>
        <RButton :disabled="removeBusy" @click="closeRemove">取消</RButton>
        <RButton variant="danger" :disabled="removeBusy" data-testid="ai-session-remove-confirm" @click="confirmRemove">{{ removeBusy ? '删除中…' : '确认删除对话' }}</RButton>
      </template>
    </RModal>
  </div>
</template>
<style scoped>
.ai-workspace { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.tl-body {
  --left-w: 204px;
  --right-w: 332px;
  position: relative; flex: 1; min-height: 0; display: grid; overflow: hidden;
  grid-template-columns: var(--left-w) minmax(0, 1fr) var(--right-w); grid-template-rows: minmax(0, 1fr);
  transition: grid-template-columns 200ms cubic-bezier(.22, 1, .36, 1);
}
.left-closed { --left-w: 0px; }
.right-closed { --right-w: 0px; }
/* 内层定宽，收起过程中文字不会被挤到换行。 */
.tl-rail, .tl-inspector { min-width: 0; min-height: 0; overflow: hidden; background: var(--bg); }
.tl-rail { border-right: 1px solid var(--line); }
.tl-inspector { border-left: 1px solid var(--line); }
.left-closed .tl-rail, .right-closed .tl-inspector { border-width: 0; }
.tl-rail-inner { width: 204px; height: 100%; }
.tl-inspector-inner { width: 332px; height: 100%; }
.tl-center { min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--bg); }
.context { flex: none; }
.restore-banner {
  flex: none; display: flex; align-items: center; justify-content: center; gap: 12px; min-height: 32px; padding: 3px 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--mint) 40%, var(--line)); background: var(--mint-soft); font-size: 12px; color: var(--mint);
}
.reading { flex: 1; min-height: 150px; display: grid; place-content: center; justify-items: center; gap: 12px; font-size: 13px; color: var(--ink-2); }
.reading p { margin: 0; }
.bar { flex: none; display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 4px 14px; border-top: 1px solid var(--line); background: var(--bg-subtle); font-size: 12px; line-height: 1.5; color: var(--ink-2); }
.bar > span { flex: 1; min-width: 0; }
.bar .clip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar .btn { flex: none; }
.bar.warn { border-top-color: color-mix(in srgb, var(--warn) 50%, var(--line)); background: var(--warn-soft); color: var(--ink); }
.bar.danger { border-top-color: color-mix(in srgb, var(--danger) 50%, var(--line)); background: var(--danger-soft); color: var(--danger); }
.dismiss { flex: none; width: 24px; height: 24px; display: grid; place-items: center; color: inherit; }
.dismiss:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.remove-note { margin: 0; font-size: 13px; line-height: 1.7; color: var(--ink-2); overflow-wrap: anywhere; }
@media (max-width: 1120px) {
  .tl-body { --right-w: 308px; }
  .right-closed { --right-w: 0px; }
  .tl-inspector-inner { width: 308px; }
}
/* 窄屏时两侧改为抽屉，盖在时间线上，不改变它的宽度。 */
@media (max-width: 820px) {
  .tl-body { grid-template-columns: minmax(0, 1fr); transition: none; }
  .tl-center { grid-area: 1 / 1; }
  .tl-rail, .tl-inspector { position: absolute; inset-block: 0; z-index: 75; transition: transform 200ms cubic-bezier(.22, 1, .36, 1), visibility 200ms; }
  .tl-rail { left: 0; }
  .tl-inspector { right: 0; }
  .left-closed .tl-rail { transform: translateX(-100%); visibility: hidden; }
  .right-closed .tl-inspector { transform: translateX(100%); visibility: hidden; }
  .tl-inspector-inner { width: min(296px, calc(100vw - 44px)); }
  .tl-mask { position: absolute; inset: 0; z-index: 74; background: var(--mask); }
  .bar { padding-inline: 10px; }
}
@media (prefers-reduced-motion: reduce) { .tl-body, .tl-rail, .tl-inspector { transition-duration: .01ms; } }
</style>
