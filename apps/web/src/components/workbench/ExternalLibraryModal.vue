<script setup lang="ts">
import {
  ICONIFY_PREVIEW_PAGE_SIZE,
  type AdminIconifyCatalogItem,
  type GroupItem,
  type IconItem,
  type IconSourceItem,
  type ProjectSummary,
  type SourceIconItem,
} from '@rinova/shared';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { sourcesApi } from '../../api/sources';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import SvgGlyph from '../SvgGlyph.vue';
import { prepareExternal } from './external-import';
import {
  buildPreviewSourceIcon,
  extractSourcePrefix,
  isSyncedLibrarySource,
  partitionExternalLibraries,
  resolveReliableLibraryOfficialUrl,
  resolveReliableUnsyncedOfficialUrl,
  selectionKeyForIcon,
  type UnsyncedLibraryEntry,
} from './external-library-state';
import { formatSourceReplicaStatus, pickSingleOrMulti } from './import-modals-state';
import { origin, searchTerms, sourceCount } from './library-query';
import StreamEnd from './StreamEnd.vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    project: ProjectSummary;
    groups: GroupItem[];
    existingIcons: IconItem[];
    defaultGroupId?: string;
    initialSourceId?: string | null;
  }>(),
  {
    defaultGroupId: '',
    initialSourceId: null,
  },
);

const emit = defineEmits<{
  close: [];
  imported: [count: number];
  groupsChanged: [];
}>();

const auth = useAuthStore();
const toast = useToastStore();

const sources = ref<IconSourceItem[]>([]);
const sourcesLoading = ref(false);
const sourcesError = ref('');
const offlineMode = ref(false);

const activeSourceId = ref('');
const activeUnsyncedPrefix = ref('');
const libraryFilter = ref('');
const mobileRailExpanded = ref(false);

// Unsynced online catalog listed in the lower section of the left rail (zero sample preloading)
const catalogItems = ref<AdminIconifyCatalogItem[]>([]);
const catalogLoading = ref(false);
const catalogError = ref('');
const syncingPrefixes = ref(new Set<string>());
const catalogTotals = ref(new Map<string, number>());

// Icon search & pagination (supports both synced sources and on-demand unsynced preview)
const iconQuery = ref('');
const icons = ref<SourceIconItem[]>([]);
const searching = ref(false);
const searchError = ref('');
const cursors = ref<Array<{ term: string; start: number; previous?: string }>>([]);
const previewPage = ref(0);
const previewTotal = ref(0);
const previewQueryTerm = ref('');
const seenKeys = new Set<string>();
let searchToken = 0;
let catalogToken = 0;
let queryTimer: ReturnType<typeof setTimeout> | undefined;

// Cross-library persistent selection within the current modal session
const multiSelect = ref(false);
const pickedKeys = ref<string[]>([]);
const pickedByKey = ref(new Map<string, SourceIconItem>());
const savedKeys = ref(new Set<string>());

// Target group & inline group creation
const targetGroupId = ref('');
const creatingGroup = ref(false);
const newGroupName = ref('');
const newGroupBusy = ref(false);
const newGroupError = ref('');

// Commit & admin replica re-sync
const committing = ref(false);
const commitError = ref('');
const syncingSourceIds = ref(new Set<string>());
const pollTimers = new Map<string, ReturnType<typeof setTimeout>>();

const catalogByPrefix = computed(() => {
  const map = new Map<string, AdminIconifyCatalogItem>();
  for (const item of catalogItems.value) {
    map.set(item.prefix.toLowerCase(), item);
  }
  return map;
});

const allPartitionedLibraries = computed(() =>
  partitionExternalLibraries(sources.value, catalogItems.value, ''),
);

const partitionedLibraries = computed(() =>
  partitionExternalLibraries(sources.value, catalogItems.value, libraryFilter.value),
);

const filteredSyncedSources = computed(() => partitionedLibraries.value.syncedSources);
const filteredUnsyncedLibraries = computed(() => partitionedLibraries.value.unsyncedLibraries);

const allUnsyncedByPrefix = computed(() => {
  const map = new Map<string, UnsyncedLibraryEntry>();
  for (const entry of allPartitionedLibraries.value.unsyncedLibraries) {
    map.set(entry.prefix.toLowerCase(), entry);
  }
  return map;
});

const activeSource = computed<IconSourceItem | null>(
  () =>
    sources.value.find(
      (s) => s.id === activeSourceId.value && isSyncedLibrarySource(s),
    ) ?? null,
);

const activeUnsyncedLibrary = computed<UnsyncedLibraryEntry | null>(() => {
  if (!activeUnsyncedPrefix.value) {
    return null;
  }
  return allUnsyncedByPrefix.value.get(activeUnsyncedPrefix.value.toLowerCase()) ?? null;
});

const hasActiveLibrary = computed(
  () => Boolean(activeSource.value || activeUnsyncedLibrary.value),
);

const activeLibraryName = computed(
  () => activeSource.value?.name ?? activeUnsyncedLibrary.value?.name ?? '',
);

const activeSourceOfficialUrl = computed<string | null>(() => {
  if (activeSource.value) {
    return resolveReliableLibraryOfficialUrl(activeSource.value, catalogByPrefix.value);
  }
  if (activeUnsyncedLibrary.value) {
    return resolveReliableUnsyncedOfficialUrl(activeUnsyncedLibrary.value);
  }
  return null;
});

const activeLibrarySubtitle = computed(() => {
  if (activeSource.value) {
    return `${displayCount(activeSource.value)} · ${activeSource.value.license || '开源许可'} · ${formatSourceReplicaStatus(
      activeSource.value,
      isSourceSyncing(activeSource.value),
      offlineMode.value,
    )}`;
  }
  if (activeUnsyncedLibrary.value) {
    const countText =
      activeUnsyncedLibrary.value.total != null
        ? `${activeUnsyncedLibrary.value.total.toLocaleString()} 枚 · `
        : '';
    return `${countText}${activeUnsyncedLibrary.value.license} · 未同步 · 按需预览`;
  }
  return '';
});

