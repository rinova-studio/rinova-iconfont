<script setup lang="ts">
import type {
  AdminIconifyCatalogItem,
  AiCandidate,
  AiStatusResponse,
  CopyAnalyzeItemResult,
  GroupItem,
  IconItem,
  IconLibrarySourceKind,
  IconSourceItem,
  ImportBatchAnalysisItem,
  ImportSourceMetaInput,
  ProjectSummary,
  ReleaseIconItem,
  ReleaseSummary,
  SourceIconItem,
} from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { effortOptions, restoreEffort, saveEffort, validEffort } from './reasoning-effort';
import { aiApi } from '../../api/ai';
import { projectsApi } from '../../api/projects';
import { catalogAction, filterCatalog } from './iconify-catalog';
import { sourcesApi } from '../../api/sources';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatVersionLabel } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import RSlider from '../base/RSlider.vue';
import SvgGlyph from '../SvgGlyph.vue';

export type CreatorAddTab = 'ai' | 'svg' | 'external' | 'project';
export type CreatorEditTab = 'ai-adjust' | 'manual';

interface CanvasSnapshot {
  svg: string;
  scale: number;
  offsetXPx: number;
  offsetYPx: number;
  rotate: 0 | 90 | 180 | 270;
}

interface StagedIconDraft {
  clientKey: string;
  displayName: string;
  slug: string;
  svg: string;
  sourceKind: 'ai' | 'local-upload' | IconLibrarySourceKind;
  sourceName: string;
  originalId?: string;
  license?: string;
  analysis?: ImportBatchAnalysisItem;
  action: 'create' | 'overwrite' | 'skip';
  confirmHistorySlug?: boolean;
  confirmDuplicateGraphic?: boolean;
}

const CHECKLIST_CONFLICT_OPTIONS: SelectOption[] = [
  { value: 'create', label: '改名新增' },
  { value: 'overwrite', label: '覆盖已有' },
  { value: 'skip', label: '跳过' },
];

function copyConflictOptions(status: CopyAnalyzeItemResult['status']): SelectOption[] {
  const options: SelectOption[] = [];
  if (status === 'duplicate_graphic' || status === 'history_slug') {
    options.push({ value: 'copy', label: '确认复制' });
  }
  options.push({ value: 'rename', label: '改名复制' });
  options.push({ value: 'skip', label: '跳过' });
  return options;
}

function pctToPx(pct: number): number {
  return Math.round(((pct / 100) * 24) * 4) / 4;
}

function pxToPct(px: number): number {
  return Number(((px / 24) * 100).toFixed(2));
}

function normalizeRotate(val?: number): 0 | 90 | 180 | 270 {
  if (val === 90 || val === 180 || val === 270) {
    return val;
  }
  return 0;
}

const props = withDefaults(
  defineProps<{
    project: ProjectSummary;
    groups: GroupItem[];
    existingIcons: IconItem[];
    mode: 'add' | 'edit';
    initialTab?: CreatorAddTab | CreatorEditTab;
    targetIcon?: IconItem | null;
    defaultGroupId?: string | null;
  }>(),
  {
    initialTab: 'ai',
    targetIcon: null,
    defaultGroupId: null,
  },
);

const emit = defineEmits<{
  close: [];
  saved: [createdOrUpdatedCount: number];
}>();

const auth = useAuthStore();
const router = useRouter();
const toast = useToastStore();

// Active rail tab
const activeAddTab = ref<CreatorAddTab>(
  props.mode === 'add' &&
    (props.initialTab === 'ai' ||
      props.initialTab === 'svg' ||
      props.initialTab === 'external' ||
      props.initialTab === 'project')
    ? props.initialTab
    : 'ai',
);
const activeEditTab = ref<CreatorEditTab>(
  props.mode === 'edit' && props.initialTab === 'manual' ? 'manual' : 'ai-adjust',
);

const isAiSkin = computed(
  () =>
    (props.mode === 'add' && activeAddTab.value === 'ai') ||
    (props.mode === 'edit' && activeEditTab.value === 'ai-adjust'),
);

// AI state
const aiStatus = ref<AiStatusResponse>({
  enabled: false,
  mode: 'cloud',
  provider: 'openai',
  model: '',
});
const aiStatusLoading = ref(true);
const effortUser = computed(() => auth.user?.id ?? '');
const effortChoices = computed(() => effortOptions(aiStatus.value));
const selectedEffort = ref('');
watch([effortUser, () => aiStatus.value.model, () => aiStatus.value.mode, () => aiStatus.value.provider,
  () => aiStatus.value.reasoningEfforts?.join(',')], () => {
  selectedEffort.value = restoreEffort(effortUser.value, aiStatus.value) ?? '';
}, { immediate: true, flush: 'sync' });

function chooseEffort(value: string) {
  selectedEffort.value = validEffort(aiStatus.value, value) ?? '';
  saveEffort(effortUser.value, aiStatus.value, selectedEffort.value);
}

const aiPrompt = ref('');
const promptTextareaRef = ref<HTMLTextAreaElement | null>(null);
const aiStyleHint = ref('线性 1.75px 极简几何，统一 24×24 网格');
const referenceIconId = ref('');
const aiGenerating = ref(false);
const submittedPrompt = ref('');
const generationStatus = ref('');
const designSummary = ref('');
const acceptedCount = ref(0);
const rejectedCount = ref(0);
let generation: AbortController | undefined;
const elapsedSeconds = ref(0);
watch(aiGenerating, (pending, _, onCleanup) => {
  if (!pending) return;
  const start = performance.now();
  elapsedSeconds.value = 0;
  const timer = window.setInterval(() => {
    elapsedSeconds.value = Math.floor((performance.now() - start) / 1000);
  }, 1000);
  onCleanup(() => window.clearInterval(timer));
}, { flush: 'sync' });
const aiError = ref('');
const candidates = ref<AiCandidate[]>([]);
const activeCandidateId = ref<string | null>(null);

// 24x24 interactive canvas state (in 24px units for X/Y, mapped to % on save)
const canvasSvg = ref('');
const canvasOriginSvg = ref('');
const canvasHistory = ref<CanvasSnapshot[]>([]);
const compareBefore = ref(false);
const canvasOffsetXPx = ref(0);
const canvasOffsetYPx = ref(0);
const canvasScale = ref(100);
const canvasRotate = ref<0 | 90 | 180 | 270>(0);
const editDisplayName = ref('');
const draggingCanvas = ref(false);
const dragStart = ref<{
  x: number;
  y: number;
  ox: number;
  oy: number;
  pushed: boolean;
} | null>(null);

// Region selection & before/after proposal on 24x24 grid
const regionMode = ref(false);
const regionRect = ref<{ x: number; y: number; width: number; height: number } | null>(null);
const regionStart = ref<{ x: number; y: number } | null>(null);
const regionInstruction = ref('');
const regionBusy = ref(false);
const regionError = ref('');
const pendingRegionSvg = ref<string | null>(null);
const canvasEl = ref<HTMLElement | null>(null);

// Edit mode save
const savingEdit = ref(false);
const savingAsNew = ref(false);
const editSaveError = ref('');

// Local SVG import (with real drag & drop)
const svgPasteCode = ref('');
const svgPasteName = ref('');
const svgDragOver = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

// External library import + inline custom library
const externalSources = ref<IconSourceItem[]>([]);
const selectedSourceFilter = ref<string>('__all__');
const externalQuery = ref('');
const externalSearching = ref(false);
const externalResults = ref<SourceIconItem[]>([]);
const externalSelectedKeys = ref<string[]>([]);
const externalFetching = ref(false);
const externalError = ref('');

const externalInput = ref<HTMLInputElement>();
const sourcesLoading = ref(false);
const sourcesError = ref('');
const offlineMode = ref(false);
const catalogOpen = ref(false);
const catalogInput = ref<HTMLInputElement>();
const catalogQuery = ref('');
const catalogItems = ref<AdminIconifyCatalogItem[]>([]);
const catalogLoading = ref(false);
const catalogError = ref('');
const choosingPrefix = ref('');
const catalogMatches = computed(() => filterCatalog(catalogItems.value, catalogQuery.value));
let searchVersion = 0;

function resetExternalResults() {
  searchVersion++;
  externalSearching.value = false;
  externalResults.value = [];
  externalSelectedKeys.value = [];
  externalError.value = '';
}

watch(selectedSourceFilter, resetExternalResults, { flush: 'sync' });

const customSourceOpen = ref(false);
const customSourceMode = ref<'url' | 'json' | 'zip'>('url');
const customSourceUrl = ref('');
const customSourceBusy = ref(false);
const customSourceError = ref('');
const customFileInputRef = ref<HTMLInputElement | null>(null);

// Cross-project import
const otherProjects = ref<ProjectSummary[]>([]);
const otherProjectQuery = ref('');
const sourceProjectId = ref('');
const sourceScope = ref<'draft' | string>('draft');
const sourceReleases = ref<ReleaseSummary[]>([]);
const sourceIcons = ref<
  Array<{ id: string; slug: string; displayName: string; svg: string; updatedAt?: number }>
>([]);
const sourceIconsLoading = ref(false);
const sourceIconSearch = ref('');
const pickedSourceIconIds = ref<string[]>([]);
const copyAnalyzing = ref(false);
const copyCommitting = ref(false);
const copyAnalysis = ref<CopyAnalyzeItemResult[] | null>(null);
const copyActions = ref<Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }>>({});
const copyError = ref('');

// Shared import checklist (for AI / SVG / External)
const stagedItems = ref<StagedIconDraft[]>([]);
const targetGroupId = ref<string>(props.defaultGroupId ?? '');
const analyzingChecklist = ref(false);
const committingChecklist = ref(false);
const checklistError = ref('');

const referenceIconOptions = computed<SelectOption[]>(() => [
  { value: '', label: '不参考，直接按描述生成' },
  ...props.existingIcons.map((icon) => ({
    value: icon.id,
    label: `${icon.displayName} (${icon.slug})`,
  })),
]);

const externalSourceFilterOptions = computed<SelectOption[]>(() => [
  { value: '__all__', label: `全部已启用图库 (${externalSources.value.length})` },
  ...externalSources.value.map((s) => ({
    value: s.id,
    label: s.name,
  })),
]);

const sourceScopeOptions = computed<SelectOption[]>(() => [
  { value: 'draft', label: '项目草稿区' },
  ...sourceReleases.value.map((rel) => ({
    value: rel.id,
    label: `已发布 ${formatVersionLabel(rel.version)} (${rel.iconCount})`,
  })),
]);

const targetGroupOptions = computed<SelectOption[]>(() => [
  { value: '', label: '入库到：未分组' },
  ...props.groups.map((g) => ({
    value: g.id,
    label: `入库到：${g.name}`,
  })),
]);

const aiDisabledView = computed(
  () => isAiSkin.value && !aiStatusLoading.value && !aiStatus.value.enabled,
);

const hasUnsavedWork = computed(() => {
  if (stagedItems.value.length > 0 || Boolean(pendingRegionSvg.value)) {
    return true;
  }
  if (canvasHistory.value.length > 0) {
    return true;
  }
  if (props.mode === 'edit' && props.targetIcon) {
    const t = props.targetIcon.transform;
    return (
      canvasSvg.value !== canvasOriginSvg.value ||
      editDisplayName.value.trim() !== props.targetIcon.displayName ||
      Math.round(canvasScale.value) !== Math.round(t.scale) ||
      Math.abs(pxToPct(canvasOffsetXPx.value) - t.offsetX) > 0.05 ||
      Math.abs(pxToPct(canvasOffsetYPx.value) - t.offsetY) > 0.05 ||
      canvasRotate.value !== normalizeRotate(t.rotate)
    );
  }
  return false;
});

