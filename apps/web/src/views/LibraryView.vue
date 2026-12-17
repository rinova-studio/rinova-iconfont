<script setup lang="ts">
import type {
  IconSourceItem,
  ProjectSummary,
  SourceIconItem,
  SourceSearchError,
  SourceSearchStatus,
  UserSearchScopeResponse,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { projectsApi } from '../api/projects';
import { sourcesApi } from '../api/sources';
import RButton from '../components/base/RButton.vue';
import RModal from '../components/base/RModal.vue';
import RTag from '../components/base/RTag.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import SourceCartDrawer from '../components/library/SourceCartDrawer.vue';
import SourceImportModal from '../components/library/SourceImportModal.vue';
import SourcePreviewModal from '../components/library/SourcePreviewModal.vue';
import { useProjectsStore } from '../stores/projects';
import { useRuntimeStore } from '../stores/runtime';
import { useSourceCartStore } from '../stores/source-cart';
import { useToastStore } from '../stores/toast';
import {
  buildScopeUpdateInput,
  buildSourceFilters,
  filterIconsBySource,
  hasDisabledScopedSources,
  iconResultKey,
  isSourceLocal,
  mapSourceError,
  mergeSourceIcons,
  normalizeSelectedSourceIds,
  pendingExternalSources,
  readPrivacyAck,
  recordPrivacyAck,
  replaceSourceIconResults,
  scopeModeLabel,
  sourceKindShortLabel,
  splitSourcesByPrivacy,
  statusesHaveMore,
  toggleSourceSelection,
  type MappedSourceError,
} from '../utils/sources';

const PAGE_SIZE = 24;

const route = useRoute();
const router = useRouter();
const toast = useToastStore();
const cart = useSourceCartStore();
const projectsStore = useProjectsStore();
const runtime = useRuntimeStore();

const sources = ref<IconSourceItem[]>([]);
const scope = ref<UserSearchScopeResponse | null>(null);
const selectedIds = ref<string[]>([]);
const sourcesLoading = ref(true);
const sourcesError = ref<MappedSourceError | null>(null);
const scopeSaving = ref(false);

const privacyAck = ref<string[]>([]);
const privacyModalOpen = ref(false);
const privacyModalMode = ref<'consent' | 'info'>('info');
const pendingConsentSources = ref<IconSourceItem[]>([]);
let pendingSearchAction: (() => void) | null = null;

const projects = ref<ProjectSummary[]>([]);
const projectsLoading = ref(true);
const projectsError = ref('');
const targetProjectId = ref('');

const queryInput = ref('');
const searchInputError = ref('');
const activeQuery = ref('');
const searching = ref(false);
const loadingMore = ref(false);
const hasSearched = ref(false);
const results = ref<SourceIconItem[]>([]);
const statuses = ref<SourceSearchStatus[]>([]);
const sourceErrors = ref<SourceSearchError[]>([]);
const searchError = ref<MappedSourceError | null>(null);
const sourceFilter = ref<string | null>(null);
const nextStart = ref(0);
const hasMore = ref(false);
const retryingSourceId = ref<string | null>(null);
let searchSeq = 0;

const previewOpen = ref(false);
const previewIcon = ref<SourceIconItem | null>(null);
const cartDrawerOpen = ref(false);
const importModalOpen = ref(false);

const selectedSources = computed(() =>
  sources.value.filter((source) => selectedIds.value.includes(source.id)),
);

const privacySplit = computed(() => splitSourcesByPrivacy(sources.value, selectedIds.value));

const noticeRemoteSources = computed(() =>
  privacyModalMode.value === 'consent'
    ? pendingConsentSources.value
    : privacySplit.value.remote,
);

const localSelectedCount = computed(() => privacySplit.value.local.length);

const privacyModalTitle = computed(() =>
  privacyModalMode.value === 'consent' ? '外部图标源查询隐私告知' : '搜索隐私说明',
);

const scopeAllDisabled = computed(
  () => !sourcesLoading.value && !sourcesError.value && sources.value.length > 0 && selectedIds.value.length === 0,
);

const noEnabledSources = computed(
  () => !sourcesLoading.value && !sourcesError.value && sources.value.length === 0,
);

const disabledScoped = computed(() =>
  scope.value ? hasDisabledScopedSources(scope.value, sources.value) : false,
);

const sourceFilters = computed(() => buildSourceFilters(results.value, statuses.value));

const filteredResults = computed(() =>
  filterIconsBySource(results.value, sourceFilter.value),
);

const targetProject = computed(
  () => projects.value.find((project) => project.id === targetProjectId.value) ?? null,
);

const targetProjectIdModel = computed({
  get: () => targetProjectId.value,
  set: (value: string) => setTargetProject(value),
});

const previewInCart = computed(() =>
  previewIcon.value ? cart.isInCart(previewIcon.value) : false,
);

const allSourcesFailed = computed(
  () => statuses.value.length > 0 && statuses.value.every((status) => status.status === 'error'),
);

function setTargetProject(id: string): void {
  targetProjectId.value = id;
  void router.replace({ path: '/library', query: id ? { projectId: id } : {} });
}

async function loadSources(): Promise<void> {
  sourcesLoading.value = true;
  sourcesError.value = null;
  try {
    const response = await sourcesApi.listMine();
    sources.value = response.sources;
    scope.value = response.scope;
    runtime.setOffline(response.offlineMode === true);
    selectedIds.value = normalizeSelectedSourceIds(
      response.scope.effectiveSourceIds,
      response.sources,
    );
  } catch (error) {
    sourcesError.value = mapSourceError(error, '加载图标源失败，请稍后重试');
  } finally {
    sourcesLoading.value = false;
  }
}

async function loadProjects(): Promise<void> {
  projectsLoading.value = true;
  projectsError.value = '';
  try {
    const response = await projectsApi.list('');
    projects.value = response.projects.filter((project) => project.status === 'active');
    const queryId = typeof route.query.projectId === 'string' ? route.query.projectId : '';
    const has = (id: string): boolean => projects.value.some((project) => project.id === id);
    if (queryId && has(queryId)) {
      targetProjectId.value = queryId;
    } else if (targetProjectId.value && has(targetProjectId.value)) {
      void 0;
    } else if (
      projectsStore.currentProject &&
      projectsStore.currentProject.status === 'active' &&
      has(projectsStore.currentProject.id)
    ) {
      targetProjectId.value = projectsStore.currentProject.id;
    } else if (projects.value.length === 1) {
      targetProjectId.value = projects.value[0]!.id;
    } else {
      targetProjectId.value = '';
    }
    const currentQuery =
      typeof route.query.projectId === 'string' ? route.query.projectId : '';
    if (targetProjectId.value && targetProjectId.value !== currentQuery) {
      void router.replace({ path: '/library', query: { projectId: targetProjectId.value } });
    }
  } catch (error) {
    projectsError.value = mapSourceError(error, '加载项目列表失败，请稍后重试').message;
  } finally {
    projectsLoading.value = false;
  }
}

async function saveScope(useTeamDefault: boolean, nextIds: string[]): Promise<boolean> {
  if (scopeSaving.value) {
    return false;
  }
  scopeSaving.value = true;
  try {
    const response = await sourcesApi.updateMyScope(
      buildScopeUpdateInput(useTeamDefault, nextIds),
    );
    scope.value = response;
    selectedIds.value = normalizeSelectedSourceIds(
      response.effectiveSourceIds,
      sources.value,
    );
    toast.show(useTeamDefault ? '已恢复团队默认搜索范围' : '个人搜索范围已更新');
    return true;
  } catch (error) {
    toast.show(mapSourceError(error, '保存搜索范围失败，请稍后重试').message, 'danger');
    return false;
  } finally {
    scopeSaving.value = false;
  }
}

function onSourceToggle(source: IconSourceItem, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  const nextIds = toggleSourceSelection(
    selectedIds.value,
    source.id,
    checked,
    sources.value,
  );
  void saveScope(false, nextIds);
}

function restoreDefaultScope(): void {
  void saveScope(true, []);
}

function openPrivacyInfo(): void {
  privacyModalMode.value = 'info';
  pendingConsentSources.value = [];
  pendingSearchAction = null;
  privacyModalOpen.value = true;
}

function closePrivacyModal(): void {
  privacyModalOpen.value = false;
  pendingConsentSources.value = [];
  pendingSearchAction = null;
  privacyModalMode.value = 'info';
}

function confirmPrivacyConsent(): void {
  const ids = noticeRemoteSources.value.map((source) => source.id);
  privacyAck.value = recordPrivacyAck(privacyAck.value, ids);
  privacyModalOpen.value = false;
  pendingConsentSources.value = [];
  privacyModalMode.value = 'info';
  const action = pendingSearchAction;
  pendingSearchAction = null;
  if (action) {
    action();
  }
}

async function searchLocalOnly(): Promise<void> {
  const split = splitSourcesByPrivacy(sources.value, selectedIds.value);
  if (split.local.length === 0) {
    return;
  }
  const localIds = split.local.map((source) => source.id);
  privacyModalOpen.value = false;
  pendingConsentSources.value = [];
  privacyModalMode.value = 'info';
  pendingSearchAction = null;
  const saved = await saveScope(false, localIds);
  if (saved) {
    await runNewSearch();
  }
}

function validateQuery(): string {
  const trimmed = queryInput.value.trim();
  if (!trimmed) {
    return '请输入搜索图标关键词';
  }
  if (trimmed.length > 100) {
    return '搜索关键词不能超过 100 个字符';
  }
  return '';
}

function requestSearch(): void {
  searchInputError.value = validateQuery();
  if (searchInputError.value) {
    return;
  }
  const pending = pendingExternalSources(
    sources.value,
    selectedIds.value,
    privacyAck.value,
  );
  if (pending.length > 0) {
    pendingConsentSources.value = pending;
    privacyModalMode.value = 'consent';
    privacyModalOpen.value = true;
    pendingSearchAction = () => {
      void runNewSearch();
    };
    return;
  }
  void runNewSearch();
}

async function runNewSearch(): Promise<void> {
  const trimmed = queryInput.value.trim();
  const seq = ++searchSeq;
  searching.value = true;
  loadingMore.value = false;
  searchError.value = null;
  hasSearched.value = true;
  activeQuery.value = trimmed;
  sourceFilter.value = null;
  retryingSourceId.value = null;
  try {
    const response = await sourcesApi.search({
      query: trimmed,
      sourceIds: selectedIds.value,
      limit: PAGE_SIZE,
      start: 0,
    });
    if (seq !== searchSeq) {
      return;
    }
    results.value = response.results;
    statuses.value = response.sourceStatuses;
    sourceErrors.value = response.sourceErrors;
    nextStart.value = response.start + response.limit;
    hasMore.value = statusesHaveMore(response.sourceStatuses, response.limit || PAGE_SIZE);
  } catch (error) {
    if (seq !== searchSeq) {
      return;
    }
    searchError.value = mapSourceError(error, '搜索失败，请稍后重试');
    results.value = [];
    statuses.value = [];
    sourceErrors.value = [];
    nextStart.value = 0;
    hasMore.value = false;
  } finally {
    if (seq === searchSeq) {
      searching.value = false;
    }
  }
}

async function loadMore(): Promise<void> {
  if (searching.value || loadingMore.value || !hasMore.value || !activeQuery.value) {
    return;
  }
  const currentSeq = searchSeq;
  loadingMore.value = true;
  try {
    const response = await sourcesApi.search({
      query: activeQuery.value,
      sourceIds: selectedIds.value,
      limit: PAGE_SIZE,
      start: nextStart.value,
    });
    if (searchSeq !== currentSeq) {
      return;
    }
    results.value = mergeSourceIcons(results.value, response.results);
    statuses.value = response.sourceStatuses;
    sourceErrors.value = response.sourceErrors;
    nextStart.value = response.start + response.limit;
    hasMore.value = statusesHaveMore(response.sourceStatuses, response.limit || PAGE_SIZE);
  } catch (error) {
    if (searchSeq !== currentSeq) {
      return;
    }
    toast.show(mapSourceError(error, '加载更多失败，请稍后重试').message, 'danger');
  } finally {
    if (searchSeq === currentSeq) {
      loadingMore.value = false;
    }
  }
}

async function retrySource(sourceId: string): Promise<void> {
  if (!activeQuery.value || retryingSourceId.value) {
    return;
  }
  const currentSeq = searchSeq;
  retryingSourceId.value = sourceId;
  try {
    const wanted = Math.min(100, Math.max(PAGE_SIZE, nextStart.value));
    const collected: SourceIconItem[] = [];
    let lastStatus: SourceSearchStatus | null = null;
    let lastError: SourceSearchError | null = null;
    let start = 0;
    while (start < wanted) {
      const limit = Math.min(100, wanted - start);
      const response = await sourcesApi.search({
        query: activeQuery.value,
        sourceIds: [sourceId],
        limit,
        start,
      });
      if (searchSeq !== currentSeq) {
        return;
      }
      collected.push(...response.results);
      lastStatus = response.sourceStatuses[0] ?? null;
      lastError = response.sourceErrors[0] ?? null;
      if (lastError || response.results.length < limit) {
        break;
      }
      start += limit;
    }
    results.value = replaceSourceIconResults(results.value, sourceId, collected);
    if (lastStatus) {
      const index = statuses.value.findIndex((item) => item.sourceId === sourceId);
      if (index >= 0) {
        statuses.value[index] = lastStatus;
      } else {
        statuses.value.push(lastStatus);
      }
    }
    if (lastError) {
      const index = sourceErrors.value.findIndex((item) => item.sourceId === sourceId);
      if (index >= 0) {
        sourceErrors.value[index] = lastError;
      } else {
        sourceErrors.value.push(lastError);
      }
      toast.show(`${lastError.sourceName} 重试失败：${lastError.message}`, 'danger');
    } else {
      sourceErrors.value = sourceErrors.value.filter((item) => item.sourceId !== sourceId);
      toast.show(`${lastStatus?.sourceName ?? '图标源'} 重试完成`);
    }
  } catch (error) {
    if (searchSeq !== currentSeq) {
      return;
    }
    const mapped = mapSourceError(error, '重试该来源失败，请稍后重试');
    const source = sources.value.find((item) => item.id === sourceId);
    const sourceName = source?.name ?? '图标源';
    const sourceCode = source?.code ?? '';
    const errorEntry: SourceSearchError = {
      sourceId,
      sourceCode,
      sourceName,
      code: mapped.code,
      message: mapped.message,
    };
    const errorIndex = sourceErrors.value.findIndex((item) => item.sourceId === sourceId);
    if (errorIndex >= 0) {
      sourceErrors.value[errorIndex] = errorEntry;
    } else {
      sourceErrors.value.push(errorEntry);
    }
    const statusEntry: SourceSearchStatus = {
      sourceId,
      sourceCode,
      sourceName,
      status: 'error',
      resultCount: 0,
      message: mapped.message,
    };
    const statusIndex = statuses.value.findIndex((item) => item.sourceId === sourceId);
    if (statusIndex >= 0) {
      statuses.value[statusIndex] = statusEntry;
    } else {
      statuses.value.push(statusEntry);
    }
    toast.show(`重试失败：${mapped.message}`, 'danger');
  } finally {
    if (searchSeq === currentSeq) {
      retryingSourceId.value = null;
    }
  }
}

function retryAllSearch(): void {
  void runNewSearch();
}

function clearSourceFilter(): void {
  sourceFilter.value = null;
}

function toggleCart(icon: SourceIconItem): void {
  cart.toggle(icon);
}

function openPreview(icon: SourceIconItem): void {
  previewIcon.value = icon;
  previewOpen.value = true;
}

function closePreview(): void {
  previewOpen.value = false;
}

function onPreviewToggle(icon: SourceIconItem): void {
  cart.toggle(icon);
}

function openCart(): void {
  cartDrawerOpen.value = true;
}

function openImportModal(): void {
  if (!targetProjectId.value || !targetProject.value) {
    toast.show('请先选择导入目标项目', 'danger');
    return;
  }
  if (cart.count === 0) {
    toast.show('购物车为空，请先选择图标', 'danger');
    return;
  }
  cartDrawerOpen.value = false;
  importModalOpen.value = true;
}

function onImported(keys: string[]): void {
  cart.removeMany(keys);
}

function onImportClose(): void {
  importModalOpen.value = false;
}

function goTargetProject(): void {
  if (targetProject.value) {
    void router.push(`/projects/${targetProject.value.id}`);
  } else {
    void router.push('/projects');
  }
}

function sourceKindTag(source: IconSourceItem): string {
  return sourceKindShortLabel(source.kind);
}

function filterOptionLabel(name: string): string {
  return name || '未命名来源';
}

onMounted(() => {
  privacyAck.value = readPrivacyAck();
  void loadSources();
  void loadProjects();
});

onBeforeUnmount(() => {
  searchSeq += 1;
  pendingSearchAction = null;
});
</script>

<template>
  <div class="page-pad library-page">
    <div class="page-head">
      <div>
        <div class="page-kicker">MULTI-SOURCE LIBRARY · R05 / R17 / R18</div>
        <h1 class="page-title">多来源图标库</h1>
      </div>
      <div class="head-actions">
        <div class="project-picker">
          <label class="field-label" for="library-target-project">导入目标项目</label>
          <select
            id="library-target-project"
            v-model="targetProjectIdModel"
            class="select project-select"
            :disabled="projectsLoading || projects.length === 0"
          >
            <option value="">
              {{ projectsLoading ? '正在加载项目...' : '请选择未归档项目' }}
            </option>
            <option v-for="project in projects" :key="project.id" :value="project.id">
              {{ project.name }}（{{ project.slug }}）
            </option>
          </select>
        </div>
        <RButton @click="openCart">
          跨库购物车
          <span class="mono">{{ cart.count }}</span>
        </RButton>
      </div>
    </div>

    <div v-if="projectsError" class="form-error inline-error" role="alert">
      {{ projectsError }}
      <RButton size="sm" @click="loadProjects">重试</RButton>
    </div>
    <div v-else-if="!projectsLoading && projects.length === 0" class="notice-line">
      暂无可导入的未归档项目。
      <RouterLink class="text-link" to="/projects">前往项目索引创建或解除归档 →</RouterLink>
    </div>
    <div v-else-if="targetProject" class="context-line mono mast-index">
      当前目标项目：{{ targetProject.name }}（{{ targetProject.slug }}） · 导入成功后写入该项目共享草稿
    </div>

    <section class="scope-panel">
      <div class="scope-head">
        <div class="scope-title-line">
          <h2 class="section-title">搜索来源范围</h2>
          <RTag :variant="scope?.useTeamDefault ? 'blue' : 'default'">
            {{ scopeModeLabel(scope) }}
          </RTag>
          <span class="mono mast-index">
            已选 {{ selectedIds.length }} / 启用 {{ sources.length }}
          </span>
        </div>
        <div class="scope-actions">
          <RButton size="sm" @click="openPrivacyInfo">隐私说明</RButton>
          <RButton
            size="sm"
            :disabled="scopeSaving || !scope || Boolean(sourcesError)"
            @click="restoreDefaultScope"
          >
            {{ scopeSaving ? 'SAVING...' : '恢复团队默认范围' }}
          </RButton>
        </div>
      </div>

      <p class="privacy-banner">
        仅选择本地库与已同步 Iconify 图标集时，搜索词留在部署环境内（零出网）；选中外部在线来源后，搜索词与必要的分页/筛选信息会发送至对应外部服务，不会发送项目名、内部 SVG、成员账号或 Cookie 等凭据。
        <span class="mono">
          当前：本地/已同步 {{ privacySplit.local.length }} 个，外部在线
          {{ privacySplit.remote.length }} 个
        </span>
      </p>

      <div v-if="runtime.offlineMode" class="warning-box offline-inline-hint" role="status">
        离线模式：未同步的在线图标源不可用，本地库与已同步副本仍可搜索、导入、发布。
      </div>

      <div v-if="sourcesError" class="form-error inline-error" role="alert">
        <span>
          {{ sourcesError.message }}
          <template v-if="sourcesError.kind === 'offline'">（离线模式）</template>
          <template v-else-if="sourcesError.kind === 'maintenance'">（站点恢复中）</template>
        </span>
        <RButton size="sm" @click="loadSources">重试</RButton>
      </div>
      <div v-else-if="sourcesLoading && sources.length === 0" class="empty-box mono">
        LOADING SOURCES...
      </div>
      <div v-else-if="noEnabledSources" class="warning-box">
        当前没有已启用的图标源，无法从在线库搜索或导入；仍可前往目标项目上传本地 SVG。
        <RButton size="sm" @click="goTargetProject">前往项目上传 SVG</RButton>
      </div>
      <template v-else>
        <ul v-if="sources.length > 0" class="source-list">
          <li
            v-for="source in sources"
            :key="source.id"
            class="source-option"
            :class="{ selected: selectedIds.includes(source.id) }"
          >
            <label class="source-label">
              <input
                type="checkbox"
                :checked="selectedIds.includes(source.id)"
                :disabled="scopeSaving"
                @change="onSourceToggle(source, $event)"
              />
              <span class="source-name">{{ source.name }}</span>
              <RTag variant="default">{{ sourceKindTag(source) }}</RTag>
              <RTag :variant="isSourceLocal(source) ? 'mint' : 'warn'">
                {{ isSourceLocal(source) ? '本地零出网' : '外部在线' }}
              </RTag>
              <span class="mono mast-index source-code">{{ source.code }}</span>
            </label>
            <span class="mono mast-index source-license">
              许可 {{ source.license || '未声明' }}
            </span>
          </li>
        </ul>
        <div v-if="scopeAllDisabled" class="warning-box">
          当前没有选中的可用图标源（ALL_SELECTED_SOURCES_DISABLED），请至少选择一个来源或恢复团队默认范围。
        </div>
        <div v-else-if="disabledScoped" class="warning-box">
          个人范围中部分来源已停用并自动排除；可调整来源或恢复团队默认范围。
        </div>
        <div v-if="selectedSources.length > 0" class="selected-line mono mast-index">
          搜索前将查询：{{ selectedSources.map((source) => source.name).join('、') }}
        </div>
      </template>
    </section>

    <form class="search-bar" novalidate @submit.prevent="requestSearch">
      <input
        v-model="queryInput"
        class="input search-input"
        type="search"
        placeholder="搜索图标名称或关键词，例如 search、arrow、home..."
        aria-label="搜索跨来源图标"
        autocomplete="off"
      />
      <RButton
        type="submit"
        variant="primary"
        :disabled="searching || scopeSaving"
      >
        {{ searching ? 'SEARCHING...' : '跨来源搜索' }}
      </RButton>
      <RButton v-if="queryInput" @click="queryInput = ''">清空</RButton>
    </form>
    <div v-if="searchInputError" class="field-error search-input-error" role="alert">
      {{ searchInputError }}
    </div>

    <div v-if="searchError" class="card-box error-card" role="alert">
      <div class="error-title">
        <template v-if="searchError.kind === 'all_disabled'">
          未选择可用搜索来源 · ALL_SELECTED_SOURCES_DISABLED
        </template>
        <template v-else-if="searchError.kind === 'offline'">外部来源当前离线不可用</template>
        <template v-else-if="searchError.kind === 'maintenance'">站点维护中</template>
        <template v-else>搜索失败</template>
      </div>
      <p class="field-hint">{{ searchError.message }}</p>
      <div class="error-actions">
        <RButton
          v-if="searchError.kind === 'all_disabled'"
          variant="primary"
          size="sm"
          :disabled="scopeSaving"
          @click="restoreDefaultScope"
        >
          恢复团队默认范围
        </RButton>
        <RButton
          v-if="searchError.kind !== 'all_disabled' && searchError.kind !== 'forbidden'"
          size="sm"
          @click="retryAllSearch"
        >
          重试搜索
        </RButton>
        <RButton size="sm" @click="goTargetProject">前往项目上传 SVG</RButton>
      </div>
    </div>

    <div v-if="sourceErrors.length > 0 && hasSearched && !searchError" class="source-errors">
      <div class="source-errors-head">
        <span class="mono">部分来源查询失败 · {{ sourceErrors.length }} 个</span>
        <RButton
          size="sm"
          :disabled="retryingSourceId !== null || searching"
          @click="retryAllSearch"
        >
          全部重试
        </RButton>
      </div>
      <ul class="source-error-list">
        <li v-for="item in sourceErrors" :key="item.sourceId" class="source-error-row">
          <div class="source-error-main">
            <strong>{{ item.sourceName }}</strong>
            <span class="mono mast-index">{{ item.sourceCode }} · {{ item.code }}</span>
            <span class="source-error-message">{{ item.message }}</span>
          </div>
          <RButton
            size="sm"
            :disabled="retryingSourceId !== null"
            @click="retrySource(item.sourceId)"
          >
            {{ retryingSourceId === item.sourceId ? 'RETRYING...' : '重试该源' }}
          </RButton>
        </li>
      </ul>
    </div>

    <div v-if="hasSearched && !searchError && sourceFilters.length > 0" class="filter-row">
      <span class="mono mast-index">按来源筛选</span>
      <div class="filter-chips">
        <button
          type="button"
          class="filter-chip"
          :class="{ active: sourceFilter === null }"
          @click="clearSourceFilter"
        >
          全部 <span class="mono">{{ results.length }}</span>
        </button>
        <button
          v-for="item in sourceFilters"
          :key="item.sourceId"
          type="button"
          class="filter-chip"
          :class="{ active: sourceFilter === item.sourceId, error: item.status === 'error' }"
          @click="sourceFilter = item.sourceId"
        >
          {{ filterOptionLabel(item.sourceName) }}
          <span class="mono">{{ item.count }}</span>
          <span v-if="item.status === 'error'" class="mono">!</span>
        </button>
      </div>
    </div>

    <div v-if="!hasSearched && !searching" class="card-box intro-card">
      <div class="mono mast-index">CROSS-SOURCE SEARCH</div>
      <h3 class="intro-title">一次搜索，跨库挑选</h3>
      <p class="field-hint">
        按上方选定范围并行检索已启用的 Iconify 图标集、自定义在线库与本地 JSON / ZIP 库；单源失败不会阻塞其他来源。搜索前会展示并确认第一次外发告知；可放大预览来源与许可，勾选加入跨库购物车后批量导入目标项目草稿。
      </p>
    </div>

    <div v-if="searching && results.length === 0" class="empty-box mono">SEARCHING SOURCES...</div>

    <template v-else-if="hasSearched && !searchError && filteredResults.length > 0">
      <div class="result-meta mono mast-index">
        关键词「{{ activeQuery }}」 · 共展示 {{ filteredResults.length }} 枚
        <template v-if="sourceFilter">（已按来源筛选）</template>
        <template v-if="hasMore"> · 可加载更多</template>
      </div>
      <ul class="icon-grid">
        <li
          v-for="icon in filteredResults"
          :key="iconResultKey(icon)"
          class="icon-card"
          :class="{ selected: cart.isInCart(icon) }"
        >
          <div class="card-top">
            <button
              type="button"
              class="check-btn"
              :aria-pressed="cart.isInCart(icon)"
              :aria-label="cart.isInCart(icon) ? '从购物车移除' : '加入购物车'"
              @click="toggleCart(icon)"
            >
              {{ cart.isInCart(icon) ? '■ 已选' : '□ 加入' }}
            </button>
            <RTag v-if="icon.local" variant="mint">LOCAL</RTag>
          </div>
          <button
            type="button"
            class="preview-area"
            :aria-label="`放大预览 ${icon.displayName || icon.iconName}`"
            @click="openPreview(icon)"
          >
            <SvgGlyph :svg="icon.svg" preserve-color />
          </button>
          <div class="card-info">
            <div class="card-name" :title="icon.displayName || icon.iconName">
              {{ icon.displayName || icon.iconName || icon.iconKey }}
            </div>
            <div class="card-key mono">{{ icon.iconKey }}</div>
            <div class="card-source">
              <span>{{ icon.sourceName }}</span>
              <span v-if="icon.collectionName" class="mono mast-index">
                · {{ icon.collectionName }}
              </span>
            </div>
            <div class="card-license">
              许可：
              <a
                v-if="icon.licenseUrl"
                class="text-link"
                :href="icon.licenseUrl"
                target="_blank"
                rel="noopener noreferrer"
              >
                {{ icon.license || '查看许可' }}
              </a>
              <span v-else>{{ icon.license || '未声明' }}</span>
            </div>
          </div>
        </li>
      </ul>
      <div v-if="hasMore" class="load-more-row">
        <RButton :disabled="loadingMore" @click="loadMore">
          {{ loadingMore ? 'LOADING...' : '加载更多结果' }}
        </RButton>
      </div>
    </template>

    <div
      v-else-if="hasSearched && !searchError && !searching && filteredResults.length === 0"
      class="card-box empty-box"
    >
      <template v-if="sourceFilter">
        <div class="mono mast-index">NO MATCH IN SELECTED SOURCE</div>
        <div class="empty-title">当前筛选来源没有匹配结果</div>
        <p class="field-hint">清除来源筛选可查看其他来源的结果。</p>
        <RButton @click="clearSourceFilter">清除来源筛选</RButton>
      </template>
      <template v-else-if="sourceErrors.length > 0 && allSourcesFailed">
        <div class="mono mast-index">ALL SOURCES FAILED</div>
        <div class="empty-title">所有可用图标源查询失败</div>
        <p class="field-hint">
          请查看上方失败来源与原因后重试；也可直接向当前目标项目上传本地 SVG。
        </p>
        <div class="error-actions">
          <RButton variant="primary" @click="retryAllSearch">全部重试</RButton>
          <RButton @click="goTargetProject">前往项目上传 SVG</RButton>
        </div>
      </template>
      <template v-else-if="sourceErrors.length > 0">
        <div class="mono mast-index">NO RESULTS FROM AVAILABLE SOURCES</div>
        <div class="empty-title">可用来源未返回匹配结果</div>
        <p class="field-hint">
          部分来源查询失败（见上方），可重试失败来源；或更换关键词、调整搜索范围。
        </p>
        <div class="error-actions">
          <RButton @click="retryAllSearch">全部重试</RButton>
          <RButton @click="goTargetProject">前往项目上传 SVG</RButton>
        </div>
      </template>
      <template v-else>
        <div class="mono mast-index">NO MATCHING ICONS</div>
        <div class="empty-title">没有找到匹配的图标</div>
        <p class="field-hint">
          请尝试更换关键词或调整搜索范围；没有可用来源时仍可向目标项目上传本地 SVG。
        </p>
        <RButton @click="goTargetProject">前往项目上传 SVG</RButton>
      </template>
    </div>

    <SourceCartDrawer
      :open="cartDrawerOpen"
      :projects="projects"
      :target-project-id="targetProjectId"
      @close="cartDrawerOpen = false"
      @update:targetProjectId="setTargetProject"
      @start-import="openImportModal"
    />

    <SourcePreviewModal
      :open="previewOpen"
      :icon="previewIcon"
      :in-cart="previewInCart"
      @close="closePreview"
      @toggle="onPreviewToggle"
    />

    <SourceImportModal
      :open="importModalOpen"
      :project="targetProject"
      :cart-items="cart.items"
      @close="onImportClose"
      @imported="onImported"
    />

    <RModal
      :open="privacyModalOpen"
      :title="privacyModalTitle"
      size="sm"
      @close="closePrivacyModal"
    >
      <div class="privacy-modal-body">
        <template v-if="privacyModalMode === 'consent'">
          <p class="privacy-text">
            即将向以下外部图标源发送搜索关键词与必要的分页/筛选信息。继续前请确认：
          </p>
          <ul class="privacy-source-list">
            <li v-for="source in noticeRemoteSources" :key="source.id" class="privacy-source-row">
              <strong>{{ source.name }}</strong>
              <span class="mono mast-index">{{ source.code }}</span>
              <span class="mono mast-index">许可 {{ source.license || '未声明' }}</span>
            </li>
          </ul>
        </template>
        <template v-else>
          <p class="privacy-text">
            仅搜索本地库与已同步 Iconify 图标集时，搜索词留在部署环境内，不会向外部服务发请求。选中外部在线来源后会向对应服务发送查询信息：
          </p>
          <ul v-if="noticeRemoteSources.length > 0" class="privacy-source-list">
            <li v-for="source in noticeRemoteSources" :key="source.id" class="privacy-source-row">
              <strong>{{ source.name }}</strong>
              <span class="mono mast-index">{{ source.code }}</span>
              <span class="mono mast-index">许可 {{ source.license || '未声明' }}</span>
            </li>
          </ul>
          <p v-else class="privacy-text">当前搜索范围仅包含本地或已同步来源，搜索不会离开部署环境。</p>
        </template>
        <p class="privacy-text">
          对外查询仅携带搜索词、必要的筛选与分页信息；获取图标时只使用外部资源标识。不会发送项目名称、内部 SVG、成员账号、Cookie 或其他凭据。
        </p>
      </div>
      <template #footer>
        <template v-if="privacyModalMode === 'consent'">
          <RButton @click="closePrivacyModal">取消</RButton>
          <RButton v-if="localSelectedCount > 0" :disabled="scopeSaving" @click="searchLocalOnly">
            仅搜索本地源（{{ localSelectedCount }}）
          </RButton>
          <RButton variant="primary" @click="confirmPrivacyConsent">确认并继续搜索</RButton>
        </template>
        <RButton v-else @click="closePrivacyModal">关闭</RButton>
      </template>
    </RModal>
  </div>
</template>

<style scoped>
.library-page {
  max-width: 1320px;
}

.head-actions {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}

.project-picker {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.project-select {
  width: 240px;
  min-height: 32px;
  padding: 5px 8px;
  font-size: 12px;
}

.inline-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.notice-line,
.context-line {
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--ink-2);
}

.context-line {
  padding: 6px 10px;
  border-left: 3px solid var(--klein);
  background: var(--bg-2);
}

.text-link {
  color: var(--klein);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.scope-panel {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 14px;
  margin-bottom: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.scope-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.scope-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.scope-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.privacy-banner {
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink-2);
  border-left: 3px solid var(--klein);
  padding: 6px 10px;
  background: var(--bg);
}

.privacy-banner .mono {
  display: inline-block;
  margin-left: 6px;
  color: var(--ink-3);
  font-size: 10.5px;
}

.source-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
}

.source-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 2px;
  border-bottom: 1px solid var(--line);
}