const hasMoreIcons = computed(() => {
  if (activeSource.value) {
    return cursors.value.length > 0;
  }
  if (activeUnsyncedLibrary.value) {
    return previewPage.value * ICONIFY_PREVIEW_PAGE_SIZE < previewTotal.value;
  }
  return false;
});

const groupOptions = computed<SelectOption[]>(() => [
  { value: '', label: '未分组' },
  ...props.groups.map((g) => ({ value: g.id, label: g.name })),
]);

const existingOriginSet = computed(
  () =>
    new Set(
      props.existingIcons.map(({ sourceMeta }) =>
        origin(sourceMeta.kind, sourceMeta.sourceName, sourceMeta.originalId ?? ''),
      ),
    ),
);

function isJoined(item: SourceIconItem): boolean {
  const key = selectionKeyForIcon(item);
  if (savedKeys.value.has(key)) {
    return true;
  }
  return existingOriginSet.value.has(
    origin(item.sourceKind, item.sourceName, item.originalId || item.iconKey),
  );
}

const selectableIcons = computed(() => icons.value.filter((item) => !isJoined(item)));
const allVisibleSelected = computed(
  () =>
    selectableIcons.value.length > 0 &&
    selectableIcons.value.every((item) =>
      pickedKeys.value.includes(selectionKeyForIcon(item)),
    ),
);

function clearPollTimers(): void {
  for (const timer of pollTimers.values()) {
    clearTimeout(timer);
  }
  pollTimers.clear();
}

onBeforeUnmount(() => {
  if (queryTimer) {
    clearTimeout(queryTimer);
  }
  clearPollTimers();
});

function clearSelection(): void {
  pickedKeys.value = [];
  pickedByKey.value = new Map();
}

function resetModalState(): void {
  searchToken += 1;
  catalogToken += 1;
  if (queryTimer) {
    clearTimeout(queryTimer);
    queryTimer = undefined;
  }
  activeSourceId.value = '';
  activeUnsyncedPrefix.value = '';
  libraryFilter.value = '';
  mobileRailExpanded.value = false;
  catalogItems.value = [];
  catalogError.value = '';
  catalogLoading.value = false;
  syncingPrefixes.value = new Set();
  iconQuery.value = '';
  icons.value = [];
  cursors.value = [];
  previewPage.value = 0;
  previewTotal.value = 0;
  previewQueryTerm.value = '';
  seenKeys.clear();
  searchError.value = '';
  multiSelect.value = false;
  clearSelection();
  savedKeys.value = new Set();
  targetGroupId.value =
    props.defaultGroupId && props.groups.some((g) => g.id === props.defaultGroupId)
      ? props.defaultGroupId
      : '';
  creatingGroup.value = false;
  newGroupName.value = '';
  newGroupError.value = '';
  commitError.value = '';
}

async function loadUnsyncedCatalog(): Promise<void> {
  if (offlineMode.value) {
    catalogItems.value = [];
    catalogError.value = '';
    catalogLoading.value = false;
    return;
  }
  const token = ++catalogToken;
  catalogLoading.value = true;
  catalogError.value = '';
  try {
    const { items } = await sourcesApi.listCatalog('');
    if (token !== catalogToken) {
      return;
    }
    catalogItems.value = items;
    catalogTotals.value = new Map(
      items.flatMap((item) =>
        item.sourceId && item.total > 0 ? [[item.sourceId, item.total] as const] : [],
      ),
    );
  } catch (error) {
    if (token !== catalogToken) {
      return;
    }
    catalogError.value = formatErrorMessage(error, '加载未同步在线图库失败');
  } finally {
    if (token === catalogToken) {
      catalogLoading.value = false;
    }
  }
}

async function loadSourcesAndOpenFirst(): Promise<void> {
  sourcesLoading.value = true;
  sourcesError.value = '';
  try {
    const res = await sourcesApi.listMine();
    offlineMode.value = res.offlineMode;
    const enabled = res.sources.filter((s) => s.enabled);
    sources.value = enabled;

    const syncedEnabled = enabled.filter(isSyncedLibrarySource);
    const preferred =
      (props.initialSourceId && syncedEnabled.find((s) => s.id === props.initialSourceId)?.id) ||
      (activeSourceId.value && syncedEnabled.find((s) => s.id === activeSourceId.value)?.id) ||
      syncedEnabled[0]?.id ||
      '';
    activeSourceId.value = preferred;
    if (preferred) {
      activeUnsyncedPrefix.value = '';
      startIconSearch(true);
    }

    if (!res.offlineMode) {
      void loadUnsyncedCatalog();
    } else {
      catalogItems.value = [];
      catalogError.value = '';
    }
  } catch (error) {
    sourcesError.value = formatErrorMessage(error, '加载已同步图库失败');
  } finally {
    sourcesLoading.value = false;
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      resetModalState();
      void loadSourcesAndOpenFirst();
    } else {
      searchToken += 1;
      catalogToken += 1;
      clearPollTimers();
    }
  },
);

watch(
  () => props.initialSourceId,
  (nextId) => {
    if (
      props.open &&
      nextId &&
      sources.value.some((s) => s.id === nextId && isSyncedLibrarySource(s))
    ) {
      selectSource(nextId);
    }
  },
);

// 切库时保留跨图库选择与多选态，不清空已选图标
function selectSource(sourceId: string): void {
  if (sourceId === activeSourceId.value && !activeUnsyncedPrefix.value) {
    mobileRailExpanded.value = false;
    return;
  }
  mobileRailExpanded.value = false;
  activeSourceId.value = sourceId;
  activeUnsyncedPrefix.value = '';
  iconQuery.value = '';
  commitError.value = '';
  startIconSearch(true);
}