function discardUnsavedWork(): void {
  stagedItems.value = [];
  pendingRegionSvg.value = null;
  canvasHistory.value = [];
  initEditCanvas();
}

defineExpose({
  hasUnsavedWork,
  discardUnsavedWork,
});

function slugifyFallback(name: string, index: number): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || `icon-${Date.now().toString(36).slice(-4)}-${index + 1}`;
}

function captureSnapshot(): CanvasSnapshot {
  return {
    svg: canvasSvg.value,
    scale: canvasScale.value,
    offsetXPx: canvasOffsetXPx.value,
    offsetYPx: canvasOffsetYPx.value,
    rotate: canvasRotate.value,
  };
}

function pushCanvasHistory(): void {
  if (!canvasSvg.value) {
    return;
  }
  canvasHistory.value.push(captureSnapshot());
  if (canvasHistory.value.length > 40) {
    canvasHistory.value.shift();
  }
}

function initEditCanvas(): void {
  if (props.mode === 'edit' && props.targetIcon) {
    const baseSvg =
      props.targetIcon.monochromeSvg && props.targetIcon.mode === 'font'
        ? props.targetIcon.monochromeSvg
        : props.targetIcon.originalSvg;
    canvasSvg.value = baseSvg;
    canvasOriginSvg.value = baseSvg;
    canvasHistory.value = [];
    editDisplayName.value = props.targetIcon.displayName;
    canvasOffsetXPx.value = pctToPx(props.targetIcon.transform.offsetX ?? 0);
    canvasOffsetYPx.value = pctToPx(props.targetIcon.transform.offsetY ?? 0);
    canvasScale.value = Math.min(130, Math.max(60, Math.round(props.targetIcon.transform.scale ?? 100)));
    canvasRotate.value = normalizeRotate(props.targetIcon.transform.rotate);
    regionRect.value = null;
    pendingRegionSvg.value = null;
    compareBefore.value = false;
    regionMode.value = activeEditTab.value === 'ai-adjust';
  }
}

watch(
  () => props.targetIcon?.id,
  () => initEditCanvas(),
  { immediate: true },
);

watch([activeAddTab, () => aiStatus.value.enabled], async ([tab, enabled]) => {
  if (props.mode === 'add' && tab === 'ai' && enabled) {
    await nextTick();
    promptTextareaRef.value?.focus();
  }
});

watch(activeEditTab, (tab) => {
  if (tab === 'ai-adjust' && aiStatus.value.enabled) {
    regionMode.value = true;
  } else if (tab === 'manual') {
    regionMode.value = false;
  }
});

async function loadAiStatus(): Promise<void> {
  aiStatusLoading.value = true;
  try {
    aiStatus.value = await aiApi.getStatus();
  } catch {
    aiStatus.value = { enabled: false, mode: 'cloud', provider: 'openai', model: '' };
  } finally {
    aiStatusLoading.value = false;
    if (props.mode === 'add' && activeAddTab.value === 'ai' && aiStatus.value.enabled) {
      await nextTick();
      promptTextareaRef.value?.focus();
    }
  }
}

async function loadExternalSources(): Promise<void> {
  sourcesLoading.value = true;
  sourcesError.value = '';
  try {
    const res = await sourcesApi.listMine();
    offlineMode.value = res.offlineMode;
    externalSources.value = res.sources.filter((s) => s.enabled);
  } catch (error) {
    sourcesError.value = formatErrorMessage(error, '加载已启用图库失败');
  } finally {
    sourcesLoading.value = false;
  }
}

async function loadCatalog() {
  if (catalogLoading.value || offlineMode.value) return;
  catalogLoading.value = true;
  catalogError.value = '';
  catalogItems.value = [];
  try {
    catalogItems.value = (await sourcesApi.listCatalog('')).items;
  } catch (error) {
    catalogError.value = formatErrorMessage(error, '加载 Iconify 目录失败');
  } finally {
    catalogLoading.value = false;
  }
}

async function toggleCatalog() {
  catalogOpen.value = !catalogOpen.value;
  if (!catalogOpen.value) return;
  customSourceOpen.value = false;
  catalogQuery.value = '';
  void loadCatalog();
  await nextTick();
  catalogInput.value?.focus();
}

async function chooseLibrary(item: AdminIconifyCatalogItem) {
  const action = catalogAction(item);
  if (choosingPrefix.value || offlineMode.value || action === 'unavailable') return;
  choosingPrefix.value = item.prefix;
  catalogError.value = '';
  try {
    let id = item.sourceId;
    if (action === 'enable') {
      const { source } = await sourcesApi.enableIconify(item.prefix);
      id = source.id;
      item.enabled = true;
      item.sourceId = id;
      externalSources.value = [...externalSources.value.filter(s => s.id !== id), source];
      toast.show(`已启用「${source.name}」`);
    }
    if (action === 'enable' || !externalSources.value.some(s => s.id === id)) {
      await loadExternalSources();
    }
    if (!id || !externalSources.value.some(s => s.id === id)) {
      catalogError.value = '图库列表已变化，请刷新目录后重试';
      return;
    }
    selectedSourceFilter.value = id;
    catalogOpen.value = false;
    await nextTick();
    externalInput.value?.focus();
    externalInput.value?.select();
  } catch (error) {
    catalogError.value = formatErrorMessage(error, '启用图库失败');
  } finally {
    choosingPrefix.value = '';
  }
}

async function loadOtherProjects(): Promise<void> {
  try {
    const res = await projectsApi.list('');
    otherProjects.value = res.projects.filter((p) => p.id !== props.project.id);
  } catch {
    void 0;
  }
}

function goAdminAiConfig(): void {
  const returnTo =
    props.mode === 'edit' && props.targetIcon
      ? `/workbench/${props.project.id}/draft?openCreator=ai-adjust&icon=${encodeURIComponent(props.targetIcon.slug)}`
      : `/workbench/${props.project.id}/draft?openCreator=ai`;
  void router.push({
    path: '/admin',
    query: {
      tab: 'ai',
      returnTo,
    },
  });
}

function stopGeneration() {
  if (!generation) return;
  generation.abort();
  generation = undefined;
  aiGenerating.value = false;
  generationStatus.value = '已停止生成';
}

watch([activeAddTab, () => props.mode, () => props.project.id], stopGeneration, { flush: 'sync' });
onBeforeUnmount(stopGeneration);

async function generateCandidates(): Promise<void> {
  if (generation || !aiPrompt.value.trim()) return;
  const controller = new AbortController();
  generation = controller;
  aiError.value = '';
  submittedPrompt.value = aiPrompt.value.trim();
  const style = aiStyleHint.value.trim() || undefined;
  const reference = referenceIconId.value || undefined;
  generationStatus.value = '正在确认模型';
  designSummary.value = '';
  acceptedCount.value = 0;
  rejectedCount.value = 0;
  aiGenerating.value = true;
  try {
    // 管理员可能在另一个窗口切换模型。生成前刷新能力，停止时一并取消。
    const current = await aiApi.getStatus(controller.signal);
    if (generation !== controller) return;
    aiStatus.value = current;
    const reasoningEffort = validEffort(current, selectedEffort.value);
    generationStatus.value = '正在提交描述';
    await aiApi.streamGeneration({
      ...(reasoningEffort ? { reasoningEffort } : {}),
      prompt: submittedPrompt.value,
      style,
      count: 4,
      projectId: props.project.id,
      referenceIconId: reference,
    }, controller.signal, event => {
      if (generation !== controller) return;
      switch (event.type) {
        case 'started':
          generationStatus.value = '正在连接模型';
          break;
        case 'connected':
          generationStatus.value = '模型已连接，等待回复';
          break;
        case 'activity':
          generationStatus.value = '模型正在回复';
          break;
        case 'candidates':
          generationStatus.value = '正在接收图标方案';
          break;
        case 'concept':
          designSummary.value = event.text;
          break;
        case 'candidate':
          acceptedCount.value++;
          if (acceptedCount.value === 1) {
            candidates.value = [event.candidate];
            selectCandidate(event.candidate);
          } else {
            candidates.value.push(event.candidate);
          }
          break;
        case 'rejected':
          rejectedCount.value++;
          break;
        case 'done':
          rejectedCount.value = event.rejectedCount;
          generationStatus.value = '生成完成';
          break;
      }
    });
  } catch (error) {
    if (generation !== controller) return;
    generationStatus.value = '生成未完成';
    aiError.value = formatErrorMessage(error, 'AI 生成失败，请调整描述或稍后重试');
  } finally {
    if (generation === controller) {
      generation = undefined;
      aiGenerating.value = false;
    }
  }
}

function selectCandidate(cand: AiCandidate): void {
  activeCandidateId.value = cand.id;
  canvasSvg.value = cand.svg;
  canvasOriginSvg.value = cand.svg;
  canvasHistory.value = [];
  canvasOffsetXPx.value = 0;
  canvasOffsetYPx.value = 0;
  canvasScale.value = 100;
  canvasRotate.value = 0;
  regionRect.value = null;
  pendingRegionSvg.value = null;
  compareBefore.value = false;
  regionError.value = '';
}

function pointerToGrid(event: PointerEvent): { x: number; y: number } {
  const box = canvasEl.value?.getBoundingClientRect();
  if (!box || box.width === 0 || box.height === 0) {
    return { x: 0, y: 0 };
  }
  const x = Math.max(0, Math.min(24, ((event.clientX - box.left) / box.width) * 24));
  const y = Math.max(0, Math.min(24, ((event.clientY - box.top) / box.height) * 24));
  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
}

function onCanvasPointerDown(event: PointerEvent): void {
  if (!canvasSvg.value || pendingRegionSvg.value) {
    return;
  }
  const target = event.currentTarget as HTMLElement | null;
  target?.setPointerCapture?.(event.pointerId);
  if (regionMode.value) {
    const pt = pointerToGrid(event);
    regionStart.value = pt;
    regionRect.value = { x: pt.x, y: pt.y, width: 0, height: 0 };
  } else {
    draggingCanvas.value = true;
    dragStart.value = {
      x: event.clientX,
      y: event.clientY,
      ox: canvasOffsetXPx.value,
      oy: canvasOffsetYPx.value,
      pushed: false,
    };
  }
}

function onCanvasPointerMove(event: PointerEvent): void {
  if (regionMode.value && regionStart.value) {
    const pt = pointerToGrid(event);
    const x = Math.min(regionStart.value.x, pt.x);
    const y = Math.min(regionStart.value.y, pt.y);
    const width = Math.abs(pt.x - regionStart.value.x);
    const height = Math.abs(pt.y - regionStart.value.y);
    regionRect.value = {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      width: Number(width.toFixed(1)),
      height: Number(height.toFixed(1)),
    };
  } else if (draggingCanvas.value && dragStart.value && canvasEl.value) {
    const box = canvasEl.value.getBoundingClientRect();
    const dxPx = event.clientX - dragStart.value.x;
    const dyPx = event.clientY - dragStart.value.y;
    const dxUnits = Math.round(((dxPx / Math.max(1, box.width)) * 24) * 4) / 4;
    const dyUnits = Math.round(((dyPx / Math.max(1, box.height)) * 24) * 4) / 4;
    const nextX = Math.max(-4, Math.min(4, Number((dragStart.value.ox + dxUnits).toFixed(2))));
    const nextY = Math.max(-4, Math.min(4, Number((dragStart.value.oy + dyUnits).toFixed(2))));
    if (!dragStart.value.pushed && (nextX !== canvasOffsetXPx.value || nextY !== canvasOffsetYPx.value)) {
      pushCanvasHistory();
      dragStart.value.pushed = true;
    }
    canvasOffsetXPx.value = nextX;
    canvasOffsetYPx.value = nextY;
  }
}

