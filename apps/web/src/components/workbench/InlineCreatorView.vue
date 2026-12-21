<script setup lang="ts">
import type {
  AdminIconifyCatalogItem,
  AiCandidate,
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
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import AiWorkspace from './AiWorkspace.vue';
import { projectsApi } from '../../api/projects';
import IconifyCatalog from './IconifyCatalog.vue';
import { catalogAction } from './iconify-catalog';
import { sourcesApi } from '../../api/sources';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatVersionLabel } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import SvgGlyph from '../SvgGlyph.vue';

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
  refresh: [];
}>();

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

const mode = ref(props.mode);
const targetIcon = ref(props.targetIcon);
const creation = ref<InstanceType<typeof AiWorkspace>>();
const adjustment = ref<InstanceType<typeof AiWorkspace>>();
const studio = computed(() => (mode.value === 'edit' ? adjustment.value : creation.value));
const showReview = ref(false);
const creating = computed(() => mode.value === 'add' && activeAddTab.value === 'ai');
const editing = computed(() => mode.value === 'edit');
const targets = computed(() => props.existingIcons.map(i => ({
  value: i.id, label: (i.displayName || i.slug) + ' · ' + i.slug,
})));
function pickTarget(id: string) {
  targetIcon.value = props.existingIcons.find(i => i.id === id) ?? null;
}
const visitedCreation = ref(mode.value === 'add');
function activate(next: 'add' | 'edit') {
  if (next === 'add') visitedCreation.value = true;
  showReview.value = false;
  mode.value = next;
  activeEditTab.value = 'ai-adjust';
  activeAddTab.value = 'ai';
}
function switchMode() {
  if (studio.value?.saving || committingChecklist.value || analyzingChecklist.value) return;
  activate(editing.value ? 'add' : 'edit');
}
// 保存事件发生在提交锁释放前。仅刷新图标列表，避免重新挂载另一侧未保存的工作区。
function finishEdit() {
  if (!creation.value?.dirty && !stagedItems.value.length) return emit('saved', 1);
  targetIcon.value = null;
  activate('add');
  emit('refresh');
}
function finishAdd(count: number) {
  if (adjustment.value?.dirty) activate('edit');
  else if (creation.value?.pending || (activeAddTab.value !== 'ai' && creation.value?.dirty)) activate('add');
  else return emit('saved', count);
  emit('refresh');
}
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
const catalogItems = ref<AdminIconifyCatalogItem[]>([]);
const catalogLoading = ref(false);
const catalogError = ref('');
const choosingPrefix = ref('');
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

const hasUnsavedWork = computed(() => !!creation.value?.dirty || !!adjustment.value?.dirty || !!stagedItems.value.length);
function discardUnsavedWork() {
  stagedItems.value = [];
  creation.value?.discard();
  adjustment.value?.discard();
}
defineExpose({ hasUnsavedWork, discardUnsavedWork });
function moveTab(e: KeyboardEvent) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const tabs = Array.from((e.currentTarget as HTMLElement).querySelectorAll('button'));
  const index = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  const next = tabs[(index + tabs.length + (e.key === 'ArrowRight' ? 1 : -1)) % tabs.length];
  next?.focus();
  next?.click();
}
function stage(item: AiCandidate) {
  checklistError.value = '';
  stagedItems.value.push({
    clientKey: item.id + '-' + Date.now(),
    displayName: item.name,
    slug: item.suggestedSlug,
    svg: item.svg,
    sourceKind: 'ai',
    sourceName: 'AI 创作',
    license: 'Team-Owned (AI Generated)',
    action: 'create',
  });
  toast.show('已加入核对清单');
}
function slugifyFallback(name: string, index: number): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || `icon-${Date.now().toString(36).slice(-4)}-${index + 1}`;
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

function toggleCatalog() {
  catalogOpen.value = !catalogOpen.value;
  if (!catalogOpen.value) return;
  customSourceOpen.value = false;
  void loadCatalog();
}