// 主动点击未同步图库名称仅按需预览，不触发添加或同步，且保留跨图库选择
function selectUnsyncedLibrary(entry: UnsyncedLibraryEntry): void {
  if (offlineMode.value) {
    return;
  }
  if (activeUnsyncedPrefix.value === entry.prefix && !activeSourceId.value) {
    mobileRailExpanded.value = false;
    return;
  }
  mobileRailExpanded.value = false;
  activeSourceId.value = '';
  activeUnsyncedPrefix.value = entry.prefix;
  iconQuery.value = '';
  commitError.value = '';
  startIconSearch(true);
}

function onQueryInput(): void {
  if (queryTimer) {
    clearTimeout(queryTimer);
  }
  queryTimer = setTimeout(() => {
    queryTimer = undefined;
    startIconSearch(false);
  }, iconQuery.value.trim() ? 220 : 0);
}

function startIconSearch(immediate: boolean): void {
  if (queryTimer && immediate) {
    clearTimeout(queryTimer);
    queryTimer = undefined;
  }
  const token = ++searchToken;
  icons.value = [];
  seenKeys.clear();
  searchError.value = '';
  previewPage.value = 0;
  previewTotal.value = 0;

  const src = activeSource.value;
  if (src) {
    const terms = searchTerms(
      iconQuery.value,
      src.kind !== 'iconify' || src.localSynced,
    );
    cursors.value = terms.map((term) => ({ term, start: 0 }));
    void loadMoreIcons(token);
    return;
  }

  const unsynced = activeUnsyncedLibrary.value;
  if (unsynced) {
    cursors.value = [];
    previewQueryTerm.value = searchTerms(iconQuery.value)[0] ?? '';
    void loadMorePreviewIcons(token, 1);
    return;
  }

  cursors.value = [];
  searching.value = false;
}

async function loadMorePreviewIcons(token = searchToken, targetPage?: number): Promise<void> {
  const unsynced = activeUnsyncedLibrary.value;
  if (token !== searchToken || !unsynced) {
    return;
  }
  const pageToLoad = targetPage ?? previewPage.value + 1;
  if (pageToLoad > 1 && !hasMoreIcons.value) {
    return;
  }
  searching.value = true;
  searchError.value = '';
  try {
    const res = await sourcesApi.previewIconify({
      mode: 'browse',
      prefix: unsynced.prefix,
      query: previewQueryTerm.value,
      page: pageToLoad,
    });
    if (token !== searchToken) {
      return;
    }
    previewPage.value = pageToLoad;
    previewTotal.value = res.total;
    const fresh: SourceIconItem[] = [];
    for (const icon of res.icons) {
      if (!icon.svg) {
        continue;
      }
      const mapped = buildPreviewSourceIcon(unsynced, { name: icon.name, svg: icon.svg });
      const key = selectionKeyForIcon(mapped);
      if (seenKeys.has(key)) {
        continue;
      }
      seenKeys.add(key);
      fresh.push(mapped);
    }
    icons.value.push(...fresh);
  } catch (error) {
    if (token !== searchToken) {
      return;
    }
    searchError.value = formatErrorMessage(error, '加载在线图库预览失败，请稍后重试');
  } finally {
    if (token === searchToken) {
      searching.value = false;
    }
  }
}

async function loadMoreIcons(token = searchToken): Promise<void> {
  if (activeUnsyncedLibrary.value && !activeSource.value) {
    await loadMorePreviewIcons(token);
    return;
  }
  const src = activeSource.value;
  if (token !== searchToken || !src || cursors.value.length === 0) {
    return;
  }
  searching.value = true;
  const cursor = cursors.value.shift()!;
  try {
    const res = await sourcesApi.search({
      query: cursor.term,
      sourceIds: [src.id],
      start: cursor.start,
      limit: 60,
    });
    if (token !== searchToken) {
      return;
    }
    if (res.sourceErrors.length > 0) {
      throw new Error(res.sourceErrors[0]!.message);
    }
    const fresh = res.results.filter((item) => {
      const key = selectionKeyForIcon(item);
      if (seenKeys.has(key)) {
        return false;
      }
      seenKeys.add(key);
      return true;
    });
    icons.value.push(...fresh);
    searchError.value = '';
    const nextStart = res.sourceStatuses[0]?.nextStart;
    const batchSig = res.results.map(selectionKeyForIcon).join(',');
    if (nextStart != null && nextStart > cursor.start && batchSig !== cursor.previous) {
      cursors.value.push({
        term: cursor.term,
        start: nextStart,
        previous: batchSig,
      });
    }
  } catch (error) {
    if (token !== searchToken) {
      return;
    }
    cursors.value.unshift(cursor);
    searchError.value = formatErrorMessage(error, '加载图库图标失败，请稍后重试');
    if (error instanceof ApiError && error.code === 'ALL_SELECTED_SOURCES_DISABLED') {
      void loadSourcesAndOpenFirst();
    }
  } finally {
    if (token === searchToken) {
      searching.value = false;
    }
  }
}

function toggleMultiMode(): void {
  if (!multiSelect.value) {
    multiSelect.value = true;
    return;
  }
  multiSelect.value = false;
  clearSelection();
}

function handlePickIcon(item: SourceIconItem): void {
  if (isJoined(item) || committing.value) {
    return;
  }
  commitError.value = '';
  const key = selectionKeyForIcon(item);
  const { next, limitReached } = pickSingleOrMulti(
    pickedKeys.value,
    key,
    multiSelect.value,
    200,
  );
  if (limitReached) {
    commitError.value = '单次最多选择 200 枚图标';
    return;
  }
  pickedKeys.value = next;
  const nextMap = new Map<string, SourceIconItem>();
  for (const k of next) {
    const found = k === key ? item : pickedByKey.value.get(k);
    if (found) {
      nextMap.set(k, found);
    }
  }
  pickedByKey.value = nextMap;
}