function onCanvasPointerUp(event: PointerEvent): void {
  const target = event.currentTarget as HTMLElement | null;
  if (target?.hasPointerCapture?.(event.pointerId)) {
    target.releasePointerCapture(event.pointerId);
  }
  draggingCanvas.value = false;
  dragStart.value = null;
  if (regionStart.value) {
    regionStart.value = null;
    if (regionRect.value && (regionRect.value.width < 1.5 || regionRect.value.height < 1.5)) {
      regionRect.value = null;
    }
  }
}

function onCanvasKeydown(event: KeyboardEvent): void {
  if (!canvasSvg.value || pendingRegionSvg.value) {
    return;
  }
  const step = event.shiftKey ? 1 : 0.25;
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    pushCanvasHistory();
    canvasOffsetXPx.value = Math.max(-4, Number((canvasOffsetXPx.value - step).toFixed(2)));
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    pushCanvasHistory();
    canvasOffsetXPx.value = Math.min(4, Number((canvasOffsetXPx.value + step).toFixed(2)));
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    pushCanvasHistory();
    canvasOffsetYPx.value = Math.max(-4, Number((canvasOffsetYPx.value - step).toFixed(2)));
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    pushCanvasHistory();
    canvasOffsetYPx.value = Math.min(4, Number((canvasOffsetYPx.value + step).toFixed(2)));
  }
}

async function applyRegionEdit(): Promise<void> {
  if (!canvasSvg.value || !regionRect.value) {
    regionError.value = '请先在 24×24 画布上框选需要局部修改的区域';
    return;
  }
  if (!regionInstruction.value.trim()) {
    regionError.value = '请输入选区内的局部修改说明';
    return;
  }
  regionBusy.value = true;
  regionError.value = '';
  try {
    const res = await aiApi.editRegion({
      svg: canvasSvg.value,
      selection: regionRect.value,
      prompt: regionInstruction.value.trim(),
    });
    pendingRegionSvg.value = res.svg;
    compareBefore.value = false;
  } catch (error) {
    regionError.value = formatErrorMessage(error, '局部 AI 修改失败，原稿已保持不变');
  } finally {
    regionBusy.value = false;
  }
}

function acceptRegionProposal(): void {
  if (!pendingRegionSvg.value) {
    return;
  }
  pushCanvasHistory();
  canvasSvg.value = pendingRegionSvg.value;
  pendingRegionSvg.value = null;
  toast.show('已接受局部 AI 修改');
}

function rejectRegionProposal(): void {
  pendingRegionSvg.value = null;
  toast.show('已取消本次局部修改');
}

function undoCanvasEdit(): void {
  const prev = canvasHistory.value.pop();
  if (prev) {
    canvasSvg.value = prev.svg;
    canvasScale.value = prev.scale;
    canvasOffsetXPx.value = prev.offsetXPx;
    canvasOffsetYPx.value = prev.offsetYPx;
    canvasRotate.value = prev.rotate;
    compareBefore.value = false;
  }
}

function resetCanvas(): void {
  if (canvasOriginSvg.value) {
    if (hasUnsavedWork.value) {
      pushCanvasHistory();
    }
    canvasSvg.value = canvasOriginSvg.value;
    if (props.mode === 'edit' && props.targetIcon) {
      editDisplayName.value = props.targetIcon.displayName;
      canvasScale.value = Math.min(130, Math.max(60, Math.round(props.targetIcon.transform.scale ?? 100)));
      canvasOffsetXPx.value = pctToPx(props.targetIcon.transform.offsetX ?? 0);
      canvasOffsetYPx.value = pctToPx(props.targetIcon.transform.offsetY ?? 0);
      canvasRotate.value = normalizeRotate(props.targetIcon.transform.rotate);
    } else {
      canvasScale.value = 100;
      canvasOffsetXPx.value = 0;
      canvasOffsetYPx.value = 0;
      canvasRotate.value = 0;
    }
    regionRect.value = null;
    pendingRegionSvg.value = null;
    compareBefore.value = false;
  }
}

function bakeTransformIntoSvg(
  svg: string,
  scalePct: number,
  oxPx: number,
  oyPx: number,
  rot: number,
): string {
  const scale = scalePct / 100;
  if (Math.abs(scale - 1) < 0.001 && oxPx === 0 && oyPx === 0 && rot === 0) {
    return svg;
  }
  const cx = 12;
  const cy = 12;
  const rotPart = rot !== 0 ? ` rotate(${rot})` : '';
  return svg.replace(
    /(<svg\b[^>]*>)([\s\S]*?)(<\/svg>)/i,
    `$1<g transform="translate(${(cx + oxPx).toFixed(2)} ${(cy + oyPx).toFixed(2)})${rotPart} scale(${scale.toFixed(3)}) translate(${(-cx).toFixed(2)} ${(-cy).toFixed(2)})">$2</g>$3`,
  );
}

function stageActiveCandidate(): void {
  if (pendingRegionSvg.value) {
    regionError.value = '请先确认「接受修改」或「取消修改」后再加入清单';
    return;
  }
  const cand = candidates.value.find((c) => c.id === activeCandidateId.value);
  if (!canvasSvg.value) {
    return;
  }
  const finalSvg = bakeTransformIntoSvg(
    canvasSvg.value,
    canvasScale.value,
    canvasOffsetXPx.value,
    canvasOffsetYPx.value,
    canvasRotate.value,
  );
  const name = cand?.name || aiPrompt.value.trim().slice(0, 18) || 'AI 图标';
  const slug = cand?.suggestedSlug || slugifyFallback(name, stagedItems.value.length);
  stagedItems.value.push({
    clientKey: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    displayName: name,
    slug,
    svg: finalSvg,
    sourceKind: 'ai',
    sourceName: 'AI 创作',
    license: 'Team-Owned (AI Generated)',
    action: 'create',
  });
  toast.show(`已加入待入库清单：${name}`);
}

async function saveEditToExistingIcon(): Promise<void> {
  if (props.mode !== 'edit' || !props.targetIcon || !canvasSvg.value) {
    return;
  }
  if (pendingRegionSvg.value) {
    editSaveError.value = '存在待确认的 AI 局部修改，请先点击「接受修改」或「取消修改」';
    return;
  }
  savingEdit.value = true;
  editSaveError.value = '';
  try {
    let latestVersion = props.targetIcon.version;
    const nextName = editDisplayName.value.trim() || props.targetIcon.displayName;
    if (nextName !== props.targetIcon.displayName) {
      const updated = await projectsApi.updateIcon(props.project.id, props.targetIcon.id, {
        displayName: nextName,
        expectedVersion: latestVersion,
      });
      latestVersion = updated.icon.version;
    }
    if (canvasSvg.value !== canvasOriginSvg.value) {
      const replaced = await projectsApi.replaceIcon(props.project.id, props.targetIcon.id, {
        svg: canvasSvg.value,
        expectedVersion: latestVersion,
      });
      latestVersion = replaced.icon.version;
    }
    const nextOffsetX = pxToPct(canvasOffsetXPx.value);
    const nextOffsetY = pxToPct(canvasOffsetYPx.value);
    const nextScale = Math.round(canvasScale.value);
    if (
      Math.abs(nextScale - props.targetIcon.transform.scale) > 0.001 ||
      Math.abs(nextOffsetX - props.targetIcon.transform.offsetX) > 0.01 ||
      Math.abs(nextOffsetY - props.targetIcon.transform.offsetY) > 0.01 ||
      canvasRotate.value !== normalizeRotate(props.targetIcon.transform.rotate)
    ) {
      await projectsApi.updateTransform(props.project.id, props.targetIcon.id, {
        transform: {
          ...props.targetIcon.transform,
          scale: nextScale,
          offsetX: nextOffsetX,
          offsetY: nextOffsetY,
          rotate: canvasRotate.value,
        },
        expectedVersion: latestVersion,
      });
    }
    canvasHistory.value = [];
    toast.show(`已保存对「${nextName}」的调整`);
    emit('saved', 1);
  } catch (error) {
    editSaveError.value = formatErrorMessage(error, '保存图标调整失败');
  } finally {
    savingEdit.value = false;
  }
}

async function saveEditAsNewIcon(): Promise<void> {
  if (props.mode !== 'edit' || !props.targetIcon || !canvasSvg.value) {
    return;
  }
  if (pendingRegionSvg.value) {
    editSaveError.value = '存在待确认的 AI 局部修改，请先点击「接受修改」或「取消修改」';
    return;
  }
  savingAsNew.value = true;
  editSaveError.value = '';
  try {
    const existingSlugs = new Set(props.existingIcons.map((i) => i.slug));
    let n = 2;
    let candidateSlug = `${props.targetIcon.slug}-v${n}`;
    while (existingSlugs.has(candidateSlug) && n < 99) {
      n += 1;
      candidateSlug = `${props.targetIcon.slug}-v${n}`;
    }
    const finalSvg = bakeTransformIntoSvg(
      canvasSvg.value,
      canvasScale.value,
      canvasOffsetXPx.value,
      canvasOffsetYPx.value,
      canvasRotate.value,
    );
    const baseName = editDisplayName.value.trim() || props.targetIcon.displayName;
    const res = await projectsApi.commitImportBatch(props.project.id, [
      {
        svg: finalSvg,
        displayName: `${baseName} 副本`,
        slug: candidateSlug,
        groupId: props.targetIcon.groupId ?? undefined,
        allowDuplicateGraphic: true,
        sourceMeta: {
          kind: 'ai',
          sourceName: '基于草稿另存',
          license: props.targetIcon.sourceMeta?.license ?? 'Team-Owned',
        },
      },
    ]);
    const ok = res.results.some((r) => r.status === 'created');
    if (!ok) {
      editSaveError.value = res.results[0]?.message || '另存为新图标失败';
      return;
    }
    canvasHistory.value = [];
    toast.show(`已另存为新图标「${candidateSlug}」`);
    emit('saved', 1);
  } catch (error) {
    editSaveError.value = formatErrorMessage(error, '另存为新图标失败');
  } finally {
    savingAsNew.value = false;
  }
}