.source-option.selected {
  background: var(--klein-soft);
}

.source-label {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  cursor: pointer;
  min-width: 0;
}

.source-name {
  font-weight: 600;
  font-size: 13px;
}

.source-code,
.source-license {
  font-size: 10.5px;
}

.warning-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  border: 1px solid var(--warn);
  border-left-width: 4px;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--warn);
  background: var(--bg);
}

.selected-line {
  font-size: 10.5px;
}

.empty-box {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 28px 16px;
  text-align: center;
  color: var(--ink-2);
}

.search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.search-input {
  flex: 1;
  min-width: 220px;
}

.search-input-error {
  margin-bottom: 10px;
}

.error-card {
  border-left: 4px solid var(--danger);
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}

.error-title {
  font-weight: 600;
  color: var(--danger);
}

.error-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.source-errors {
  border: 1px solid var(--warn);
  border-left-width: 4px;
  background: var(--bg-2);
  padding: 10px;
  margin: 12px 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.source-errors-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: var(--warn);
  font-size: 11px;
}

.source-error-list {
  display: flex;
  flex-direction: column;
}

.source-error-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 0;
  border-top: 1px solid var(--line);
}

.source-error-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.source-error-message {
  font-size: 12px;
  color: var(--warn);
}

.filter-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin: 14px 0 10px;
}