function toggleSelectAllVisible(): void {
  if (!multiSelect.value) {
    return;
  }
  commitError.value = '';
  const available = selectableIcons.value;
  if (available.length === 0) {
    return;
  }
  const clear = available.every((item) =>
    pickedKeys.value.includes(selectionKeyForIcon(item)),
  );
  if (clear) {
    const removeSet = new Set(available.map(selectionKeyForIcon));
    pickedKeys.value = pickedKeys.value.filter((k) => !removeSet.has(k));
    for (const k of removeSet) {
      pickedByKey.value.delete(k);
    }
    return;
  }
  const nextKeys = [...pickedKeys.value];
  const nextMap = new Map(pickedByKey.value);
  for (const item of available) {
    if (nextKeys.length >= 200) {
      commitError.value = '已达到单次 200 枚上限';
      break;
    }
    const key = selectionKeyForIcon(item);
    if (!nextMap.has(key)) {
      nextKeys.push(key);
      nextMap.set(key, item);
    }
  }
  pickedKeys.value = nextKeys;
  pickedByKey.value = nextMap;
}

async function handleSyncLibraryToLocal(entry: UnsyncedLibraryEntry): Promise<void> {
  if (syncingPrefixes.value.has(entry.prefix) || offlineMode.value || !entry.canEnable) {
    return;
  }
  const nextBusy = new Set(syncingPrefixes.value);
  nextBusy.add(entry.prefix);
  syncingPrefixes.value = nextBusy;
  catalogError.value = '';
  try {
    const result = await sourcesApi.syncIconify(entry.prefix);
    if (!result.success) {
      catalogError.value = result.error || `同步「${entry.name}」至本地失败，请稍后重试`;
      return;
    }
    const syncedSource = result.source;
    if (syncedSource.iconCount > 0) {
      const nextTotals = new Map(catalogTotals.value);
      nextTotals.set(syncedSource.id, syncedSource.iconCount);
      catalogTotals.value = nextTotals;
    }
    catalogItems.value = catalogItems.value.map((item) =>
      item.prefix.toLowerCase() === entry.prefix.toLowerCase()
        ? {
            ...item,
            sourceId: syncedSource.id,
            enabled: true,
            localSynced: true,
            activeSnapshotVer: syncedSource.activeSnapshotVer,
          }
        : item,
    );
    try {
      const res = await sourcesApi.listMine();
      sources.value = res.sources.filter((s) => s.enabled);
    } catch {
      const exists = sources.value.some((s) => s.id === syncedSource.id);
      sources.value = exists
        ? sources.value.map((s) => (s.id === syncedSource.id ? syncedSource : s))
        : [...sources.value, syncedSource];
    }
    toast.show(`已将「${syncedSource.name}」同步至本地`, 'ok');

    // 若当前正在预览该图库或尚未选中任何图库，平滑切至已同步视图且保留跨图库选择
    const wasPreviewingSelf =
      activeUnsyncedPrefix.value.toLowerCase() === entry.prefix.toLowerCase();
    const hadNoActive = !activeSource.value && !activeUnsyncedLibrary.value;
    if (wasPreviewingSelf || hadNoActive) {
      activeUnsyncedPrefix.value = '';
      activeSourceId.value = syncedSource.id;
      mobileRailExpanded.value = false;
      startIconSearch(true);
    }
  } catch (error) {
    catalogError.value = formatErrorMessage(error, `同步「${entry.name}」至本地失败`);
  } finally {
    const done = new Set(syncingPrefixes.value);
    done.delete(entry.prefix);
    syncingPrefixes.value = done;
  }
}

function isSourceSyncing(source: IconSourceItem): boolean {
  const prefix = extractSourcePrefix(source);
  return (
    syncingSourceIds.value.has(source.id) ||
    source.lastSyncStatus === 'syncing' ||
    Boolean(prefix && syncingPrefixes.value.has(prefix))
  );
}

function displayCount(source: IconSourceItem): string {
  const total = sourceCount(source, catalogTotals.value);
  return total != null ? `${total.toLocaleString()} 枚` : '本地图库';
}

async function triggerAdminSync(source: IconSourceItem): Promise<void> {
  if (!auth.isAdmin || source.kind !== 'iconify' || isSourceSyncing(source)) {
    return;
  }
  syncingSourceIds.value = new Set([...syncingSourceIds.value, source.id]);
  try {
    await sourcesApi.adminSyncSource(source.id);
    pollSyncStatus(source.id);
  } catch (error) {
    const next = new Set(syncingSourceIds.value);
    next.delete(source.id);
    syncingSourceIds.value = next;
    toast.show(formatErrorMessage(error, '发起同步失败，请稍后重试'), 'danger');
  }
}

function pollSyncStatus(sourceId: string): void {
  const existing = pollTimers.get(sourceId);
  if (existing) {
    clearTimeout(existing);
  }
  const timer = setTimeout(async () => {
    pollTimers.delete(sourceId);
    try {
      const status = await sourcesApi.adminGetSyncStatus(sourceId);
      sources.value = sources.value.map((s) =>
        s.id === sourceId
          ? {
              ...s,
              localSynced: status.localSynced,
              activeSnapshotVer: status.activeSnapshotVer,
              iconCount: status.iconCount,
              lastSyncStatus: status.lastSyncStatus,
              lastSyncAt: status.lastSyncAt,
              lastSyncError: status.lastSyncError,
            }
          : s,
      );
      if (status.lastSyncStatus === 'syncing') {
        pollSyncStatus(sourceId);
        return;
      }
      const next = new Set(syncingSourceIds.value);
      next.delete(sourceId);
      syncingSourceIds.value = next;
      if (status.lastSyncStatus === 'success') {
        toast.show(`图库服务器副本已更新至第 ${status.activeSnapshotVer} 版`);
        if (activeSourceId.value === sourceId) {
          startIconSearch(true);
        }
      } else if (status.lastSyncStatus === 'failed') {
        toast.show(
          status.localSynced && status.activeSnapshotVer > 0
            ? `更新失败，已保留第 ${status.activeSnapshotVer} 版服务器副本`
            : status.lastSyncError || '同步失败，请稍后重试',
          'warn',
        );
      }
    } catch {
      const next = new Set(syncingSourceIds.value);
      next.delete(sourceId);
      syncingSourceIds.value = next;
    }
  }, 1200);
  pollTimers.set(sourceId, timer);
}