// Local SVG file upload, drag & drop, and paste
async function handleSvgFiles(files: FileList | null): Promise<void> {
  if (!files || files.length === 0) {
    return;
  }
  let added = 0;
  for (const file of Array.from(files)) {
    if (!file.name.toLowerCase().endsWith('.svg')) {
      continue;
    }
    const text = await file.text();
    const base = file.name.replace(/\.svg$/i, '');
    stagedItems.value.push({
      clientKey: `svg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      displayName: base,
      slug: slugifyFallback(base, added),
      svg: text,
      sourceKind: 'local-upload',
      sourceName: '本地上传',
      action: 'create',
    });
    added += 1;
  }
  if (added > 0) {
    toast.show(`已加入 ${added} 个 SVG 到待入库清单`);
  } else {
    toast.show('未检测到 .svg 文件', 'danger');
  }
}

function onDropSvg(event: DragEvent): void {
  svgDragOver.value = false;
  void handleSvgFiles(event.dataTransfer?.files ?? null);
}

function addPastedSvg(): void {
  const code = svgPasteCode.value.trim();
  if (!code.includes('<svg')) {
    toast.show('请粘贴有效的 <svg>...</svg> 代码', 'danger');
    return;
  }
  const name = svgPasteName.value.trim() || `custom-${stagedItems.value.length + 1}`;
  stagedItems.value.push({
    clientKey: `paste-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    displayName: name,
    slug: slugifyFallback(name, stagedItems.value.length),
    svg: code,
    sourceKind: 'local-upload',
    sourceName: '本地粘贴',
    action: 'create',
  });
  svgPasteCode.value = '';
  svgPasteName.value = '';
  toast.show(`已加入待入库清单：${name}`);
}

// External library search, stage & inline custom source import
async function searchExternal(): Promise<void> {
  if (!externalQuery.value.trim()) {
    return;
  }
  const sourceIds =
    selectedSourceFilter.value === '__all__'
      ? externalSources.value.map((s) => s.id)
      : [selectedSourceFilter.value];
  if (sourceIds.length === 0) {
    externalError.value = '当前没有可用的外部图标库';
    return;
  }
  const version = ++searchVersion;
  externalSearching.value = true;
  externalError.value = '';
  try {
    const res = await sourcesApi.search({
      query: externalQuery.value.trim(),
      sourceIds,
      limit: 48,
      start: 0,
    });
    if (version !== searchVersion) return;
    externalResults.value = res.results;
    externalSelectedKeys.value = [];
  } catch (error) {
    if (version === searchVersion) externalError.value = formatErrorMessage(error, '外部图标检索失败');
  } finally {
    if (version === searchVersion) externalSearching.value = false;
  }
}

function toggleExternalPick(item: SourceIconItem): void {
  const key = `${item.sourceId}::${item.iconKey}`;
  if (externalSelectedKeys.value.includes(key)) {
    externalSelectedKeys.value = externalSelectedKeys.value.filter((k) => k !== key);
  } else {
    externalSelectedKeys.value = [...externalSelectedKeys.value, key];
  }
}

async function stageExternalPicked(): Promise<void> {
  if (externalSelectedKeys.value.length === 0) {
    return;
  }
  externalFetching.value = true;
  externalError.value = '';
  try {
    const picked = externalResults.value.filter((item) =>
      externalSelectedKeys.value.includes(`${item.sourceId}::${item.iconKey}`),
    );
    const bySource = new Map<string, string[]>();
    for (const item of picked) {
      const list = bySource.get(item.sourceId) ?? [];
      list.push(item.iconKey);
      bySource.set(item.sourceId, list);
    }

    let added = 0;
    for (const [sourceId, iconKeys] of bySource.entries()) {
      const res = await sourcesApi.fetchIcons({ sourceId, iconKeys });
      for (const fetched of res.icons) {
        if (!fetched.svg) {
          continue;
        }
        const slug = slugifyFallback(fetched.iconName, added);
        stagedItems.value.push({
          clientKey: `ext-${fetched.sourceId}-${fetched.iconKey}-${Date.now()}`,
          displayName: fetched.displayName || fetched.iconName,
          slug,
          svg: fetched.svg,
          sourceKind: fetched.sourceKind,
          sourceName: fetched.sourceName || fetched.sourceCode,
          originalId: fetched.originalId || fetched.iconKey,
          license: fetched.license || 'unknown',
          action: 'create',
        });
        added += 1;
      }
    }
    externalSelectedKeys.value = [];
    if (added > 0) {
      toast.show(`已拉取 ${added} 个外部图标加入待入库清单`);
    } else {
      externalError.value = '未能成功拉取所选图标的 SVG，请重试';
    }
  } catch (error) {
    externalError.value = formatErrorMessage(error, '拉取外部图标失败');
  } finally {
    externalFetching.value = false;
  }
}

async function submitCustomUrlSource(): Promise<void> {
  if (!customSourceUrl.value.trim()) {
    customSourceError.value = '请输入自定义图库 JSON 地址';
    return;
  }
  customSourceBusy.value = true;
  customSourceError.value = '';
  try {
    const res = await sourcesApi.addCustomUrl({
      baseUrl: customSourceUrl.value.trim(),
    });
    toast.show(`已导入自定义图库「${res.source.name}」`);
    customSourceUrl.value = '';
    customSourceOpen.value = false;
    await loadExternalSources();
    selectedSourceFilter.value = res.source.id;
  } catch (error) {
    customSourceError.value = formatErrorMessage(error, '添加自定义图库失败');
  } finally {
    customSourceBusy.value = false;
  }
}

async function handleCustomSourceFile(files: FileList | null): Promise<void> {
  const file = files?.[0];
  if (!file) {
    return;
  }
  customSourceBusy.value = true;
  customSourceError.value = '';
  try {
    const res =
      customSourceMode.value === 'json'
        ? await sourcesApi.uploadLocalJson(file)
        : await sourcesApi.uploadLocalZip(file);
    toast.show(`已导入本地图库「${res.source.name}」`);
    customSourceOpen.value = false;
    await loadExternalSources();
    selectedSourceFilter.value = res.source.id;
  } catch (error) {
    customSourceError.value = formatErrorMessage(error, '导入本地图库失败');
  } finally {
    customSourceBusy.value = false;
    if (customFileInputRef.value) {
      customFileInputRef.value.value = '';
    }
  }
}

// Checklist analyze & commit
function removeStaged(key: string): void {
  stagedItems.value = stagedItems.value.filter((i) => i.clientKey !== key);
}

function buildImportSourceMeta(item: StagedIconDraft): ImportSourceMetaInput | undefined {
  if (item.sourceKind === 'local-upload') {
    return undefined;
  }
  return {
    kind: item.sourceKind,
    sourceName: item.sourceName,
    originalId: item.originalId,
    license: item.license || 'unknown',
  };
}

async function analyzeAndCommitChecklist(): Promise<void> {
  if (stagedItems.value.length === 0) {
    return;
  }
  checklistError.value = '';
  analyzingChecklist.value = true;
  try {
    const analyzed = await projectsApi.analyzeImportBatch(
      props.project.id,
      stagedItems.value.map((item) => ({
        svg: item.svg,
        fileName: `${item.slug}.svg`,
        slug: item.slug,
      })),
    );

    let needsManualConfirm = false;
    stagedItems.value = stagedItems.value.map((item, idx) => {
      const result = analyzed.items[idx];
      if (!result) {
        return item;
      }
      const hasBlockers =
        !result.ok ||
        Boolean(result.analysis?.slugConflict) ||
        Boolean(result.analysis?.historyReuse) ||
        Boolean(result.analysis?.duplicateGraphic);
      if (hasBlockers) {
        needsManualConfirm = true;
      }
      return {
        ...item,
        slug: result.analysis?.suggestedSlug || item.slug,
        analysis: result,
        confirmHistorySlug: Boolean(result.analysis?.historyReuse),
        confirmDuplicateGraphic: Boolean(result.analysis?.duplicateGraphic),
      };
    });

    if (!needsManualConfirm) {
      await commitChecklist();
    } else {
      checklistError.value =
        '待入库清单中存在重名、历史标识复用或重复图形提示，请核对后点击「确认写入草稿」。';
    }
  } catch (error) {
    checklistError.value = formatErrorMessage(error, '入库前校验失败');
  } finally {
    analyzingChecklist.value = false;
  }
}

async function commitChecklist(): Promise<void> {
  const toCommit = stagedItems.value.filter((i) => i.action !== 'skip');
  if (toCommit.length === 0) {
    return;
  }
  committingChecklist.value = true;
  checklistError.value = '';
  try {
    const res = await projectsApi.commitImportBatch(
      props.project.id,
      toCommit.map((item) => ({
        svg: item.svg,
        displayName: item.displayName.trim() || item.slug,
        slug: item.slug.trim(),
        groupId: targetGroupId.value || undefined,
        replaceExisting: item.action === 'overwrite' ? true : undefined,
        confirmHistoryReuse: item.confirmHistorySlug || undefined,
        allowDuplicateGraphic: item.confirmDuplicateGraphic || undefined,
        sourceMeta: buildImportSourceMeta(item),
      })),
    );
    const createdCount = res.results.filter(
      (r) => r.status === 'created' || r.status === 'replaced',
    ).length;
    const skippedItems = res.results.filter((r) => r.status === 'skipped');
    if (createdCount > 0) {
      toast.show(`已成功写入 ${createdCount} 个图标到项目草稿`);
    }
    if (skippedItems.length > 0) {
      checklistError.value = `有 ${skippedItems.length} 项被跳过：${skippedItems[0]?.message ?? '请检查标识后重试'}`;
    } else {
      stagedItems.value = [];
      canvasHistory.value = [];
      emit('saved', createdCount);
    }
  } catch (error) {
    checklistError.value = formatErrorMessage(error, '写入项目草稿失败');
  } finally {
    committingChecklist.value = false;
  }
}

// Cross-project import tab
const filteredOtherProjects = computed(() => {
  const q = otherProjectQuery.value.trim().toLowerCase();
  if (!q) {
    return otherProjects.value;
  }
  return otherProjects.value.filter(
    (p) => p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q),
  );
});

const filteredSourceIcons = computed(() => {
  const q = sourceIconSearch.value.trim().toLowerCase();
  if (!q) {
    return sourceIcons.value;
  }
  return sourceIcons.value.filter(
    (i) => i.slug.toLowerCase().includes(q) || i.displayName.toLowerCase().includes(q),
  );
});

async function selectSourceProject(pid: string): Promise<void> {
  sourceProjectId.value = pid;
  pickedSourceIconIds.value = [];
  copyAnalysis.value = null;
  copyError.value = '';
  sourceIconsLoading.value = true;
  try {
    const relRes = await projectsApi.listReleases(pid);
    sourceReleases.value = relRes.releases;
    sourceScope.value = relRes.releases[0]?.id ?? 'draft';
    await loadSourceProjectIcons();
  } catch (error) {
    copyError.value = formatErrorMessage(error, '加载来源项目图标失败');
  } finally {
    sourceIconsLoading.value = false;
  }
}

async function loadSourceProjectIcons(): Promise<void> {
  if (!sourceProjectId.value) {
    return;
  }
  sourceIconsLoading.value = true;
  pickedSourceIconIds.value = [];
  copyAnalysis.value = null;
  try {
    if (sourceScope.value === 'draft') {
      const res = await projectsApi.listIcons(sourceProjectId.value, { page: 1, pageSize: 500 });
      sourceIcons.value = res.icons.map((icon) => ({
        id: icon.id,
        slug: icon.slug,
        displayName: icon.displayName,
        svg: icon.monochromeSvg && icon.mode === 'font' ? icon.monochromeSvg : icon.originalSvg,
        updatedAt: icon.updatedAt,
      }));
    } else {
      const res = await projectsApi.getRelease(sourceProjectId.value, sourceScope.value, {
        page: 1,
        pageSize: 500,
      });
      sourceIcons.value = res.icons.map((icon: ReleaseIconItem) => ({
        id: icon.id,
        slug: icon.slug,
        displayName: icon.displayName,
        svg: icon.monochromeSvg && icon.mode === 'font' ? icon.monochromeSvg : icon.originalSvg,
      }));
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '加载来源图标失败');
  } finally {
    sourceIconsLoading.value = false;
  }
}

function toggleSourceIconPick(id: string): void {
  if (pickedSourceIconIds.value.includes(id)) {
    pickedSourceIconIds.value = pickedSourceIconIds.value.filter((k) => k !== id);
  } else {
    pickedSourceIconIds.value = [...pickedSourceIconIds.value, id];
  }
  copyAnalysis.value = null;
}

function isResolvableCopyConflict(status: CopyAnalyzeItemResult['status']): boolean {
  return (
    status === 'slug_conflict' ||
    status === 'batch_slug_conflict' ||
    status === 'history_slug' ||
    status === 'duplicate_graphic'
  );
}

function copyRowKey(row: CopyAnalyzeItemResult): string {
  return row.clientKey ?? `${row.sourceIconId}::${row.index}`;
}