async function chooseLibrary(item: AdminIconifyCatalogItem, query = '') {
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
      externalSources.value = [...externalSources.value.filter((s) => s.id !== id), source];
      toast.show(`已启用「${source.name}」`);
    }
    if (action === 'enable' || !externalSources.value.some((s) => s.id === id)) {
      await loadExternalSources();
    }
    if (!id || !externalSources.value.some((s) => s.id === id)) {
      catalogError.value = '图库列表已变化，请刷新目录后重试';
      return;
    }
    selectedSourceFilter.value = id;
    if (query) {
      resetExternalResults();
      externalQuery.value = query;
    }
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
    if (version === searchVersion)
      externalError.value = formatErrorMessage(error, '外部图标检索失败');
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
  if (analyzingChecklist.value || committingChecklist.value || stagedItems.value.length === 0) {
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
        needsManualConfirm = true;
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
  if (committingChecklist.value) return;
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
      if (createdCount) emit('refresh');
      const success = new Set(
        res.results.filter((r) => r.status !== 'skipped').map((r) => toCommit[r.index]?.clientKey),
      );
      stagedItems.value = stagedItems.value
        .filter((i) => !success.has(i.clientKey))
        .map((i) => ({ ...i, analysis: undefined }));
      const committed = toCommit
        .filter((i) => success.has(i.clientKey))
        .map((i) => i.slug)
        .join('、');
      checklistError.value = `已写入 ${committed || '0 项'}，有 ${skippedItems.length} 项被跳过：${skippedItems[0]?.message ?? '请检查标识后重试'}`;
    } else {
      stagedItems.value = [];

      finishAdd(createdCount);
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
            row.status === 'duplicate_graphic' || row.status === 'history_slug' ? 'copy' : 'rename',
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
      finishAdd(res.createdCount);
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '跨项目导入失败');
  } finally {
    copyCommitting.value = false;
  }
}

let sourcesRequested = false;
function prepareSources() {
  if (!sourcesRequested && mode.value === 'add') {
    sourcesRequested = true;
    void loadExternalSources();
    void loadOtherProjects();
  }
}
onMounted(prepareSources);
watch(mode, prepareSources);
</script>