async function createInlineGroup(): Promise<void> {
  const name = newGroupName.value.trim();
  if (!name || name === '未分组') {
    newGroupError.value = '请输入有效的新分组名称';
    return;
  }
  if (props.groups.some((g) => g.name === name)) {
    newGroupError.value = '分组名称已存在，已保留当前选图，请更换名称';
    return;
  }
  newGroupBusy.value = true;
  newGroupError.value = '';
  try {
    const res = await projectsApi.createGroup(props.project.id, { name });
    emit('groupsChanged');
    targetGroupId.value = res.group.id;
    creatingGroup.value = false;
    newGroupName.value = '';
    toast.show(`已创建并选中分组「${res.group.name}」`);
  } catch (error) {
    newGroupError.value = formatErrorMessage(error, '创建分组失败，已保留当前选图');
  } finally {
    newGroupBusy.value = false;
  }
}

async function openNewGroupInput(): Promise<void> {
  creatingGroup.value = true;
  newGroupError.value = '';
  await nextTick();
  document.querySelector<HTMLInputElement>('[data-testid="ext-new-group-input"]')?.focus();
}

async function commitSelected(): Promise<void> {
  if (committing.value || pickedKeys.value.length === 0) {
    return;
  }
  if (props.project.status !== 'active') {
    commitError.value = '目标项目已归档，无法写入图标';
    return;
  }
  const selectedItems = pickedKeys.value
    .map((key) => pickedByKey.value.get(key))
    .filter((item): item is SourceIconItem => item !== undefined && !isJoined(item));
  if (selectedItems.length === 0) {
    commitError.value = '所选图标均已在当前项目中';
    return;
  }

  committing.value = true;
  commitError.value = '';
  let createdTotal = 0;
  let skippedTotal = 0;
  let firstSkipReason = '';

  try {
    const taken = new Set(props.existingIcons.map((icon) => icon.slug));
    const groupId = targetGroupId.value || undefined;

    for (let offset = 0; offset < selectedItems.length; offset += 50) {
      const slice = selectedItems.slice(offset, offset + 50);
      const batchPayload = prepareExternal(slice, taken, groupId);
      const res = await projectsApi.commitImportBatch(props.project.id, batchPayload);
      for (const row of res.results) {
        const srcItem = slice[row.index];
        if (!srcItem) {
          continue;
        }
        const key = selectionKeyForIcon(srcItem);
        if (row.status === 'created' || row.status === 'replaced') {
          createdTotal += 1;
          savedKeys.value.add(key);
          pickedByKey.value.delete(key);
        } else {
          skippedTotal += 1;
          firstSkipReason ||= row.message || '图形或标识重复';
        }
      }
    }

    pickedKeys.value = pickedKeys.value.filter((k) => !savedKeys.value.has(k));

    if (createdTotal > 0) {
      const groupName =
        props.groups.find((g) => g.id === targetGroupId.value)?.name ?? '未分组';
      emit('imported', createdTotal);
      if (skippedTotal === 0) {
        toast.show(
          `已将 ${createdTotal} 枚图标加入「${props.project.name} · ${groupName}」`,
          'ok',
        );
        emit('close');
        return;
      }
      toast.show(`已加入 ${createdTotal} 枚，跳过 ${skippedTotal} 枚`, 'warn');
      commitError.value = `其余 ${skippedTotal} 枚未加入：${firstSkipReason}`;
      return;
    }

    commitError.value = `未能加入所选图标：${firstSkipReason || '请检查图形是否重复'}`;
  } catch (error) {
    commitError.value = formatErrorMessage(error, '加入当前项目失败，请稍后重试');
  } finally {
    committing.value = false;
  }
}
</script>

