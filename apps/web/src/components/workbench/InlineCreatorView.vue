<script setup lang="ts">
import type {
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
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { aiApi } from '../../api/ai';
import { projectsApi } from '../../api/projects';
import { sourcesApi } from '../../api/sources';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatVersionLabel } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import RSlider from '../base/RSlider.vue';
import SvgGlyph from '../SvgGlyph.vue';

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

export type CreatorAddTab = 'ai' | 'svg' | 'external' | 'project';
export type CreatorEditTab = 'ai-adjust' | 'manual';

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
const route = useRoute();
const router = useRouter();
const toast = useToastStore();

// Active tab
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
const aiStatusLoading = ref(false);
const aiPrompt = ref('');
const aiStyleHint = ref('线性 1.75px 极简几何，统一 24×24 网格');
const referenceIconId = ref('');
const aiGenerating = ref(false);
const aiError = ref('');
const candidates = ref<AiCandidate[]>([]);
const activeCandidateId = ref<string | null>(null);
const candidatePreviewSize = ref<16 | 24 | 32>(24);

// 24x24 interactive canvas state (for AI candidate or existing icon edit)
const canvasSvg = ref('');
const canvasOriginSvg = ref('');
const canvasHistory = ref<string[]>([]);
const compareBefore = ref(false);
const canvasOffsetX = ref(0);
const canvasOffsetY = ref(0);
const canvasScale = ref(100);
const draggingCanvas = ref(false);
const dragStart = ref<{ x: number; y: number; ox: number; oy: number } | null>(null);

// Region selection on 24x24 grid
const regionMode = ref(false);
const regionRect = ref<{ x: number; y: number; width: number; height: number } | null>(null);
const regionStart = ref<{ x: number; y: number } | null>(null);
const regionInstruction = ref('');
const regionBusy = ref(false);
const regionError = ref('');
const canvasEl = ref<HTMLElement | null>(null);

// Edit mode save
const savingEdit = ref(false);
const editSaveError = ref('');

// Local SVG import
const svgPasteCode = ref('');
const svgPasteName = ref('');
const fileInputRef = ref<HTMLInputElement | null>(null);

// External library import
const externalSources = ref<IconSourceItem[]>([]);
const selectedSourceIds = ref<string[]>([]);
const externalQuery = ref('');
const externalSearching = ref(false);
const externalResults = ref<SourceIconItem[]>([]);
const externalSelectedKeys = ref<string[]>([]);
const externalFetching = ref(false);
const externalError = ref('');

// Cross-project import
const otherProjects = ref<ProjectSummary[]>([]);
const otherProjectQuery = ref('');
const sourceProjectId = ref('');
const sourceScope = ref<'draft' | string>('draft');
const sourceReleases = ref<ReleaseSummary[]>([]);
const sourceIcons = ref<Array<{ id: string; slug: string; displayName: string; svg: string; updatedAt?: number }>>([]);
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

function slugifyFallback(name: string, index: number): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || `icon-${Date.now().toString(36).slice(-4)}-${index + 1}`;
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
    canvasOffsetX.value = props.targetIcon.transform.offsetX ?? 0;
    canvasOffsetY.value = props.targetIcon.transform.offsetY ?? 0;
    canvasScale.value = props.targetIcon.transform.scale ?? 100;
    regionRect.value = null;
    compareBefore.value = false;
  }
}

watch(
  () => props.targetIcon?.id,
  () => initEditCanvas(),
  { immediate: true },
);

async function loadAiStatus(): Promise<void> {
  aiStatusLoading.value = true;
  try {
    aiStatus.value = await aiApi.getStatus();
  } catch {
    aiStatus.value = { enabled: false, mode: 'cloud', provider: 'openai', model: '' };
  } finally {
    aiStatusLoading.value = false;
  }
}