async function runProjectCopy(): Promise<void> {
  if (!sourceProjectId.value || pickedSourceIconIds.value.length === 0) {
    return;
  }
  copyAnalyzing.value = true;
  copyError.value = '';
  try {
    const picked = sourceIcons.value.filter((i) => pickedSourceIconIds.value.includes(i.id));
    const isDraft = sourceScope.value === 'draft';
    const analyzed = await projectsApi.analyzeCopy(props.project.id, {
      items: picked.map((icon) => ({
        clientKey: icon.id,
        sourceType: isDraft ? 'draft' : 'release',
        sourceProjectId: sourceProjectId.value,
        sourceReleaseId: isDraft ? undefined : sourceScope.value,
        sourceIconId: icon.id,
        expectedSourceUpdatedAt: icon.updatedAt,
      })),
    });
    copyAnalysis.value = analyzed.items;
    const map: Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }> = {};
    for (const row of analyzed.items) {
      const key = copyRowKey(row);
      if (row.status === 'ready') {
        map[key] = { action: 'copy', slug: row.targetSlug || row.sourceSlug || '' };
      } else if (isResolvableCopyConflict(row.status)) {
        map[key] = {
          action:
            row.status === 'duplicate_graphic' || row.status === 'history_slug'
              ? 'copy'
              : 'rename',
          slug:
            row.status === 'slug_conflict' || row.status === 'batch_slug_conflict'
              ? `${row.targetSlug || row.sourceSlug}-copy`
              : row.targetSlug || row.sourceSlug || '',
        };
      } else {
        map[key] = { action: 'skip', slug: '' };
      }
    }
    copyActions.value = map;
    if (!analyzed.items.some((r) => r.status !== 'ready')) {
      await commitProjectCopy();
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '跨项目导入预检失败');
  } finally {
    copyAnalyzing.value = false;
  }
}