<template>
  <RModal
    :open="open"
    title="外部图库"
    size="xl"
    body-scroll="none"
    @close="!committing && emit('close')"
  >
    <div class="ext-shell" :inert="committing">
      <!-- Left Rail: Shared library-name search + Synced group above Unsynced online group -->
      <aside class="source-rail" :class="{ expanded: mobileRailExpanded }">
        <button
          type="button"
          class="btn mobile-rail-toggle"
          @click="mobileRailExpanded = !mobileRailExpanded"
        >
          <AppIcon name="layers" :size="15" />
          <span>
            {{
              mobileRailExpanded
                ? '收起图库列表'
                : `切换图库 · ${activeLibraryName || '选择图库'}`
            }}
          </span>
        </button>

        <div class="source-rail-body">
          <div class="search-box source-rail-search">
            <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
            <input
              v-model="libraryFilter"
              type="search"
              class="input"
              aria-label="按图库名称搜索"
              placeholder="搜索图库名称"
              data-testid="ext-library-search"
            />
            <button
              v-if="libraryFilter"
              type="button"
              class="search-box-clear"
              aria-label="清空图库搜索"
              @click="libraryFilter = ''"
            >
              <AppIcon name="close" :size="12" />
            </button>
          </div>

          <div class="source-rail-scroll" data-testid="ext-library-rail-scroll">
            <!-- Group 1: Synced / Local Libraries -->
            <section class="rail-group" data-testid="ext-synced-group" aria-label="已同步图库">
              <div class="rail-group-head">
                <span>已同步图库</span>
                <small class="mono">{{ filteredSyncedSources.length }}</small>
              </div>

              <div v-if="sourcesLoading && sources.length === 0" class="rail-note">
                正在读取已同步图库…
              </div>
              <div v-else-if="sourcesError" class="form-error rail-inline-error" role="alert">
                <span>{{ sourcesError }}</span>
                <button type="button" class="btn btn-xs" @click="loadSourcesAndOpenFirst">
                  重试
                </button>
              </div>
              <div v-else-if="filteredSyncedSources.length === 0" class="rail-note">
                {{
                  allPartitionedLibraries.totalSyncedCount === 0
                    ? '暂无已同步图库'
                    : '无匹配的已同步图库'
                }}
              </div>
              <div v-else class="source-list">
                <div
                  v-for="src in filteredSyncedSources"
                  :key="src.id"
                  class="source-row"
                  :class="{ active: src.id === activeSourceId && !activeUnsyncedPrefix }"
                  :data-source-id="src.id"
                >
                  <button
                    type="button"
                    class="source-pick"
                    :aria-pressed="src.id === activeSourceId && !activeUnsyncedPrefix"
                    @click="selectSource(src.id)"
                  >
                    <strong>{{ src.name }}</strong>
                    <small>
                      {{ displayCount(src) }} ·
                      {{ formatSourceReplicaStatus(src, isSourceSyncing(src), offlineMode) }}
                    </small>
                  </button>

                  <button
                    v-if="auth.isAdmin && src.kind === 'iconify'"
                    type="button"
                    class="btn btn-xs source-sync-btn"
                    :disabled="offlineMode || isSourceSyncing(src)"
                    :title="offlineMode ? '离线模式下无法联网同步' : '更新本地同步副本'"
                    @click="triggerAdminSync(src)"
                  >
                    {{ isSourceSyncing(src) ? '同步中' : '更新' }}
                  </button>
                </div>
              </div>
            </section>

            <!-- Group 2: Unsynced Online Libraries (name click previews on demand; button syncs directly to local) -->
            <section
              class="rail-group"
              data-testid="ext-unsynced-group"
              aria-label="未同步在线图库"
            >
              <div class="rail-group-head">
                <span>未同步在线图库</span>
                <small v-if="!offlineMode" class="mono">{{ filteredUnsyncedLibraries.length }}</small>
              </div>

              <div v-if="offlineMode" class="rail-note">
                离线模式下不可浏览或同步在线图库
              </div>
              <div v-else-if="catalogLoading && catalogItems.length === 0 && filteredUnsyncedLibraries.length === 0" class="rail-note">
                正在读取在线图库目录…
              </div>
              <div v-else-if="catalogError" class="form-error rail-inline-error" role="alert">
                <span>{{ catalogError }}</span>
                <button type="button" class="btn btn-xs" @click="loadUnsyncedCatalog">
                  重试
                </button>
              </div>
              <div v-else-if="filteredUnsyncedLibraries.length === 0" class="rail-note">
                {{
                  libraryFilter.trim()
                    ? '无匹配的未同步在线图库'
                    : '所有在线目录图库均已同步'
                }}
              </div>
              <div v-else class="source-list">
                <div
                  v-for="item in filteredUnsyncedLibraries"
                  :key="item.prefix"
                  class="unsynced-row"
                  :class="{ active: activeUnsyncedPrefix === item.prefix && !activeSourceId }"
                  :data-catalog-prefix="item.prefix"
                >
                  <button
                    type="button"
                    class="unsynced-pick"
                    :aria-pressed="activeUnsyncedPrefix === item.prefix && !activeSourceId"
                    :title="`预览 ${item.name}`"
                    data-testid="ext-unsynced-preview-btn"
                    @click="selectUnsyncedLibrary(item)"
                  >
                    <span class="unsynced-name">{{ item.name }}</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs unsynced-sync-btn"
                    :disabled="syncingPrefixes.has(item.prefix) || !item.canEnable"
                    :title="item.canEnable ? `将 ${item.name} 同步至本地` : '元信息不完整，暂不可同步'"
                    :aria-label="`同步至本地 ${item.name}`"
                    data-testid="ext-sync-library-btn"
                    @click.stop="handleSyncLibraryToLocal(item)"
                  >
                    {{ syncingPrefixes.has(item.prefix) ? '同步中…' : '同步至本地' }}
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>
      </aside>

      <!-- Right Pane: Active Library Header (with official link) + Fixed Search Toolbar + Scrollable Icon Grid -->
      <section class="source-main" data-testid="ext-source-main">
        <template v-if="!hasActiveLibrary">
          <div class="ext-empty">
            <strong>请选择左侧图标库</strong>
            <p class="field-hint">
              {{
                offlineMode
                  ? '当前处于离线模式，暂无可用的已同步图标库。'
                  : '可点击左侧已同步图库直接选图，或点击未同步在线图库名称按需预览，点击「同步至本地」直接同步。'
              }}
            </p>
          </div>
        </template>

        <template v-else>
          <div class="source-head">
            <div class="source-title">
              <div class="source-title-row">
                <strong data-testid="ext-source-title">{{ activeLibraryName }}</strong>
                <a
                  v-if="activeSourceOfficialUrl"
                  :href="activeSourceOfficialUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="source-official-link"
                  :aria-label="`访问 ${activeLibraryName} 官方页面`"
                  :title="activeSourceOfficialUrl"
                  data-testid="ext-source-official-link"
                >
                  <span>官方页面</span>
                  <AppIcon name="external" :size="12" />
                </a>
              </div>
              <small class="mono">{{ activeLibrarySubtitle }}</small>
            </div>
          </div>

          <div
            v-if="activeSource && activeSource.lastSyncStatus === 'failed' && activeSource.lastSyncError"
            class="ext-warn"
            role="status"
          >
            <span>
              {{ activeSource.lastSyncError }} ·
              {{
                activeSource.localSynced && activeSource.activeSnapshotVer > 0
                  ? `当前继续使用第 ${activeSource.activeSnapshotVer} 版有效服务器副本`
                  : '可稍后重新同步至本地'
              }}
            </span>
          </div>

          <div class="source-tools" data-testid="ext-source-tools">
            <div class="search-box source-search">
              <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
              <input
                v-model="iconQuery"
                type="search"
                class="input"
                maxlength="100"
                aria-label="搜索图标"
                placeholder="找图标（支持中英文）"
                data-testid="ext-icon-search"
                @input="onQueryInput"
              />
              <button
                v-if="iconQuery"
                type="button"
                class="search-box-clear"
                aria-label="清空搜索"
                @click="iconQuery = ''; startIconSearch(true)"
              >
                <AppIcon name="close" :size="12" />
              </button>
            </div>

            <button
              type="button"
              class="btn"
              :class="{ 'btn-selected': multiSelect }"
              :aria-pressed="multiSelect"
              data-testid="ext-multiselect-btn"
              @click="toggleMultiMode"
            >
              <AppIcon name="layers" :size="14" />
              <span>{{ multiSelect ? '退出多选' : '多选' }}</span>
            </button>

            <button
              v-if="multiSelect"
              type="button"
              class="btn"
              :disabled="selectableIcons.length === 0"
              @click="toggleSelectAllVisible"
            >
              {{ allVisibleSelected ? '取消全选' : '全选' }}
            </button>
          </div>

          <div v-if="searchError" class="form-error source-search-error" role="alert">
            <span>{{ searchError }}</span>
            <button
              type="button"
              class="btn btn-xs"
              :disabled="searching"
              @click="loadMoreIcons(searchToken)"
            >
              重试
            </button>
          </div>

          <div class="source-grid-scroll" data-testid="ext-icon-scroll">
            <div v-if="icons.length > 0" class="ext-icon-grid" data-testid="ext-icon-grid">
              <button
                v-for="item in icons"
                :key="selectionKeyForIcon(item)"
                type="button"
                class="ext-tile"
                :class="{
                  picked: pickedKeys.includes(selectionKeyForIcon(item)),
                  joined: isJoined(item),
                }"
                :disabled="isJoined(item)"
                :aria-pressed="pickedKeys.includes(selectionKeyForIcon(item))"
                :data-icon-key="selectionKeyForIcon(item)"
                :title="`${item.iconName} · ${item.sourceName}`"
                @click="handlePickIcon(item)"
              >
                <span
                  v-if="multiSelect && !isJoined(item)"
                  class="ext-check"
                  aria-hidden="true"
                >
                  <AppIcon
                    v-if="pickedKeys.includes(selectionKeyForIcon(item))"
                    name="check"
                    :size="11"
                  />
                </span>
                <small v-if="isJoined(item)" class="ext-badge">已加入</small>
                <SvgGlyph :svg="item.svg" :size="28" preserve-color />
                <span class="ext-tile-name">{{ item.iconName }}</span>
              </button>
            </div>

            <div v-if="searching" class="ext-status" role="status">
              正在加载图标…
            </div>
            <StreamEnd
              v-else-if="hasMoreIcons && !searchError"
              @reach="loadMoreIcons(searchToken)"
            />
            <div
              v-else-if="icons.length === 0 && !searchError"
              class="ext-empty"
            >
              <span>{{ iconQuery ? '没有匹配的图标' : '当前图库暂无可展示图标' }}</span>
              <button
                v-if="iconQuery"
                type="button"
                class="btn btn-sm"
                @click="iconQuery = ''; startIconSearch(true)"
              >
                清空搜索
              </button>
            </div>
          </div>
        </template>
      </section>
    </div>

    <div v-if="newGroupError || commitError" class="form-error ext-bottom-error" role="alert">
      {{ newGroupError || commitError }}
    </div>

    <template #footer>
      <div class="ext-footer" data-testid="ext-footer">
        <span class="ext-foot-meta" data-testid="ext-picked-summary">
          目标：<strong>{{ project.name }}</strong> · 已选
          <strong class="mono">{{ pickedKeys.length }}</strong> 枚
        </span>

        <div class="ext-foot-actions">
          <template v-if="creatingGroup">
            <div class="ext-group-controls is-creating">
              <input
                v-model="newGroupName"
                type="text"
                class="input ext-group-input"
                maxlength="32"
                placeholder="新分组名称"
                aria-label="新分组名称"
                data-testid="ext-new-group-input"
                @keydown.enter.prevent="createInlineGroup"
              />
              <RButton
                size="sm"
                :disabled="newGroupBusy"
                @click="creatingGroup = false; newGroupError = ''"
              >
                取消
              </RButton>
              <RButton
                size="sm"
                variant="primary"
                :disabled="newGroupBusy"
                @click="createInlineGroup"
              >
                {{ newGroupBusy ? '创建中…' : '创建并选中' }}
              </RButton>
            </div>
          </template>

          <template v-else>
            <div class="ext-group-controls" data-testid="ext-group-controls">
              <RSelect
                v-model="targetGroupId"
                :options="groupOptions"
                aria-label="目标分组"
                class="ext-group-select"
                :disabled="committing || project.status !== 'active'"
              />
              <button
                type="button"
                class="btn ext-new-group-btn"
                title="新建分组"
                data-testid="ext-new-group-btn"
                :disabled="committing || project.status !== 'active'"
                @click="openNewGroupInput"
              >
                <AppIcon name="plus" :size="14" />
                <span>新建</span>
              </button>
            </div>

            <div class="ext-submit-controls" data-testid="ext-submit-controls">
              <RButton :disabled="committing" @click="emit('close')">取消</RButton>
              <RButton
                variant="primary"
                :disabled="committing || pickedKeys.length === 0 || project.status !== 'active'"
                data-testid="ext-commit-btn"
                @click="commitSelected"
              >
                {{ committing ? '加入中…' : '加入当前项目' }}
              </RButton>
            </div>
          </template>
        </div>
      </div>
    </template>
  </RModal>