.filter-chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--line);
  padding: 4px 9px;
  font-size: 12px;
  color: var(--ink-2);
  background: var(--bg-2);
  transition: all 0.12s var(--ease);
}

.filter-chip:hover {
  border-color: var(--ink);
  color: var(--ink);
}

.filter-chip.active {
  border-color: var(--klein);
  color: var(--klein);
  background: var(--klein-soft);
}

.filter-chip.error {
  border-color: var(--warn);
}

.intro-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 16px;
}

.intro-title {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.result-meta {
  margin: 12px 0 8px;
}

.icon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.icon-card {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--bg-2);
  display: flex;
  flex-direction: column;
  min-width: 0;
  transition: border-color 0.12s var(--ease);
}

.icon-card.selected {
  box-shadow: inset 0 0 0 2px var(--klein);
}

.card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--line);
}

.check-btn {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.04em;
  padding: 2px 4px;
  color: var(--ink-2);
}

.icon-card.selected .check-btn {
  color: var(--klein);
}

.check-btn:hover {
  color: var(--klein);
}

.preview-area {
  aspect-ratio: 1 / 1;
  padding: 30px;
  display: grid;
  place-items: center;
  background: var(--bg-2);
  border-bottom: 1px solid var(--line);
  transition: background 0.12s var(--ease);
}

.preview-area:hover {
  background: var(--klein-soft);
}

.card-info {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.card-name {
  font-size: 13.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-key {
  font-size: 10.5px;
  color: var(--ink-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-source {
  font-size: 11.5px;
  color: var(--ink-2);
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  align-items: baseline;
}

.card-license {
  font-size: 11px;
  color: var(--ink-3);
  word-break: break-word;
}

.load-more-row {
  display: flex;
  justify-content: center;
  margin-top: 18px;
}

.empty-title {
  font-size: 16px;
  font-weight: 600;
  margin: 6px 0;
}

.empty-box .field-hint {
  margin-bottom: 12px;
}

.privacy-modal-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.privacy-text {
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink-2);
}

.privacy-source-list {
  border: 1px solid var(--line);
  background: var(--bg-2);
  display: flex;
  flex-direction: column;
}

.privacy-source-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 7px 9px;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
}

.privacy-source-row:last-child {
  border-bottom: none;
}

@media (max-width: 720px) {
  .project-select {
    width: 100%;
  }

  .project-picker {
    width: 100%;
  }

  .icon-grid {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }
}
</style>