<template>
  <div id="creator" class="creator-shell" data-testid="inline-creator">
    <aside
      :inert="!!studio?.saving || analyzingChecklist || committingChecklist"
      id="rail"
      class="creator-rail"
    >
      <div class="rail-head mono">
        {{ mode === 'add' ? '添加方式' : '调整方式' }}
      </div>

      <div
        v-if="mode === 'add'"
        class="rail-tabs"
        @keydown="moveTab"
        role="tablist"
        aria-orientation="horizontal"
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
        @keydown="moveTab"
        role="tablist"
        aria-orientation="horizontal"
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

      <button v-if="editing || (creating && existingIcons.length)" class="rail-tab switch-mode" @click="switchMode">
        {{editing ? 'AI 创作' : '编辑已有图标'}}
      </button>
      <div v-if="editing && targetIcon" class="rail-target">
        <span class="rail-target-k mono">正在编辑</span>
        <strong class="rail-target-name">{{ targetIcon.displayName }}</strong>
        <span class="rail-target-slug mono">{{ targetIcon.slug }}</span>
      </div>
      <button
        v-if="mode === 'add' && activeAddTab === 'ai'"
        class="review"
        :aria-expanded="showReview"
        @click="showReview = !showReview"
      >
        <AppIcon name="check" /> 核对清单 · {{ stagedItems.length }}
      </button>
    </aside>

    <div id="bench" class="creator-bench">
      <div class="creator-body">
        <AiWorkspace
          v-if="visitedCreation" v-show="creating" ref="creation" :key="project.id + '-new'"
          :project-id="project.id" :icons="existingIcons"
          :visible="creating" :manual="false" :review="showReview"
          :staged="stagedItems.map((i) => i.svg)"
          :locked="analyzingChecklist || committingChecklist"
          @stage="stage" @close="emit('close')"
        />
        <AiWorkspace
          v-if="targetIcon" v-show="editing" ref="adjustment" :key="project.id + '-' + targetIcon.id"
          :project-id="project.id" :icons="existingIcons" :icon="targetIcon"
          :visible="editing" :manual="activeEditTab === 'manual'"
          :staged="[]" :locked="false"
          @saved="finishEdit" @close="emit('close')" @adjust="activeEditTab = 'ai-adjust'"
        />
        <div v-else-if="editing" class="target-picker">
          <h2>编辑已有图标</h2>
          <p>从本项目选择一枚草稿图标。创作会话会保留在当前工作台。</p>
          <RSelect :options="targets" aria-label="选择草稿图标" placeholder="选择草稿图标" @change="pickTarget"/>
        </div>
        <!-- ==================== LOCAL SVG UPLOAD / DRAG-DROP / PASTE ==================== -->
        <div v-if="mode === 'add' && activeAddTab === 'svg'" class="creator-single-col">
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
            <span class="field-hint"
              >支持批量选择单色与多色 SVG，入库前自动执行安全清理与单色化预检</span
            >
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
              placeholder='<svg viewBox="0 0 24 24" ...>...</svg>'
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
              @click="
                catalogOpen = false;
                customSourceOpen = !customSourceOpen;
              "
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
              {{ externalFetching ? '拉取中...' : `加入核对清单 (${externalSelectedKeys.length})` }}
            </button>
          </div>

          <div v-if="sourcesError" class="form-error" role="alert">
            {{ sourcesError }}
            <button type="button" class="btn" @click="loadExternalSources">刷新已启用图库</button>
          </div>
          <div v-else-if="sourcesLoading" class="field-hint" role="status">正在刷新已启用图库…</div>
          <section
            v-if="catalogOpen"
            class="card-box custom-src-box catalog-panel"
            aria-label="Iconify 在线目录"
          >
            <div v-if="offlineMode" class="field-hint">
              离线模式下无法访问 Iconify
              在线目录。请从上方选择已同步的图库，或通过自定义图库导入本地文件。
            </div>
            <template v-else>
              <div v-if="catalogError" class="form-error" role="alert">
                {{ catalogError }}
                <button type="button" class="btn" @click="loadCatalog">刷新目录</button>
              </div>
              <div v-if="catalogLoading" class="field-hint" role="status">
                正在加载 Iconify 在线目录…
              </div>
              <IconifyCatalog
                v-else-if="catalogItems.length"
                :items="catalogItems"
                :choosing="choosingPrefix"
                @choose="chooseLibrary"
              />
              <div v-else-if="!catalogError" class="field-hint" role="status">
                Iconify 目录暂时为空。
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
                :accept="
                  customSourceMode === 'json' ? '.json,application/json' : '.zip,application/zip'
                "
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
              <span
                >请在左侧选择一个来源项目，支持从其已发布版本或草稿区挑选图标复制入当前草稿</span
              >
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
                              'copy' | 'rename' | 'skip')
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
          v-if="
            mode === 'add' &&
            activeAddTab !== 'project' &&
            (activeAddTab !== 'ai' ? stagedItems.length > 0 : showReview)
          "
          :inert="analyzingChecklist || committingChecklist"
          id="checklist"
          class="checklist-dock"
          data-testid="creator-checklist"
        >
          <div class="checklist-head">
            <div class="checklist-title">
              <strong>核对清单 ({{ stagedItems.length }})</strong>
              <RSelect
                v-model="targetGroupId"
                :options="targetGroupOptions"
                aria-label="目标分组"
                style="width: 186px"
              />
            </div>
            <div class="checklist-actions">
              <button type="button" class="btn btn-sm" @click="stagedItems = []">清空清单</button>
              <button v-if="activeAddTab === 'ai'" class="btn btn-sm" @click="showReview = false">
                继续创作
              </button>
              <button
                type="button"
                class="btn btn-sm btn-blue"
                :disabled="
                  !stagedItems.length ||
                  analyzingChecklist ||
                  committingChecklist ||
                  !!studio?.saving
                "
                @click="
                  stagedItems.every((i) => i.analysis)
                    ? commitChecklist()
                    : analyzeAndCommitChecklist()
                "
              >
                {{
                  analyzingChecklist
                    ? '校验中...'
                    : committingChecklist
                      ? '写入中...'
                      : stagedItems.every((i) => i.analysis)
                        ? '确认写入草稿'
                        : '确认加入草稿'
                }}
              </button>
            </div>
          </div>

          <p v-if="activeAddTab === 'ai'" class="field-hint">
            请核对图形、显示名和标识。加入草稿后仍需单独发布。
          </p>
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
                @input="
                  item.analysis = undefined;
                  item.confirmDuplicateGraphic = false;
                  item.confirmHistorySlug = false;
                  item.action = 'create';
                "
                type="text"
                class="input mono"
                style="width: 160px"
                placeholder="slug"
              />
              <span class="tag">{{ item.sourceName }}</span>
              <small v-if="item.license">{{ item.license }}</small>
              <span v-if="item.analysis?.analysis?.slugConflict" class="tag tag-warn"
                >标识冲突</span
              >
              <span v-if="item.analysis?.analysis?.historyReuse" class="tag tag-warn"
                >历史标识复用</span
              >
              <span v-if="item.analysis?.analysis?.duplicateGraphic" class="tag tag-warn"
                >重复图形</span
              >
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
.target-picker {
  margin: auto;
  width: min(400px, 90%);
  display: grid;
  gap: 16px;
}
.creator-rail .switch-mode { color: var(--accent); flex-shrink: 0 }
.creator-rail .review { flex-shrink: 0 }
@media (max-width: 655px) {
  .creator-rail .rail-tabs { justify-content: flex-start; gap: 14px }
}
.creator-shell {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}
.creator-rail,
.rail-tabs,
.rail-tab,
.rail-target,
.review {
  display: flex;
  align-items: center;
  gap: 8px;
}
.creator-rail {
  padding: 0 var(--pad);
  border-bottom: 1px solid var(--line);
  justify-content: space-between;
  flex-shrink: 0;
}
.rail-tabs {
  gap: clamp(12px, 2vw, 32px);
  overflow-x: auto;
}
.rail-tab,
.review {
  height: 47px;
  white-space: nowrap;
  font-size: 13px;
  color: var(--ink-2);
  border-bottom: 2px solid transparent;
}
.rail-tab.active,
.review {
  color: var(--accent);
  font-weight: 600;
}
.rail-tab.active {
  border-color: var(--accent);
}
.rail-target {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}
.rail-head,
.rail-target-k {
  display: none;
}
@media (max-width: 655px) {
  .creator-rail {
    padding: 0 10px;
    flex-wrap: wrap;
    gap: 0;
  }
  .rail-tab,
  .review {
    height: 36px;
    font-size: 12px;
  }
  .rail-tab svg,
  .rail-target {
    display: none;
  }
  .review {
    margin-left: auto;
  }
  .rail-tabs {
    width: 100%;
    justify-content: space-around;
    gap: 6px;
  }
}
.creator-bench {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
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
.creator-single-col {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px var(--pad);
  display: flex;
  flex-direction: column;
  gap: 16px;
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
  transition:
    border-color 0.14s ease,
    background-color 0.14s ease;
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
  .catalog-panel {
    padding: 10px;
  }

  .ext-search {
    min-width: min(100%, 180px);
  }

  .checklist-dock {
    padding: 10px;
    max-height: 45%;
  }
  .checklist-title,
  .checklist-actions {
    flex-wrap: wrap;
  }
}
</style>