</template>

<style scoped>
.ext-shell {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 296px minmax(0, 1fr);
  border: 1px solid var(--line);
  background: var(--bg);
  overflow: hidden;
}

.source-rail {
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-subtle);
}

.mobile-rail-toggle {
  display: none;
}

.source-rail-body {
  flex: 1;
  min-height: 0;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}

.source-rail-search {
  flex-shrink: 0;
}

.source-rail-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rail-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.rail-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-2);
}

.rail-group-head small {
  font-size: 11px;
  color: var(--ink-3);
}

.source-list {
  border: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
}

.source-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-right: 8px;
  border-bottom: 1px solid var(--line);
}

.source-row:last-child {
  border-bottom: 0;
}

.source-row.active {
  background: var(--soft);
}

.source-pick {
  flex: 1;
  min-width: 0;
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  text-align: left;
  color: var(--ink);
}

.source-row.active .source-pick {
  color: var(--accent);
}

.source-pick strong {
  font-size: 13px;
  font-weight: 600;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.source-pick small {
  font-size: 11px;
  color: var(--ink-2);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.source-sync-btn {
  flex-shrink: 0;
}

.unsynced-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-right: 8px;
  border-bottom: 1px solid var(--line);
}

.unsynced-row:last-child {
  border-bottom: 0;
}

.unsynced-row.active {
  background: var(--soft);
}

.unsynced-pick {
  flex: 1;
  min-width: 0;
  padding: 8px 6px 8px 10px;
  display: flex;
  align-items: center;
  text-align: left;
  color: var(--ink);
}

.unsynced-pick:hover {
  color: var(--accent);
}

.unsynced-row.active .unsynced-pick {
  color: var(--accent);
  font-weight: 600;
}

.unsynced-name {
  font-size: 12.5px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.unsynced-sync-btn {
  flex-shrink: 0;
}

.rail-note {
  padding: 12px 10px;
  border: 1px solid var(--line);
  background: var(--bg);
  text-align: center;
  font-size: 12px;
  color: var(--ink-2);
}

.rail-inline-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.source-main {
  --ext-pane-pad: 16px;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg);
}

.source-head {
  flex-shrink: 0;
  padding: 12px var(--ext-pane-pad);
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.source-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.source-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  min-width: 0;
}

.source-title strong {
  font-size: 14px;
  color: var(--ink);
}

.source-official-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--accent);
  white-space: nowrap;
  padding: 1px 4px;
}