async function loadExternalSources(): Promise<void> {
  try {
    const res = await sourcesApi.listMine();
    externalSources.value = res.sources.filter((s) => s.enabled);
    selectedSourceIds.value = externalSources.value.map((s) => s.id);
  } catch {
    void 0;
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
  void router.push({
    path: '/admin',
    query: {
      tab: 'ai',
      returnTo: route.fullPath,
    },
  });
}

async function generateCandidates(): Promise<void> {
  if (!aiPrompt.value.trim()) {
    aiError.value = '请输入想要创作的图标描述';
    return;
  }
  aiError.value = '';
  aiGenerating.value = true;
  try {
    const res = await aiApi.generate({
      prompt: aiPrompt.value.trim(),
      style: aiStyleHint.value.trim() || undefined,
      count: 4,
      projectId: props.project.id,
      referenceIconId: referenceIconId.value || undefined,
    });
    candidates.value = res.candidates;
    if (res.candidates[0]) {
      selectCandidate(res.candidates[0]);
    }
  } catch (error) {
    aiError.value = formatErrorMessage(error, 'AI 生成失败，请调整描述或稍后重试');
  } finally {
    aiGenerating.value = false;
  }
}

function selectCandidate(cand: AiCandidate): void {
  activeCandidateId.value = cand.id;
  canvasSvg.value = cand.svg;
  canvasOriginSvg.value = cand.svg;
  canvasHistory.value = [];
  canvasOffsetX.value = 0;
  canvasOffsetY.value = 0;
  canvasScale.value = 100;
  regionRect.value = null;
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
  if (!canvasSvg.value) {
    return;
  }
  if (regionMode.value) {
    const pt = pointerToGrid(event);
    regionStart.value = pt;
    regionRect.value = { x: pt.x, y: pt.y, width: 0, height: 0 };
  } else {
    draggingCanvas.value = true;
    dragStart.value = {
      x: event.clientX,
      y: event.clientY,
      ox: canvasOffsetX.value,
      oy: canvasOffsetY.value,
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
    const dxUnits = Math.round((dxPx / Math.max(1, box.width)) * 24);
    const dyUnits = Math.round((dyPx / Math.max(1, box.height)) * 24);
    canvasOffsetX.value = Math.max(-6, Math.min(6, dragStart.value.ox + dxUnits));
    canvasOffsetY.value = Math.max(-6, Math.min(6, dragStart.value.oy + dyUnits));
  }
}

function onCanvasPointerUp(): void {
  draggingCanvas.value = false;
  dragStart.value = null;
  if (regionStart.value) {
    regionStart.value = null;
    if (regionRect.value && (regionRect.value.width < 2 || regionRect.value.height < 2)) {
      regionRect.value = null;
    }
  }
}

function onCanvasKeydown(event: KeyboardEvent): void {
  if (!canvasSvg.value) {
    return;
  }
  const step = event.shiftKey ? 2 : 1;
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    canvasOffsetX.value = Math.max(-6, canvasOffsetX.value - step);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    canvasOffsetX.value = Math.min(6, canvasOffsetX.value + step);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    canvasOffsetY.value = Math.max(-6, canvasOffsetY.value - step);
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    canvasOffsetY.value = Math.min(6, canvasOffsetY.value + step);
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
    canvasHistory.value.push(canvasSvg.value);
    canvasSvg.value = res.svg;
    compareBefore.value = false;
    toast.show('已完成局部 AI 修改，可切换“对比原稿”或撤销');
  } catch (error) {
    regionError.value = formatErrorMessage(error, '局部 AI 修改失败，原稿已保持不变');
  } finally {
    regionBusy.value = false;
  }
}

function undoCanvasEdit(): void {
  const prev = canvasHistory.value.pop();
  if (prev) {
    canvasSvg.value = prev;
    compareBefore.value = false;
  }
}

function resetCanvas(): void {
  if (canvasOriginSvg.value) {
    canvasSvg.value = canvasOriginSvg.value;
    canvasHistory.value = [];
    canvasOffsetX.value = 0;
    canvasOffsetY.value = 0;
    canvasScale.value = 100;
    regionRect.value = null;
    compareBefore.value = false;
  }
}

function bakeTransformIntoSvg(svg: string, scalePct: number, ox: number, oy: number): string {
  const scale = scalePct / 100;
  if (Math.abs(scale - 1) < 0.001 && ox === 0 && oy === 0) {
    return svg;
  }
  const cx = 12;
  const cy = 12;
  const tx = (ox / 100) * 24;
  const ty = (oy / 100) * 24;
  return svg.replace(
    /(<svg\b[^>]*>)([\s\S]*?)(<\/svg>)/i,
    `$1<g transform="translate(${(cx + tx).toFixed(2)} ${(cy + ty).toFixed(2)}) scale(${scale.toFixed(3)}) translate(${(-cx).toFixed(2)} ${(-cy).toFixed(2)})">$2</g>$3`,
  );
}

function stageActiveCandidate(): void {
  const cand = candidates.value.find((c) => c.id === activeCandidateId.value);
  if (!canvasSvg.value) {
    return;
  }
  const finalSvg = bakeTransformIntoSvg(
    canvasSvg.value,
    canvasScale.value,
    canvasOffsetX.value,
    canvasOffsetY.value,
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
  savingEdit.value = true;
  editSaveError.value = '';
  try {
    const svgChanged = canvasSvg.value !== canvasOriginSvg.value;
    let latestVersion = props.targetIcon.version;
    if (svgChanged) {
      const replaced = await projectsApi.replaceIcon(props.project.id, props.targetIcon.id, {
        svg: canvasSvg.value,
        expectedVersion: latestVersion,
      });
      latestVersion = replaced.icon.version;
    }
    if (
      Math.abs(canvasScale.value - props.targetIcon.transform.scale) > 0.001 ||
      canvasOffsetX.value !== props.targetIcon.transform.offsetX ||
      canvasOffsetY.value !== props.targetIcon.transform.offsetY
    ) {
      await projectsApi.updateTransform(props.project.id, props.targetIcon.id, {
        transform: {
          ...props.targetIcon.transform,
          scale: Math.round(canvasScale.value),
          offsetX: Math.round(canvasOffsetX.value),
          offsetY: Math.round(canvasOffsetY.value),
        },
        expectedVersion: latestVersion,
      });
    }
    toast.show(`已保存对「${props.targetIcon.displayName}」的调整`);
    emit('saved', 1);
  } catch (error) {
    editSaveError.value = formatErrorMessage(error, '保存图标调整失败');
  } finally {
    savingEdit.value = false;
  }
}

// Local SVG file upload & paste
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
  }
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

// External library search & stage
async function searchExternal(): Promise<void> {
  if (!externalQuery.value.trim()) {
    return;
  }
  if (selectedSourceIds.value.length === 0) {
    externalError.value = '请至少勾选一个外部图标库';
    return;
  }
  externalSearching.value = true;
  externalError.value = '';
  try {
    const res = await sourcesApi.search({
      query: externalQuery.value.trim(),
      sourceIds: selectedSourceIds.value,
      limit: 48,
      start: 0,
    });
    externalResults.value = res.results;
    externalSelectedKeys.value = [];
  } catch (error) {
    externalError.value = formatErrorMessage(error, '外部图标检索失败');
  } finally {
    externalSearching.value = false;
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
      checklistError.value = '待入库清单中存在重名、历史标识或重复图形提示，请核对后点击“确认写入草稿”。';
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
          allowDuplicateGraphic: row.status === 'duplicate_graphic' && !shouldSkip ? true : undefined,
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
    class="creator-shell"
    :class="{ 'ai-skin': isAiSkin }"
    data-testid="inline-creator"
  >
    <!-- Top bar: Back + clear tabs (Add: AI first, then SVG/External/Project; Edit: AI Adjust / Manual) -->
    <header class="creator-head">
      <div class="creator-head-left">
        <button type="button" class="btn btn-sm" @click="emit('close')">
          <AppIcon name="back" :size="14" />
          <span>返回草稿</span>
        </button>

        <div v-if="mode === 'add'" class="subtabs creator-tabs" role="tablist" aria-label="添加图标方式">
          <button
            type="button"
            role="tab"
            :aria-selected="activeAddTab === 'ai'"
            class="subtab subtab-ai"
            :class="{ active: activeAddTab === 'ai' }"
            @click="activeAddTab = 'ai'"
          >
            <AppIcon name="sparkle" :size="13" />
            <span>✦ AI 创作</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeAddTab === 'svg'"
            class="subtab"
            :class="{ active: activeAddTab === 'svg' }"
            @click="activeAddTab = 'svg'"
          >
            <span>导入 SVG</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeAddTab === 'external'"
            class="subtab"
            :class="{ active: activeAddTab === 'external' }"
            @click="activeAddTab = 'external'"
          >
            <span>外部图标库</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeAddTab === 'project'"
            class="subtab"
            :class="{ active: activeAddTab === 'project' }"
            @click="activeAddTab = 'project'"
          >
            <span>从其他项目导入</span>
          </button>
        </div>

        <div v-else class="subtabs creator-tabs" role="tablist" aria-label="编辑图标方式">
          <button
            type="button"
            role="tab"
            :aria-selected="activeEditTab === 'ai-adjust'"
            class="subtab subtab-ai"
            :class="{ active: activeEditTab === 'ai-adjust' }"
            @click="activeEditTab = 'ai-adjust'"
          >
            <AppIcon name="sparkle" :size="13" />
            <span>✦ AI 调整</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeEditTab === 'manual'"
            class="subtab"
            :class="{ active: activeEditTab === 'manual' }"
            @click="activeEditTab = 'manual'"
          >
            <AppIcon name="crop" :size="13" />
            <span>手动微调</span>
          </button>
        </div>
      </div>

      <div v-if="mode === 'edit' && targetIcon" class="creator-edit-badge">
        <span class="tag tag-ai">正在调整：{{ targetIcon.displayName }} ({{ targetIcon.slug }})</span>
      </div>
    </header>

    <!-- Main two-column creator stage -->
    <div class="creator-body">
      <!-- ==================== AI CREATE / AI ADJUST / MANUAL CANVAS ==================== -->
      <div
        v-if="(mode === 'add' && activeAddTab === 'ai') || mode === 'edit'"
        class="creator-split"
      >
        <!-- Left column: prompt / reference / candidates OR manual controls -->
        <div class="creator-left">
          <!-- AI disabled empty state -->
          <div
            v-if="isAiSkin && !aiStatusLoading && !aiStatus.enabled"
            class="ai-disabled-card"
            data-testid="ai-disabled-notice"
          >
            <div class="ai-disabled-icon">
              <AppIcon name="sparkle" :size="22" />
            </div>
            <h3>AI 图标创作服务尚未启用</h3>
            <p class="field-hint">
              管理员需先在平台管理中完成 AI 模型地址、密钥配置，并通过「连接 + SVG 合规」测试后开启该功能。
            </p>
            <div class="ai-disabled-actions">
              <button
                v-if="auth.isAdmin"
                type="button"
                class="btn btn-ai"
                @click="goAdminAiConfig"
              >
                <AppIcon name="settings" :size="14" />
                <span>去 AI 配置</span>
              </button>
              <button
                v-if="mode === 'add'"
                type="button"
                class="btn"
                @click="activeAddTab = 'svg'"
              >
                改用导入 SVG
              </button>
              <button
                v-else
                type="button"
                class="btn"
                @click="activeEditTab = 'manual'"
              >
                切换到手动微调
              </button>
            </div>
          </div>

          <!-- AI Create controls (add mode) -->
          <template v-else-if="mode === 'add' && activeAddTab === 'ai'">
            <div class="ai-head-strip">
              <span class="tag tag-ai">
                <AppIcon name="sparkle" :size="11" />
                <span>单色 24×24 图标生成</span>
              </span>
              <span v-if="aiStatus.model" class="mono ai-model-name">{{ aiStatus.model }}</span>
            </div>

            <div class="field">
              <label class="field-label">图标描述（中文或英文语义）</label>
              <textarea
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
              <label class="field-label">参考已有图标风格（可选，单次最多 1 枚，仅限当前项目内已授权图标）</label>
              <RSelect
                v-model="referenceIconId"
                :options="referenceIconOptions"
                aria-label="参考已有图标风格"
              />
            </div>

            <div v-if="aiError" class="form-error" role="alert">{{ aiError }}</div>

            <button
              type="button"
              class="btn btn-ai btn-block"
              :disabled="aiGenerating || !aiPrompt.trim()"
              @click="generateCandidates"
            >
              <AppIcon name="sparkle" :size="14" />
              <span>{{ aiGenerating ? '正在生成并校验 SVG 合规性...' : '生成 4 枚单色候选图标' }}</span>
            </button>

            <!-- 4 candidates grid -->
            <div v-if="candidates.length > 0" class="candidates-wrap">
              <div class="candidates-head">
                <span class="field-label">候选方案（点击送入右侧 24×24 画布精修）</span>
                <div class="seg-filter seg-xs">
                  <button
                    v-for="sz in ([16, 24, 32] as const)"
                    :key="sz"
                    type="button"
                    class="seg-btn mono"
                    :class="{ active: candidatePreviewSize === sz }"
                    @click="candidatePreviewSize = sz"
                  >
                    {{ sz }}px
                  </button>
                </div>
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
                    <SvgGlyph :svg="cand.svg" :size="candidatePreviewSize" />
                  </div>
                  <span class="cand-name">{{ cand.name }}</span>
                  <span class="cand-slug mono">{{ cand.suggestedSlug }}</span>
                </button>
              </div>
            </div>
          </template>

          <!-- Edit mode left controls: AI Region Adjust OR Manual Fine-tune -->
          <template v-else-if="mode === 'edit'">
            <div v-if="activeEditTab === 'ai-adjust'" class="edit-left-stack">
              <div class="banner-ai">
                在右侧 24×24 画布中打开「框选局部」，框出需要调整的局部区域并输入修改说明；选区外的路径会受完整性校验保护。
              </div>

              <div class="field">
                <label class="field-label">当前选区（24×24 坐标）</label>
                <div class="mono region-readout">
                  {{
                    regionRect
                      ? `x=${regionRect.x}, y=${regionRect.y}, w=${regionRect.width}, h=${regionRect.height}`
                      : '尚未框选区域（请在右侧画布按住鼠标拖拽框选）'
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
                :disabled="regionBusy || !regionRect || !regionInstruction.trim()"
                @click="applyRegionEdit"
              >
                <AppIcon name="sparkle" :size="14" />
                <span>{{ regionBusy ? '局部重绘与校验中...' : '对选区执行 AI 修改' }}</span>
              </button>
            </div>

            <div v-else class="edit-left-stack">
              <div class="banner-accent">
                手动微调支持直接拖拽右侧 24×24 画布、点击画布后按方向键（Shift 步进 2px）或使用下方光学滑杆。
              </div>

              <div class="field">
                <label class="field-label">光学缩放：{{ Math.round(canvasScale) }}%</label>
                <RSlider v-model="canvasScale" :min="50" :max="150" :step="2" width="100%" aria-label="光学缩放" />
              </div>

              <div class="field">
                <label class="field-label">水平位移 X：{{ canvasOffsetX }}%</label>
                <RSlider v-model="canvasOffsetX" :min="-30" :max="30" :step="1" width="100%" aria-label="水平位移 X" />
              </div>

              <div class="field">
                <label class="field-label">垂直位移 Y：{{ canvasOffsetY }}%</label>
                <RSlider v-model="canvasOffsetY" :min="-30" :max="30" :step="1" width="100%" aria-label="垂直位移 Y" />
              </div>
            </div>

            <div v-if="editSaveError" class="form-error" role="alert">{{ editSaveError }}</div>

            <div class="edit-commit-bar">
              <button type="button" class="btn" @click="resetCanvas">
                <AppIcon name="undo" :size="13" />
                <span>重置为原图标</span>
              </button>
              <button
                type="button"
                class="btn btn-blue"
                :disabled="savingEdit"
                @click="saveEditToExistingIcon"
              >
                {{ savingEdit ? '保存中...' : '保存覆盖当前草稿图标' }}
              </button>
            </div>
          </template>
        </div>

        <!-- Right column: 24x24 interactive canvas + region edit + compare + stage button -->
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

          <div
            ref="canvasEl"
            class="grid-canvas"
            :class="{ 'is-region': regionMode }"
            tabindex="0"
            aria-label="24乘24 图标交互画布，支持鼠标拖拽和方向键微调"
            @pointerdown="onCanvasPointerDown"
            @pointermove="onCanvasPointerMove"
            @pointerup="onCanvasPointerUp"
            @pointerleave="onCanvasPointerUp"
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
                :offset-x="canvasOffsetX"
                :offset-y="canvasOffsetY"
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
          <div v-if="mode === 'add' && canvasSvg && regionMode && aiStatus.enabled" class="canvas-region-bar">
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
          <div v-if="mode === 'add' && regionError" class="form-error" role="alert">{{ regionError }}</div>

          <div v-if="mode === 'add' && canvasSvg" class="canvas-stage-foot">
            <div class="mono canvas-coords">
              缩放 {{ Math.round(canvasScale) }}% · 偏移 ({{ canvasOffsetX }}%, {{ canvasOffsetY }}%)
            </div>
            <button type="button" class="btn btn-ai" @click="stageActiveCandidate">
              <AppIcon name="plus" :size="14" />
              <span>加入待入库清单</span>
            </button>
          </div>
        </div>
      </div>

      <!-- ==================== LOCAL SVG UPLOAD / PASTE ==================== -->
      <div v-else-if="mode === 'add' && activeAddTab === 'svg'" class="creator-single-col">
        <div class="svg-dropzone" @click="fileInputRef?.click()">
          <input
            ref="fileInputRef"
            type="file"
            accept=".svg,image/svg+xml"
            multiple
            class="visually-hidden"
            @change="handleSvgFiles(($event.target as HTMLInputElement).files)"
          />
          <AppIcon name="upload" :size="24" />
          <strong>点击选择或多个 SVG 文件加入待入库清单</strong>
          <span class="field-hint">支持单色与多色 SVG，入库前自动执行安全清理与单色化预检</span>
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
            rows="4"
            placeholder="<svg viewBox=&quot;0 0 24 24&quot; ...>...</svg>"
          />
        </div>
      </div>

      <!-- ==================== EXTERNAL ICON LIBRARY ==================== -->
      <div v-else-if="mode === 'add' && activeAddTab === 'external'" class="creator-single-col">
        <div class="ext-bar">
          <div class="search-box ext-search">
            <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
            <input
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
            :disabled="externalSelectedKeys.length === 0 || externalFetching"
            @click="stageExternalPicked"
          >
            {{ externalFetching ? '拉取中...' : `加入待入库清单 (${externalSelectedKeys.length})` }}
          </button>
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
            <SvgGlyph v-if="item.svg" :svg="item.svg" :size="24" />
            <span class="ext-name mono">{{ item.iconName }}</span>
            <span class="ext-src">{{ item.sourceName }}</span>
          </button>
        </div>
        <div v-else class="field-hint">输入关键词搜索外部开源图标库（离线模式下仅展示已同步缓存的库）。</div>
      </div>

      <!-- ==================== IMPORT FROM OTHER PROJECT (R27) ==================== -->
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
                style="width: 190px"
                @change="loadSourceProjectIcons"
              />
              <input
                v-model="sourceIconSearch"
                type="text"
                class="input"
                placeholder="筛选来源图标..."
              />
              <button
                type="button"
                class="btn btn-blue"
                :disabled="pickedSourceIconIds.length === 0 || copyAnalyzing || copyCommitting"
                @click="runProjectCopy"
              >
                {{ copyAnalyzing ? '预检中...' : copyCommitting ? '导入中...' : `复制到本项目 (${pickedSourceIconIds.length})` }}
              </button>
            </div>

            <div v-if="copyError" class="form-error" role="alert">{{ copyError }}</div>

            <!-- Conflicts if any -->
            <div v-if="copyAnalysis && copyAnalysis.some((r) => r.status !== 'ready')" class="checklist-box">
              <div class="checklist-head">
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
                <template v-if="isResolvableCopyConflict(row.status) && copyActions[copyRowKey(row)]">
                  <RSelect
                    size="sm"
                    :model-value="copyActions[copyRowKey(row)]!.action"
                    :options="copyConflictOptions(row.status)"
                    aria-label="冲突处理方式"
                    style="width: 112px"
                    @update:model-value="(val) => (copyActions[copyRowKey(row)]!.action = val as 'copy' | 'rename' | 'skip')"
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
                <SvgGlyph :svg="icon.svg" :size="24" />
                <span class="ext-name">{{ icon.displayName }}</span>
                <span class="ext-src mono">{{ icon.slug }}</span>
              </button>
            </div>
          </template>
        </div>
      </div>

      <!-- ==================== SHARED IMPORT CHECKLIST (R17 / R20) ==================== -->
      <section
        v-if="mode === 'add' && activeAddTab !== 'project' && stagedItems.length > 0"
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
              style="width: 180px"
            />
          </div>
          <div class="checklist-actions">
            <button type="button" class="btn btn-sm" @click="stagedItems = []">清空清单</button>
            <button
              type="button"
              class="btn btn-sm btn-blue"
              :disabled="analyzingChecklist || committingChecklist"
              @click="stagedItems.some((i) => i.analysis) ? commitChecklist() : analyzeAndCommitChecklist()"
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
            <input v-model="item.displayName" type="text" class="input" style="width: 150px" placeholder="中文名" />
            <input v-model="item.slug" type="text" class="input mono" style="width: 160px" placeholder="slug" />
            <span class="tag">{{ item.sourceName }}</span>
            <span v-if="item.analysis?.analysis?.slugConflict" class="tag tag-warn">标识冲突</span>
            <span v-if="item.analysis?.analysis?.duplicateGraphic" class="tag tag-warn">重复图形</span>
            <RSelect
              v-if="item.analysis?.analysis?.slugConflict"
              size="sm"
              :model-value="item.action"
              :options="CHECKLIST_CONFLICT_OPTIONS"
              aria-label="标识冲突处理方式"
              style="width: 112px"
              @update:model-value="(val) => (item.action = val as 'create' | 'overwrite' | 'skip')"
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
</template>

<style scoped>
.creator-shell {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.creator-head {
  flex-shrink: 0;
  padding: 0 24px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.creator-head-left {
  display: flex;
  align-items: center;
  gap: 16px;
}

.creator-tabs {
  margin-bottom: -1px;
  border-bottom: none;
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
  grid-template-columns: minmax(320px, 420px) minmax(0, 1fr);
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
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ai-disabled-card {
  border: 1px solid rgba(var(--violet-rgb), 0.35);
  background: var(--violet-soft);
  padding: 24px 20px;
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

.ai-head-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ai-model-name {
  font-size: 11px;
  color: var(--ink-3);
}

.candidates-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 6px;
}

.candidates-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.seg-xs {
  height: 26px;
}

.seg-xs .seg-btn {
  padding: 0 7px;
  font-size: 10.5px;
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
  padding: 12px 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  background-color: var(--bg);
}

.cand-glyph {
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ink);
}

.cand-name {
  font-size: 12px;
  font-weight: 600;
}

.cand-slug {
  font-size: 10.5px;
  color: var(--ink-3);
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
  color: var(--ink);
}

.grid-canvas.is-region {
  cursor: crosshair;
}

.canvas-placeholder {
  padding: 24px;
  text-align: center;
  font-size: 12px;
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
  padding-top: 8px;
  border-top: 1px solid var(--line);
}

.canvas-coords {
  font-size: 11px;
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
  font-size: 11.5px;
  color: var(--ink-2);
}

.edit-commit-bar {
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.svg-dropzone {
  border: 1px dashed var(--line-strong);
  background: var(--bg-subtle);
  padding: 36px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  text-align: center;
}

.svg-dropzone:hover {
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
}

.ext-search {
  flex: 1;
  min-width: 240px;
}

.ext-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.ext-card {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 12px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  background-color: var(--bg);
  color: var(--ink);
}

.ext-name {
  font-size: 11px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ext-src {
  font-size: 10px;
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
  font-size: 11px;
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
}

.checklist-dock {
  flex-shrink: 0;
  border-top: 1px solid var(--line-strong);
  background: var(--bg-subtle);
  padding: 12px 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 220px;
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

@media (max-width: 900px) {
  .creator-split {
    grid-template-columns: 1fr;
  }

  .creator-left {
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
}
</style>