async function commitProjectCopy(): Promise<void> {
  if (!copyAnalysis.value || !sourceProjectId.value) {
    return;
  }
  copyCommitting.value = true;
  copyError.value = '';
  try {
    const isDraft = sourceScope.value === 'draft';
    const iconById = new Map(sourceIcons.value.map((i) => [i.id, i]));
    const items = copyAnalysis.value
      .map((row) => {
        const key = copyRowKey(row);
        const src = iconById.get(key);
        const dec = copyActions.value[key];
        if (!src || !dec) {
          return null;
        }
        const blocked = row.status !== 'ready' && !isResolvableCopyConflict(row.status);
        const shouldSkip = blocked || dec.action === 'skip';
        return {
          clientKey: src.id,
          sourceType: (isDraft ? 'draft' : 'release') as 'draft' | 'release',
          sourceProjectId: sourceProjectId.value,
          sourceReleaseId: isDraft ? undefined : sourceScope.value,
          sourceIconId: src.id,
          expectedSourceUpdatedAt: src.updatedAt,
          slug: dec.slug.trim() || undefined,
          skip: shouldSkip || undefined,
          allowDuplicateGraphic:
            row.status === 'duplicate_graphic' && !shouldSkip ? true : undefined,
          confirmHistoryReuse: row.status === 'history_slug' && !shouldSkip ? true : undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const res = await projectsApi.commitCopy(props.project.id, { items });
    if (res.createdCount > 0) {
      toast.show(`已从其他项目导入 ${res.createdCount} 个图标到草稿`);
    }
    if (res.failedCount > 0) {
      copyError.value = `部分图标导入失败（${res.failedCount} 项），请核对后重试`;
    } else {
      emit('saved', res.createdCount);
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '跨项目导入失败');
  } finally {
    copyCommitting.value = false;
  }
}

onMounted(() => {
  void loadAiStatus();
  if (props.mode === 'add') {
    void loadExternalSources();
    void loadOtherProjects();
  }
});
</script>

<template>
  <div
    id="creator"
    class="creator-shell"
    :class="{ 'ai-skin': isAiSkin }"
    data-testid="inline-creator"
  >
    <!-- Left vertical navigation rail (#rail) -->
    <aside id="rail" class="creator-rail">
      <div class="rail-head mono">
        {{ mode === 'add' ? '添加方式' : '调整方式' }}
      </div>

      <div
        v-if="mode === 'add'"
        class="rail-tabs"
        role="tablist"
        aria-orientation="vertical"
        aria-label="添加图标方式"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="activeAddTab === 'ai'"
          class="rail-tab rail-ai"
          :class="{ active: activeAddTab === 'ai' }"
          @click="activeAddTab = 'ai'"
        >
          <AppIcon name="sparkle" :size="14" />
          <span>AI 创作</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeAddTab === 'svg'"
          class="rail-tab"
          :class="{ active: activeAddTab === 'svg' }"
          @click="activeAddTab = 'svg'"
        >
          <AppIcon name="upload" :size="14" />
          <span>导入 SVG</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeAddTab === 'external'"
          class="rail-tab"
          :class="{ active: activeAddTab === 'external' }"
          @click="activeAddTab = 'external'"
        >
          <AppIcon name="book" :size="14" />
          <span>外部图标库</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeAddTab === 'project'"
          class="rail-tab"
          :class="{ active: activeAddTab === 'project' }"
          @click="activeAddTab = 'project'"
        >
          <AppIcon name="layers" :size="14" />
          <span>从其他项目导入</span>
        </button>
      </div>

      <div
        v-else
        class="rail-tabs"
        role="tablist"
        aria-orientation="vertical"
        aria-label="编辑图标方式"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="activeEditTab === 'ai-adjust'"
          class="rail-tab rail-ai"
          :class="{ active: activeEditTab === 'ai-adjust' }"
          @click="activeEditTab = 'ai-adjust'"
        >
          <AppIcon name="sparkle" :size="14" />
          <span>AI 调整</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeEditTab === 'manual'"
          class="rail-tab"
          :class="{ active: activeEditTab === 'manual' }"
          @click="activeEditTab = 'manual'"
        >
          <AppIcon name="crop" :size="14" />
          <span>手动微调</span>
        </button>
      </div>

      <div v-if="mode === 'edit' && targetIcon" class="rail-target">
        <span class="rail-target-k mono">正在编辑</span>
        <strong class="rail-target-name">{{ targetIcon.displayName }}</strong>
        <span class="rail-target-slug mono">{{ targetIcon.slug }}</span>
      </div>
    </aside>

    <!-- Right workbench (#bench) -->
    <div id="bench" class="creator-bench">
      <!-- Purple concentric arc banner for AI tabs -->
      <header v-if="isAiSkin" class="ai-band creator-ai-band">
        <div class="ai-band-left">
          <span class="ai-band-eyebrow mono">
            <AppIcon name="sparkle" :size="12" />
            <span>{{ mode === 'add' ? 'AI 图标创作' : 'AI 局部精修' }}</span>
          </span>
          <h2 class="ai-band-title">
            {{
              mode === 'add'
                ? 'AI 创作 / 描述与构图'
                : `AI 调整 / ${targetIcon?.slug ?? ''}`
            }}
          </h2>
        </div>
        <div class="ai-band-right">
          <span v-if="aiStatus.enabled && aiStatus.model" class="tag tag-ai mono">
            {{ aiStatus.model }}
          </span>
          <span v-else-if="!aiStatusLoading && !aiStatus.enabled" class="tag">
            服务未启用
          </span>
        </div>
      </header>

      <div class="creator-body">
        <!-- ==================== AI DISABLED SINGLE-PANE NOTICE ==================== -->
        <div v-if="aiDisabledView" class="creator-single-col">
          <div class="ai-disabled-card" data-testid="ai-disabled-notice">
            <div class="ai-disabled-icon">
              <AppIcon name="sparkle" :size="24" />
            </div>
            <h3>AI 图标创作服务尚未启用</h3>
            <p class="field-hint">
              {{
                auth.isAdmin
                  ? '需先在平台管理中完成模型地址与密钥配置，并通过「连接 + SVG 合规」测试后开启该功能。'
                  : '当前实例未开启 AI 图标服务，请联系管理员在「平台管理 → AI 配置」中启用。'
              }}
            </p>
            <div class="ai-disabled-actions">
              <button
                v-if="auth.isAdmin"
                type="button"
                class="btn btn-ai"
                @click="goAdminAiConfig"
              >
                <AppIcon name="settings" :size="14" />
                <span>前往 AI 配置</span>
              </button>
              <template v-if="mode === 'add'">
                <button type="button" class="btn" @click="activeAddTab = 'svg'">
                  改用导入 SVG
                </button>
                <button type="button" class="btn" @click="activeAddTab = 'external'">
                  浏览外部图标库
                </button>
              </template>
              <button v-else type="button" class="btn" @click="activeEditTab = 'manual'">
                切换到手动微调
              </button>
            </div>
          </div>
        </div>

        <!-- ==================== AI CREATE / AI ADJUST / MANUAL CANVAS ==================== -->
        <div
          v-else-if="(mode === 'add' && activeAddTab === 'ai') || mode === 'edit'"
          class="creator-split"
        >
          <!-- Left column: prompt / reference / candidates OR edit controls -->
          <div class="creator-left">
            <!-- AI Create controls (add mode) -->
            <template v-if="mode === 'add' && activeAddTab === 'ai'">
              <div class="field">
                <label class="field-label" for="promptAI">图标描述（中文或英文语义）</label>
                <textarea
                  id="promptAI"
                  ref="promptTextareaRef"
                  v-model="aiPrompt"
                  class="textarea"
                  rows="3"
                  placeholder="例如：带有小锁角标的云端同步文件夹，线条简洁统一..."
                />
              </div>

              <div class="field">
                <label class="field-label">风格约束</label>
                <input v-model="aiStyleHint" type="text" class="input" />
              </div>

              <div class="field">
                <label class="field-label">参考已有图标风格（单次最多 1 枚，仅限当前项目内已授权图标）</label>
                <RSelect
                  v-model="referenceIconId"
                  :options="referenceIconOptions"
                  aria-label="参考已有图标风格"
                />
              </div>

              <div v-if="aiError" class="form-error" role="alert">{{ aiError }}</div>

              <div class="generation-actions" :class="{ pending: aiGenerating }">
                <div class="effort-control" :title="effortChoices.length === 1 ? '当前模型仅使用服务商默认设置' : undefined">
                  <label class="field-label" for="generation-effort">推理强度</label>
                  <RSelect
                    id="generation-effort"
                    :model-value="selectedEffort"
                    :options="effortChoices"
                    :disabled="aiGenerating || aiStatusLoading || effortChoices.length === 1"
                    aria-label="推理强度"
                    @update:model-value="chooseEffort"
                  />
                </div>
                <button
                  v-if="aiGenerating"
                  type="button"
                  class="btn btn-block generation-stop"
                  @click="stopGeneration"
                >
                  <span aria-hidden="true">■</span> 停止生成 · {{ elapsedSeconds }} 秒
                </button>
                <button
                  v-else
                  type="button"
                  class="btn btn-ai btn-block"
                  :disabled="!aiPrompt.trim()"
                  @click="generateCandidates"
                >
                  <AppIcon name="sparkle" :size="14" />
                  <span>生成 4 枚单色候选图标</span>
                </button>
              </div>

              <div v-if="generationStatus" class="generation-status" :class="{ pending: aiGenerating }">
                <div class="generation-prompt">「{{ submittedPrompt }}」</div>
                <strong role="status">{{ generationStatus }}</strong>
                <p v-if="designSummary" class="generation-concept">{{ designSummary }}</p>
                <div v-if="acceptedCount || rejectedCount">
                  {{ acceptedCount }} 枚通过校验
                  <template v-if="rejectedCount"> · {{ rejectedCount }} 枚未采用</template>
                </div>
              </div>

              <!-- 4 candidates grid with 58px hero + simultaneous 16/24/32px previews -->
              <div v-if="candidates.length > 0" class="candidates-wrap">
                <div class="candidates-head">
                  <span class="field-label">{{ acceptedCount ? '本次候选' : '上次候选' }} {{ candidates.length }} 枚（点击送入画布精修）</span>
                </div>

                <div class="candidates-grid">
                  <button
                    v-for="cand in candidates"
                    :key="cand.id"
                    type="button"
                    class="cand-card wave-surface"
                    :class="{ 'is-selected': activeCandidateId === cand.id }"
                    @click="selectCandidate(cand)"
                  >
                    <div class="cand-glyph">
                      <SvgGlyph :svg="cand.svg" :size="58" />
                    </div>
                    <div class="cand-sizes" aria-label="16 24 32 像素预览">
                      <span class="cand-sz"><SvgGlyph :svg="cand.svg" :size="16" /></span>
                      <span class="cand-sz"><SvgGlyph :svg="cand.svg" :size="24" /></span>
                      <span class="cand-sz"><SvgGlyph :svg="cand.svg" :size="32" /></span>
                    </div>
                    <span class="cand-name">{{ cand.name }}</span>
                    <span class="cand-slug mono">{{ cand.suggestedSlug }}</span>
                  </button>
                </div>
              </div>
            </template>

            <!-- Edit mode left controls: AI Region Adjust OR Manual Fine-tune -->
            <template v-else-if="mode === 'edit'">
              <div class="field">
                <label class="field-label">显示名称</label>
                <input v-model="editDisplayName" type="text" class="input" placeholder="图标中文显示名" />
              </div>

              <div v-if="activeEditTab === 'ai-adjust'" class="edit-left-stack">
                <div class="banner-ai">
                  在右侧 24×24 画布上按住拖拽框出需要局部重绘的区域并填写指令；生成后会在右侧并排对比「修改前 / 修改后」，确认后再应用。
                </div>

                <div class="field">
                  <label class="field-label">当前选区（24×24 坐标）</label>
                  <div class="mono region-readout">
                    {{
                      regionRect
                        ? `x=${regionRect.x}, y=${regionRect.y}, w=${regionRect.width}, h=${regionRect.height}`
                        : '尚未框选区域（请在右侧画布拖拽框选）'
                    }}
                  </div>
                </div>

                <div class="field">
                  <label class="field-label">局部修改指令</label>
                  <textarea
                    v-model="regionInstruction"
                    class="textarea"
                    rows="3"
                    placeholder="例如：把右下角圆点改为小对勾；或加粗顶部横杠..."
                  />
                </div>

                <div v-if="regionError" class="form-error" role="alert">{{ regionError }}</div>

                <button
                  type="button"
                  class="btn btn-ai btn-block"
                  :disabled="regionBusy || !regionRect || !regionInstruction.trim() || Boolean(pendingRegionSvg)"
                  @click="applyRegionEdit"
                >
                  <AppIcon name="sparkle" :size="14" />
                  <span>{{ regionBusy ? '局部重绘与校验中...' : '对选区执行 AI 修改' }}</span>
                </button>
              </div>

              <div v-else class="edit-left-stack">
                <div class="banner-accent">
                  支持直接拖拽右侧 24×24 画布、点击画布后按方向键（0.25px 步进，Shift 为 1px）或调节下方四轴光学滑杆。
                </div>

                <div class="field">
                  <div class="slider-label-row">
                    <label class="field-label">缩放</label>
                    <span class="mono">{{ Math.round(canvasScale) }}%</span>
                  </div>
                  <RSlider
                    :model-value="canvasScale"
                    :min="60"
                    :max="130"
                    :step="1"
                    width="100%"
                    aria-label="缩放"
                    @update:model-value="
                      (val) => {
                        pushCanvasHistory();
                        canvasScale = val;
                      }
                    "
                  />
                </div>

                <div class="field">
                  <div class="slider-label-row">
                    <label class="field-label">水平偏移</label>
                    <span class="mono">{{ canvasOffsetXPx }}px</span>
                  </div>
                  <RSlider
                    :model-value="canvasOffsetXPx"
                    :min="-4"
                    :max="4"
                    :step="0.25"
                    width="100%"
                    aria-label="水平偏移"
                    @update:model-value="
                      (val) => {
                        pushCanvasHistory();
                        canvasOffsetXPx = val;
                      }
                    "
                  />
                </div>

                <div class="field">
                  <div class="slider-label-row">
                    <label class="field-label">垂直偏移</label>
                    <span class="mono">{{ canvasOffsetYPx }}px</span>
                  </div>
                  <RSlider
                    :model-value="canvasOffsetYPx"
                    :min="-4"
                    :max="4"
                    :step="0.25"
                    width="100%"
                    aria-label="垂直偏移"
                    @update:model-value="
                      (val) => {
                        pushCanvasHistory();
                        canvasOffsetYPx = val;
                      }
                    "
                  />
                </div>

                <div class="field">
                  <div class="slider-label-row">
                    <label class="field-label">旋转角度</label>
                    <span class="mono">{{ canvasRotate }}°</span>
                  </div>
                  <RSlider
                    :model-value="canvasRotate"
                    :min="0"
                    :max="270"
                    :step="90"
                    width="100%"
                    aria-label="旋转角度"
                    @update:model-value="
                      (val) => {
                        pushCanvasHistory();
                        canvasRotate = normalizeRotate(val);
                      }
                    "
                  />
                </div>
              </div>

              <div v-if="editSaveError" class="form-error" role="alert">{{ editSaveError }}</div>

              <div class="edit-commit-bar">
                <button type="button" class="btn" @click="resetCanvas">
                  <AppIcon name="undo" :size="13" />
                  <span>重置</span>
                </button>
                <div class="edit-commit-right">
                  <button
                    type="button"
                    class="btn"
                    :disabled="savingAsNew || savingEdit || Boolean(pendingRegionSvg)"
                    @click="saveEditAsNewIcon"
                  >
                    {{ savingAsNew ? '另存中...' : '另存为新图标' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-blue"
                    :disabled="savingEdit || savingAsNew || Boolean(pendingRegionSvg)"
                    @click="saveEditToExistingIcon"
                  >
                    {{ savingEdit ? '保存中...' : '保存更改' }}
                  </button>
                </div>
              </div>
            </template>
          </div>

          <!-- Right column: 24x24 interactive canvas + before/after proposal compare -->
          <div class="creator-right">
            <div class="canvas-toolbar">
              <div class="canvas-tool-group">
                <button
                  type="button"
                  class="btn btn-sm"
                  :class="{ 'btn-ink': !regionMode }"
                  @click="regionMode = false"
                >
                  移动画布
                </button>
                <button
                  v-if="aiStatus.enabled"
                  type="button"
                  class="btn btn-sm"
                  :class="{ 'btn-ai': regionMode }"
                  @click="regionMode = true"
                >
                  <AppIcon name="crop" :size="13" />
                  <span>框选局部</span>
                </button>
              </div>

              <div class="canvas-tool-group">
                <button
                  type="button"
                  class="btn btn-sm"
                  :disabled="!canvasOriginSvg || canvasSvg === canvasOriginSvg"
                  :class="{ 'btn-ink': compareBefore }"
                  @click="compareBefore = !compareBefore"
                >
                  <AppIcon name="eye" :size="13" />
                  <span>{{ compareBefore ? '正在看原稿' : '对比原稿' }}</span>
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  :disabled="canvasHistory.length === 0"
                  @click="undoCanvasEdit"
                >
                  <AppIcon name="undo" :size="13" />
                  <span>撤销 ({{ canvasHistory.length }})</span>
                </button>
              </div>
            </div>

            <!-- Side-by-side Before / After AI Region Proposal Comparison -->
            <div v-if="pendingRegionSvg" class="proposal-compare" data-testid="ai-region-compare">
              <div class="proposal-head">
                <strong>AI 局部修改对比 — 请确认是否采用</strong>
                <div class="proposal-actions">
                  <button type="button" class="btn btn-sm" @click="rejectRegionProposal">
                    取消修改
                  </button>
                  <button type="button" class="btn btn-sm btn-ai" @click="acceptRegionProposal">
                    接受修改
                  </button>
                </div>
              </div>
              <div class="proposal-grid">
                <div class="proposal-cell">
                  <span class="proposal-label mono">修改前</span>
                  <div class="proposal-stage">
                    <SvgGlyph
                      :svg="canvasSvg"
                      :size="132"
                      :scale="canvasScale"
                      :offset-x="pxToPct(canvasOffsetXPx)"
                      :offset-y="pxToPct(canvasOffsetYPx)"
                      :rotate="canvasRotate"
                    />
                  </div>
                </div>
                <div class="proposal-cell proposal-after">
                  <span class="proposal-label mono">修改后</span>
                  <div class="proposal-stage">
                    <SvgGlyph
                      :svg="pendingRegionSvg"
                      :size="132"
                      :scale="canvasScale"
                      :offset-x="pxToPct(canvasOffsetXPx)"
                      :offset-y="pxToPct(canvasOffsetYPx)"
                      :rotate="canvasRotate"
                    />
                  </div>
                </div>
              </div>
            </div>

            <!-- Interactive 24x24 grid canvas -->
            <div
              v-else
              ref="canvasEl"
              class="grid-canvas"
              :class="{ 'is-region': regionMode }"
              tabindex="0"
              aria-label="24乘24 图标交互画布，支持鼠标拖拽和方向键微调"
              @pointerdown="onCanvasPointerDown"
              @pointermove="onCanvasPointerMove"
              @pointerup="onCanvasPointerUp"
              @keydown="onCanvasKeydown"
            >
              <div v-if="!canvasSvg" class="canvas-placeholder">
                <AppIcon name="sparkle" :size="24" />
                <span>生成候选图标后，可在此 24×24 画布内拖拽、方向键微调或框选局部让 AI 重绘</span>
              </div>

              <template v-else>
                <SvgGlyph
                  :svg="compareBefore ? canvasOriginSvg : canvasSvg"
                  :size="224"
                  :scale="canvasScale"
                  :offset-x="pxToPct(canvasOffsetXPx)"
                  :offset-y="pxToPct(canvasOffsetYPx)"
                  :rotate="canvasRotate"
                />
                <div
                  v-if="regionRect"
                  class="region-overlay"
                  :style="{
                    left: `${(regionRect.x / 24) * 100}%`,
                    top: `${(regionRect.y / 24) * 100}%`,
                    width: `${(regionRect.width / 24) * 100}%`,
                    height: `${(regionRect.height / 24) * 100}%`,
                  }"
                />
              </template>
            </div>

            <!-- Inline region edit prompt when in Add-AI mode -->
            <div
              v-if="mode === 'add' && canvasSvg && regionMode && aiStatus.enabled && !pendingRegionSvg"
              class="canvas-region-bar"
            >
              <input
                v-model="regionInstruction"
                type="text"
                class="input"
                placeholder="框选画布局部后，输入修改指令（如：把右下角圆点改为加号）..."
              />
              <button
                type="button"
                class="btn btn-ai"
                :disabled="regionBusy || !regionRect || !regionInstruction.trim()"
                @click="applyRegionEdit"
              >
                {{ regionBusy ? '修改中...' : '局部 AI 重绘' }}
              </button>
            </div>
            <div v-if="mode === 'add' && regionError" class="form-error" role="alert">
              {{ regionError }}
            </div>

            <div v-if="mode === 'add' && canvasSvg" class="canvas-stage-foot">
              <div class="mono canvas-coords">
                缩放 {{ Math.round(canvasScale) }}% · 偏移 ({{ canvasOffsetXPx }}px, {{ canvasOffsetYPx }}px)
              </div>
              <button
                type="button"
                class="btn btn-ai"
                :disabled="Boolean(pendingRegionSvg)"
                @click="stageActiveCandidate"
              >
                <AppIcon name="plus" :size="14" />
                <span>加入待入库清单</span>
              </button>
            </div>
          </div>
        </div>

        <!-- ==================== LOCAL SVG UPLOAD / DRAG-DROP / PASTE ==================== -->
        <div v-else-if="mode === 'add' && activeAddTab === 'svg'" class="creator-single-col">
          <div
            class="svg-dropzone"
            :class="{ 'is-dragover': svgDragOver }"
            @click="fileInputRef?.click()"
            @dragover.prevent="svgDragOver = true"
            @dragleave.prevent="svgDragOver = false"
            @drop.prevent="onDropSvg"
          >
            <input
              ref="fileInputRef"
              type="file"
              accept=".svg,image/svg+xml"
              multiple
              class="visually-hidden"
              @change="handleSvgFiles(($event.target as HTMLInputElement).files)"
            />
            <AppIcon name="upload" :size="24" />
            <strong>拖拽 SVG 文件到此处，或点击选择文件加入待入库清单</strong>
            <span class="field-hint">支持批量选择单色与多色 SVG，入库前自动执行安全清理与单色化预检</span>
          </div>

          <div class="card-box paste-box">
            <div class="field-label">或直接粘贴单枚 SVG 代码</div>
            <div class="paste-row">
              <input
                v-model="svgPasteName"
                type="text"
                class="input"
                placeholder="图标名称或标识（如：search）"
              />
              <button type="button" class="btn btn-blue" @click="addPastedSvg">加入清单</button>
            </div>
            <textarea
              v-model="svgPasteCode"
              class="textarea"
              rows="5"
              placeholder="<svg viewBox=&quot;0 0 24 24&quot; ...>...</svg>"
            />
          </div>
        </div>

        <!-- ==================== EXTERNAL ICON LIBRARY + CUSTOM SOURCE ==================== -->
        <div v-else-if="mode === 'add' && activeAddTab === 'external'" class="creator-single-col">
          <div class="ext-bar">
            <RSelect
              v-model="selectedSourceFilter"
              :options="externalSourceFilterOptions"
              aria-label="筛选图标来源库"
              style="width: 220px"
            />
            <button
              type="button"
              class="btn"
              :class="{ 'btn-selected': catalogOpen }"
              :aria-expanded="catalogOpen"
              :disabled="sourcesLoading || customSourceBusy || !!choosingPrefix || !!sourcesError"
              @click="toggleCatalog"
            >
              <AppIcon name="plus" :size="13" />
              添加图标库
            </button>
            <div class="search-box ext-search">
              <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
              <input
                ref="externalInput"
                v-model="externalQuery"
                type="text"
                class="input"
                placeholder="输入中文或英文关键词检索已启用外部图标库..."
                @keydown.enter.prevent="searchExternal"
              />
            </div>
            <button
              type="button"
              class="btn btn-blue"
              :disabled="externalSearching || !externalQuery.trim()"
              @click="searchExternal"
            >
              {{ externalSearching ? '检索中...' : '搜索图标' }}
            </button>
            <button
              type="button"
              class="btn"
              :class="{ 'btn-selected': customSourceOpen }"
              :disabled="!!choosingPrefix || sourcesLoading"
              @click="catalogOpen = false; customSourceOpen = !customSourceOpen"
            >
              <AppIcon name="plus" :size="13" />
              <span>自定义图库</span>
            </button>
            <button
              type="button"
              class="btn"
              :disabled="externalSelectedKeys.length === 0 || externalFetching"
              @click="stageExternalPicked"
            >
              {{ externalFetching ? '拉取中...' : `加入待入库清单 (${externalSelectedKeys.length})` }}
            </button>
          </div>

          <div v-if="sourcesError" class="form-error" role="alert">
            {{ sourcesError }}
            <button type="button" class="btn" @click="loadExternalSources">刷新已启用图库</button>
          </div>
          <div v-else-if="sourcesLoading" class="field-hint" role="status">正在刷新已启用图库…</div>
          <section v-if="catalogOpen" class="card-box custom-src-box" aria-label="Iconify 在线目录">
            <div v-if="offlineMode" class="field-hint">
              离线模式下无法访问 Iconify 在线目录。请从上方选择已同步的图库，或通过自定义图库导入本地文件。
            </div>
            <template v-else>
              <div class="custom-src-row">
                <strong>Iconify 在线目录</strong>
                <input
                  ref="catalogInput"
                  v-model="catalogQuery"
                  class="input ext-search"
                  type="search"
                  aria-label="搜索图标库名称或前缀"
                  placeholder="搜索图库名称或前缀，如 Lucide、Ant Design"
                />
              </div>
              <div v-if="catalogError" class="form-error" role="alert">
                {{ catalogError }}
                <button type="button" class="btn" @click="loadCatalog">刷新目录</button>
              </div>
              <div v-if="catalogLoading" class="field-hint" role="status">正在加载 Iconify 在线目录…</div>
              <div v-else-if="catalogMatches.length" class="catalog-list">
                <div v-for="item in catalogMatches" :key="item.prefix" class="catalog-row">
                  <div>
                    <strong>{{ item.name }}</strong>
                    <div class="field-hint">
                      {{ item.prefix }} · {{ item.total }} 枚 · {{ item.licenseSpdx || item.licenseTitle || '许可未知' }}
                    </div>
                  </div>
                  <button
                    type="button"
                    class="btn"
                    :disabled="!!choosingPrefix || catalogAction(item) === 'unavailable'"
                    @click="chooseLibrary(item)"
                  >
                    {{ choosingPrefix === item.prefix ? '处理中…'
                      : catalogAction(item) === 'select' ? '已启用 · 选择'
                      : catalogAction(item) === 'enable' ? '启用并选择' : '信息不全，暂不可用' }}
                  </button>
                </div>
              </div>
              <div v-else-if="!catalogError" class="field-hint" role="status">
                {{ catalogItems.length ? '未找到匹配的图库，请换个名称或前缀。' : 'Iconify 目录暂时为空。' }}
              </div>
            </template>
          </section>

          <!-- Inline Custom Icon Library Form (URL / Local JSON / Local ZIP) -->
          <div v-if="customSourceOpen" class="card-box custom-src-box">
            <div class="custom-src-head">
              <strong>添加自定义图标库</strong>
              <div class="seg-filter">
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: customSourceMode === 'url' }"
                  @click="customSourceMode = 'url'"
                >
                  JSON 地址
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: customSourceMode === 'json' }"
                  @click="customSourceMode = 'json'"
                >
                  本地 JSON
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: customSourceMode === 'zip' }"
                  @click="customSourceMode = 'zip'"
                >
                  本地 SVG ZIP
                </button>
              </div>
            </div>

            <div v-if="customSourceError" class="form-error" role="alert">
              {{ customSourceError }}
            </div>

            <div v-if="customSourceMode === 'url'" class="custom-src-row">
              <input
                v-model="customSourceUrl"
                type="url"
                class="input"
                style="flex: 1"
                placeholder="https://example.com/icons.json (Iconify JSON 地址)"
              />
              <button
                type="button"
                class="btn btn-blue"
                :disabled="customSourceBusy || !customSourceUrl.trim()"
                @click="submitCustomUrlSource"
              >
                {{ customSourceBusy ? '导入中...' : '导入图库' }}
              </button>
            </div>

            <div v-else class="custom-src-row">
              <input
                ref="customFileInputRef"
                type="file"
                :accept="customSourceMode === 'json' ? '.json,application/json' : '.zip,application/zip'"
                class="visually-hidden"
                @change="handleCustomSourceFile(($event.target as HTMLInputElement).files)"
              />
              <button
                type="button"
                class="btn btn-blue"
                :disabled="customSourceBusy"
                @click="customFileInputRef?.click()"
              >
                <AppIcon name="upload" :size="14" />
                <span>
                  {{
                    customSourceBusy
                      ? '上传解析中...'
                      : customSourceMode === 'json'
                        ? '选择 Iconify JSON 文件'
                        : '选择 SVG 压缩包 (.zip)'
                  }}
                </span>
              </button>
              <span class="field-hint">
                {{
                  customSourceMode === 'json'
                    ? '支持标准 Iconify IconifyJSON 图标集文件'
                    : '自动扫描 ZIP 内全部 .svg 文件建立个人可检索图库'
                }}
              </span>
            </div>
          </div>

          <div v-if="externalError" class="form-error" role="alert">{{ externalError }}</div>

          <div v-if="externalResults.length > 0" class="ext-grid">
            <button
              v-for="item in externalResults"
              :key="`${item.sourceId}::${item.iconKey}`"
              type="button"
              class="ext-card wave-surface"
              :class="{
                'is-selected': externalSelectedKeys.includes(`${item.sourceId}::${item.iconKey}`),
              }"
              @click="toggleExternalPick(item)"
            >
              <SvgGlyph v-if="item.svg" :svg="item.svg" :size="26" />
              <span class="ext-name mono">{{ item.iconName }}</span>
              <span class="ext-src">{{ item.sourceName }}</span>
            </button>
          </div>
          <div v-else class="field-hint">
            输入关键词搜索外部开源图标库（离线模式下仅展示已同步缓存的库）。
          </div>
        </div>

        <!-- ==================== IMPORT FROM OTHER PROJECT ==================== -->
        <div v-else-if="mode === 'add' && activeAddTab === 'project'" class="creator-split">
          <div class="creator-left">
            <div class="search-box">
              <span class="search-box-icon"><AppIcon name="search" :size="13" /></span>
              <input
                v-model="otherProjectQuery"
                type="text"
                class="input"
                placeholder="搜索来源项目..."
              />
            </div>

            <div class="other-proj-list">
              <button
                v-for="p in filteredOtherProjects"
                :key="p.id"
                type="button"
                class="other-proj-item"
                :class="{ active: sourceProjectId === p.id }"
                @click="selectSourceProject(p.id)"
              >
                <div>
                  <strong>{{ p.name }}</strong>
                  <span class="mono">{{ p.slug }}</span>
                </div>
                <span class="tag">{{ p.iconCount }}</span>
              </button>
            </div>
          </div>

          <div class="creator-right">
            <div v-if="!sourceProjectId" class="canvas-placeholder">
              <span>请在左侧选择一个来源项目，支持从其已发布版本或草稿区挑选图标复制入当前草稿</span>
            </div>
            <template v-else>
              <div class="proj-import-bar">
                <RSelect
                  v-model="sourceScope"
                  :options="sourceScopeOptions"
                  aria-label="选择来源范围"
                  style="width: 196px"
                  @change="loadSourceProjectIcons"
                />
                <input
                  v-model="sourceIconSearch"
                  type="text"
                  class="input"
                  style="flex: 1; min-width: 160px"
                  placeholder="筛选来源图标..."
                />
                <button
                  type="button"
                  class="btn btn-blue"
                  :disabled="pickedSourceIconIds.length === 0 || copyAnalyzing || copyCommitting"
                  @click="runProjectCopy"
                >
                  {{
                    copyAnalyzing
                      ? '预检中...'
                      : copyCommitting
                        ? '导入中...'
                        : `复制到本项目 (${pickedSourceIconIds.length})`
                  }}
                </button>
              </div>

              <div v-if="copyError" class="form-error" role="alert">{{ copyError }}</div>

              <!-- Conflicts if any -->
              <div
                v-if="copyAnalysis && copyAnalysis.some((r) => r.status !== 'ready')"
                class="card-box"
              >
                <div class="checklist-head" style="margin-bottom: 10px">
                  <strong>部分图标存在重名或冲突，确认处理方式后继续</strong>
                  <button
                    type="button"
                    class="btn btn-sm btn-blue"
                    :disabled="copyCommitting"
                    @click="commitProjectCopy"
                  >
                    执行复制
                  </button>
                </div>
                <div class="checklist-items">
                  <div
                    v-for="row in copyAnalysis.filter((r) => r.status !== 'ready')"
                    :key="copyRowKey(row)"
                    class="checklist-row"
                  >
                    <span class="mono">{{ row.sourceSlug }}</span>
                    <span
                      class="tag"
                      :class="isResolvableCopyConflict(row.status) ? 'tag-warn' : 'tag-danger'"
                    >
                      {{ row.message || row.status }}
                    </span>
                    <template
                      v-if="isResolvableCopyConflict(row.status) && copyActions[copyRowKey(row)]"
                    >
                      <RSelect
                        size="sm"
                        :model-value="copyActions[copyRowKey(row)]!.action"
                        :options="copyConflictOptions(row.status)"
                        aria-label="冲突处理方式"
                        style="width: 112px"
                        @update:model-value="
                          (val) =>
                            (copyActions[copyRowKey(row)]!.action = val as
                              | 'copy'
                              | 'rename'
                              | 'skip')
                        "
                      />
                      <input
                        v-if="copyActions[copyRowKey(row)]!.action === 'rename'"
                        v-model="copyActions[copyRowKey(row)]!.slug"
                        type="text"
                        class="input mono"
                        style="width: 160px"
                      />
                    </template>
                  </div>
                </div>
              </div>

              <div v-if="sourceIconsLoading" class="field-hint">正在加载来源图标...</div>
              <div v-else class="ext-grid">
                <button
                  v-for="icon in filteredSourceIcons"
                  :key="icon.id"
                  type="button"
                  class="ext-card wave-surface"
                  :class="{ 'is-selected': pickedSourceIconIds.includes(icon.id) }"
                  @click="toggleSourceIconPick(icon.id)"
                >
                  <SvgGlyph :svg="icon.svg" :size="26" />
                  <span class="ext-name">{{ icon.displayName }}</span>
                  <span class="ext-src mono">{{ icon.slug }}</span>
                </button>
              </div>
            </template>
          </div>
        </div>

        <!-- ==================== SHARED IMPORT CHECKLIST (#checklist) ==================== -->
        <section
          v-if="mode === 'add' && activeAddTab !== 'project' && stagedItems.length > 0"
          id="checklist"
          class="checklist-dock"
          data-testid="creator-checklist"
        >
          <div class="checklist-head">
            <div class="checklist-title">
              <strong>待入库清单 ({{ stagedItems.length }})</strong>
              <RSelect
                v-model="targetGroupId"
                :options="targetGroupOptions"
                aria-label="目标分组"
                style="width: 186px"
              />
            </div>
            <div class="checklist-actions">
              <button type="button" class="btn btn-sm" @click="stagedItems = []">清空清单</button>
              <button
                type="button"
                class="btn btn-sm btn-blue"
                :disabled="analyzingChecklist || committingChecklist"
                @click="
                  stagedItems.some((i) => i.analysis)
                    ? commitChecklist()
                    : analyzeAndCommitChecklist()
                "
              >
                {{
                  analyzingChecklist
                    ? '校验中...'
                    : committingChecklist
                      ? '写入中...'
                      : stagedItems.some((i) => i.analysis)
                        ? '确认写入草稿'
                        : '校验并写入项目草稿'
                }}
              </button>
            </div>
          </div>

          <div v-if="checklistError" class="form-error" role="alert">{{ checklistError }}</div>

          <div class="checklist-items">
            <div v-for="item in stagedItems" :key="item.clientKey" class="checklist-row">
              <span class="checklist-glyph">
                <SvgGlyph :svg="item.svg" :size="20" />
              </span>
              <input
                v-model="item.displayName"
                type="text"
                class="input"
                style="width: 150px"
                placeholder="显示名"
              />
              <input
                v-model="item.slug"
                type="text"
                class="input mono"
                style="width: 160px"
                placeholder="slug"
              />
              <span class="tag">{{ item.sourceName }}</span>
              <span v-if="item.analysis?.analysis?.slugConflict" class="tag tag-warn">标识冲突</span>
              <span v-if="item.analysis?.analysis?.historyReuse" class="tag tag-warn">历史标识复用</span>
              <span v-if="item.analysis?.analysis?.duplicateGraphic" class="tag tag-warn">重复图形</span>
              <RSelect
                v-if="item.analysis?.analysis?.slugConflict"
                size="sm"
                :model-value="item.action"
                :options="CHECKLIST_CONFLICT_OPTIONS"
                aria-label="标识冲突处理方式"
                style="width: 112px"
                @update:model-value="
                  (val) => (item.action = val as 'create' | 'overwrite' | 'skip')
                "
              />
              <button
                type="button"
                class="btn btn-xs btn-icon"
                aria-label="移出待入库清单"
                @click="removeStaged(item.clientKey)"
              >
                <AppIcon name="close" :size="12" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.creator-shell {
  height: 100%;
  min-height: 0;
  display: flex;
  background: var(--bg);
}

.creator-rail {
  width: clamp(156px, 17vw, 228px);
  flex-shrink: 0;
  background: var(--bg-subtle);
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
}

.rail-head {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  font-size: 11px;
  font-weight: 700;
  color: var(--ink-3);
  letter-spacing: 0.06em;
}

.rail-tabs {
  display: flex;
  flex-direction: column;
}

.rail-tab {
  height: 50px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-2);
  background: transparent;
  text-align: left;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.rail-tab:hover {
  background: var(--bg);
  color: var(--ink);
}

.rail-tab.active {
  background: var(--bg);
  color: var(--ink);
  font-weight: 600;
  box-shadow: inset 3px 0 0 var(--accent);
}

.rail-tab.rail-ai {
  color: var(--violet);
}

.rail-tab.rail-ai.active {
  color: var(--violet);
  background: var(--bg);
  box-shadow: inset 3px 0 0 var(--violet);
}

.rail-target {
  margin-top: auto;
  padding: 14px 16px;
  border-top: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.rail-target-k {
  font-size: 10.5px;
  color: var(--ink-3);
}

.rail-target-name {
  font-size: 13px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rail-target-slug {
  font-size: 11.5px;
  color: var(--ink-3);
}

.creator-bench {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.creator-ai-band {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.ai-band-left {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ai-band-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--violet);
}

.ai-band-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}

.creator-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.creator-split {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(320px, 440px) minmax(0, 1fr);
}

.creator-left {
  border-right: 1px solid var(--line);
  padding: 20px 22px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.creator-right {
  padding: 20px 24px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.creator-single-col {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px var(--pad);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ai-disabled-card {
  max-width: 560px;
  border: 1px solid rgba(var(--violet-rgb), 0.35);
  background: var(--violet-soft);
  padding: 26px 24px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}

.ai-disabled-icon {
  color: var(--violet);
}

.ai-disabled-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 6px;
}

.generation-actions {
  flex: none;
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  align-items: end;
  gap: 10px;
}

.generation-actions.pending {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--bg);
}

.effort-control {
  display: grid;
  gap: 6px;
}

.generation-actions .btn {
  padding-inline: 6px;
}

.generation-stop {
  background: var(--bg-subtle);
  color: var(--accent);
}

.generation-status {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  position: relative;
  overflow: hidden;
  padding: 14px;
  background: var(--accent-soft);
  color: var(--ink-2);
  font-size: 12px;
}

.generation-status strong {
  color: var(--accent);
}

.generation-concept {
  margin: 0;
  color: var(--ink);
  font-size: 14px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.generation-prompt {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.generation-status.pending::after {
  content: '';
  position: absolute;
  bottom: 0;
  width: 30%;
  height: 3px;
  background: var(--accent);
  animation: candidate-scan 1.4s ease-in-out infinite alternate;
}

@keyframes candidate-scan {
  to { transform: translateX(233%); }
}

@media (prefers-reduced-motion: reduce) {
  .generation-status.pending::after { animation: none; width: 100%; }
}

.candidates-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 6px;
}

.candidates-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.cand-card {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 14px 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  background-color: var(--bg);
}

.cand-glyph {
  height: 66px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ink);
}

.cand-sizes {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 10px;
  padding: 4px 0 2px;
  color: var(--ink-2);
}

.cand-sz {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.cand-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
}

.cand-slug {
  font-size: 11px;
  color: var(--ink-3);
}

.slider-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--ink-2);
}

.canvas-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.canvas-tool-group {
  display: flex;
  gap: 6px;
}

.grid-canvas {
  position: relative;
  width: 312px;
  height: 312px;
  max-width: 100%;
  margin: 4px auto;
  border: 1px solid var(--line-strong);
  background-color: var(--bg);
  background-image:
    linear-gradient(to right, var(--line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--line) 1px, transparent 1px);
  background-size: 13px 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  user-select: none;
  touch-action: none;
  color: var(--ink);
}

.grid-canvas.is-region {
  cursor: crosshair;
}

.proposal-compare {
  border: 1px solid rgba(var(--violet-rgb), 0.45);
  background: var(--bg);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.proposal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.proposal-actions {
  display: flex;
  gap: 8px;
}

.proposal-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.proposal-cell {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.proposal-after {
  border-color: var(--violet);
  background: var(--violet-soft);
}

.proposal-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--ink-2);
}

.proposal-stage {
  height: 164px;
  background: var(--bg);
  border: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ink);
}

.canvas-placeholder {
  padding: 24px;
  text-align: center;
  font-size: 13px;
  color: var(--ink-3);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.region-overlay {
  position: absolute;
  border: 2px dashed var(--violet);
  background: rgba(var(--violet-rgb), 0.14);
  pointer-events: none;
}

.canvas-region-bar {
  display: flex;
  gap: 8px;
}

.canvas-stage-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.canvas-coords {
  font-size: 11.5px;
  color: var(--ink-3);
}

.edit-left-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.region-readout {
  padding: 8px 10px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  font-size: 12px;
  color: var(--ink-2);
}

.edit-commit-bar {
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.edit-commit-right {
  display: flex;
  gap: 8px;
}

.svg-dropzone {
  border: 1px dashed var(--line-strong);
  background: var(--bg-subtle);
  padding: 40px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  text-align: center;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.svg-dropzone:hover,
.svg-dropzone.is-dragover {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.paste-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.paste-row {
  display: flex;
  gap: 8px;
}

.ext-bar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}

.ext-search {
  flex: 1;
  min-width: 220px;
}

.catalog-list {
  max-height: min(36vh, 360px);
  overflow-y: auto;
}

.catalog-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 4px;
  border-top: 1px solid var(--line);
  overflow-wrap: anywhere;
}

.custom-src-box {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.custom-src-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.custom-src-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ext-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.ext-card {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 14px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  background-color: var(--bg);
  color: var(--ink);
}

.ext-name {
  font-size: 11.5px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ext-src {
  font-size: 10.5px;
  color: var(--ink-3);
}

.other-proj-list {
  border: 1px solid var(--line);
  display: flex;
  flex-direction: column;
}

.other-proj-item {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
}

.other-proj-item:last-child {
  border-bottom: none;
}

.other-proj-item > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.other-proj-item .mono {
  font-size: 11.5px;
  color: var(--ink-3);
}

.other-proj-item.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.proj-import-bar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}

.checklist-dock {
  flex-shrink: 0;
  border-top: 2px solid var(--accent);
  background: var(--bg-subtle);
  padding: 12px 22px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 224px;
  overflow-y: auto;
}

.checklist-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.checklist-title,
.checklist-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.checklist-items {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.checklist-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.checklist-glyph {
  width: 28px;
  height: 28px;
  border: 1px solid var(--line);
  background: var(--bg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

@media (max-width: 960px) {
  .creator-split {
    grid-template-columns: 1fr;
  }

  .creator-left {
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
}

@media (max-width: 650px) {
  .creator-rail {
    width: 102px;
  }

  .rail-tab {
    padding: 0 10px;
    font-size: 12px;
    gap: 5px;
  }

  .proposal-grid {
    grid-template-columns: 1fr;
  }
}
</style>