.source-official-link:hover {
  text-decoration: underline;
  background: var(--soft);
}

.source-title small {
  font-size: 11.5px;
  color: var(--ink-2);
}

.ext-warn {
  flex-shrink: 0;
  padding: 8px var(--ext-pane-pad);
  border-bottom: 1px solid var(--line);
  background: var(--amber-soft);
  color: var(--ink);
  font-size: 12px;
}

.source-tools {
  flex-shrink: 0;
  padding: 10px var(--ext-pane-pad);
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.source-search {
  flex: 1;
  min-width: 170px;
}

.source-search-error {
  flex-shrink: 0;
  margin: 10px var(--ext-pane-pad) 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.btn-selected {
  background: var(--soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.source-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px var(--ext-pane-pad) 16px;
}

.ext-icon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.ext-tile {
  position: relative;
  min-height: 94px;
  padding: 14px 8px 10px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--ink);
  background: var(--bg);
}

.ext-tile:hover:enabled {
  background: var(--soft);
  color: var(--accent);
}

.ext-tile.picked {
  background: var(--soft);
  color: var(--accent);
  box-shadow: inset 0 0 0 2px var(--accent);
}

.ext-tile.joined {
  opacity: 0.55;
  cursor: default;
}

.ext-check {
  position: absolute;
  top: 6px;
  left: 6px;
  width: 18px;
  height: 18px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  display: grid;
  place-items: center;
}

.ext-tile.picked .ext-check {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--button);
}

.ext-badge {
  position: absolute;
  top: 4px;
  right: 4px;
  padding: 1px 5px;
  font-size: 10px;
  background: var(--bg-well);
  color: var(--ink-2);
}

.ext-tile-name {
  font-size: 11.5px;
  max-width: 94%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ext-status {
  padding: 18px;
  text-align: center;
  font-size: 12.5px;
  color: var(--ink-2);
}

.ext-empty {
  flex: 1;
  padding: 40px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  color: var(--ink-2);
}

.ext-bottom-error {
  flex-shrink: 0;
}

.ext-footer {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.ext-foot-meta {
  font-size: 12.5px;
  color: var(--ink-2);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ext-foot-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
  margin-left: auto;
  min-width: 0;
}

.ext-group-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  min-width: 0;
}

.ext-submit-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.ext-group-select {
  width: 152px;
  flex-shrink: 0;
}

.ext-new-group-btn {
  flex-shrink: 0;
  padding: 0 11px;
}

.ext-group-input {
  width: 156px;
}

@media (max-width: 900px) {
  .ext-foot-actions {
    flex-wrap: wrap;
  }
}

@media (max-width: 760px) {
  .ext-shell {
    display: flex;
    flex-direction: column;
  }

  .source-rail {
    border-right: 0;
    border-bottom: 1px solid var(--line);
    flex-shrink: 0;
  }

  .mobile-rail-toggle {
    display: inline-flex;
    width: 100%;
    justify-content: flex-start;
    border: 0;
    padding: 0 12px;
  }

  .source-rail:not(.expanded) .source-rail-body {
    display: none;
  }

  .source-rail.expanded .source-rail-body {
    max-height: 248px;
  }

  .source-main {
    --ext-pane-pad: 12px;
    flex: 1;
  }

  .ext-foot-meta {
    width: 100%;
  }

  .ext-foot-actions {
    width: 100%;
    margin-left: 0;
    flex-wrap: wrap;
  }

  .ext-group-controls {
    width: 100%;
  }

  .ext-group-controls.is-creating {
    flex-wrap: wrap;
  }

  .ext-group-select,
  .ext-group-input {
    flex: 1;
    width: auto;
    min-width: 120px;
  }

  .ext-submit-controls {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
