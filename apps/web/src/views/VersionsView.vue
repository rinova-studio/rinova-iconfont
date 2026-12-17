<script setup lang="ts">
import {
  DEFAULT_FONT_CONFIG,
  type ProjectSummary,
  type ReleaseDetail,
  type ReleaseDetailResponse,
  type ReleaseIconItem,
  type ReleaseIconSelection,
  type ReleaseSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';
import RButton from '../components/base/RButton.vue';
import RModal from '../components/base/RModal.vue';
import RTag from '../components/base/RTag.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import PublishWizardModal from '../components/workbench/PublishWizardModal.vue';
import ReleaseChangesPanel from '../components/workbench/ReleaseChangesPanel.vue';
import { useToastStore } from '../stores/toast';
import { saveBlob } from '../utils/download';
import { formatDateTime } from '../utils/format';
import { getReleaseIconPreview } from '../utils/preview';
import {
  buildReleaseZipTree,
  formatFileSize,
  formatReleaseChangeSummary,
  getReleaseIconReferences,
} from '../utils/release';

const route = useRoute();
const router = useRouter();
const toast = useToastStore();

const projectId = computed(() => {
  const value = route.params.projectId;
  return typeof value === 'string' ? value : '';
});
const isEntry = computed(() => projectId.value === '');

const entryProjects = ref<ProjectSummary[]>([]);
const entryLoading = ref(false);
const entryError = ref('');

const project = ref<ProjectSummary | null>(null);
const releases = ref<ReleaseSummary[]>([]);
const loading = ref(false);
const error = ref('');
const selectedReleaseId = ref<string | null>(null);
const detail = ref<ReleaseDetailResponse | null>(null);
const detailLoading = ref(false);
const detailError = ref('');

const iconQuery = ref('');
const appliedQuery = ref('');
const iconsPage = ref(1);
const iconsPageSize = ref(24);

const selectionMode = ref<'ids' | 'complement'>('ids');
const selectedIds = ref<string[]>([]);
const excludedIds = ref<string[]>([]);

const exporting = ref(false);
const exportOpen = ref(false);
const exportVariant = ref<'adjusted' | 'original'>('adjusted');
const exportError = ref('');
const downloadingReleaseId = ref<string | null>(null);
const publishOpen = ref(false);

let loadSeq = 0;
let detailSeq = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let entrySeq = 0;

const selectedIdSet = computed(() => new Set(selectedIds.value));
const excludedIdSet = computed(() => new Set(excludedIds.value));

const selectedIconCount = computed(() => {
  if (!detail.value) {
    return 0;
  }
  if (selectionMode.value === 'ids') {
    return selectedIds.value.length;
  }
  return Math.max(detail.value.iconsTotal - excludedIds.value.length, 0);
});

const canPublish = computed(
  () => project.value?.status === 'active' && !project.value.isPublishing,
);

const publishDisabledReason = computed(() => {
  if (!project.value) {
    return '项目尚未加载';
  }
  if (project.value.status === 'archived') {
    return '项目已归档（只读），解除归档后方可发布新版本';
  }
  if (project.value.isPublishing) {
    return '项目正在发布中，请稍后刷新再试';
  }
  return '';
});

async function loadEntryProjects(): Promise<void> {
  const seq = ++entrySeq;
  entryLoading.value = true;
  entryError.value = '';
  try {
    const response = await projectsApi.list('');
    if (seq !== entrySeq) {
      return;
    }
    entryProjects.value = response.projects;
  } catch (caught) {
    if (seq !== entrySeq) {
      return;
    }
    entryProjects.value = [];
    entryError.value = caught instanceof ApiError ? caught.message : '加载项目列表失败，请稍后重试';
  } finally {
    if (seq === entrySeq) {
      entryLoading.value = false;
    }
  }
}

function resetIconSelection(): void {
  selectionMode.value = 'ids';
  selectedIds.value = [];
  excludedIds.value = [];
}

function resetSearchState(): void {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  iconQuery.value = '';
  appliedQuery.value = '';
  iconsPage.value = 1;
}

async function loadReleaseDetail(
  releaseId: string,
  options: { resetSearch?: boolean; resetSelection?: boolean } = {},
): Promise<void> {
  const seq = ++detailSeq;
  const sameRelease = detail.value?.release.id === releaseId;
  detailLoading.value = true;
  detailError.value = '';
  if (options.resetSearch) {
    resetSearchState();
  }
  if (options.resetSearch || options.resetSelection) {
    resetIconSelection();
  }
  try {
    const response = await projectsApi.getRelease(projectId.value, releaseId, {
      q: appliedQuery.value.trim() || undefined,
      page: iconsPage.value,
      pageSize: iconsPageSize.value,
    });
    if (seq !== detailSeq) {
      return;
    }
    detail.value = response;
    iconsPage.value = response.iconsPage;
  } catch (caught) {
    if (seq !== detailSeq) {
      return;
    }
    if (!sameRelease) {
      detail.value = null;
    }
    detailError.value = caught instanceof ApiError ? caught.message : '加载版本详情失败，请稍后重试';
  } finally {
    if (seq === detailSeq) {
      detailLoading.value = false;
    }
  }
}

async function loadProjectVersions(
  id: string,
  options: { keepSelection?: boolean } = {},
): Promise<void> {
  const seq = ++loadSeq;
  detailSeq += 1;
  loading.value = true;
  error.value = '';
  if (!options.keepSelection) {
    selectedReleaseId.value = null;
    detail.value = null;
  }
  try {
    const [projectResponse, releasesResponse] = await Promise.all([
      projectsApi.get(id),
      projectsApi.listReleases(id),
    ]);
    if (seq !== loadSeq) {
      return;
    }
    project.value = projectResponse.project;
    releases.value = releasesResponse.releases;
    const preferred =
      options.keepSelection &&
      selectedReleaseId.value &&
      releasesResponse.releases.some((release) => release.id === selectedReleaseId.value)
        ? selectedReleaseId.value
        : releasesResponse.releases[0]?.id ?? null;
    selectedReleaseId.value = preferred;
    if (preferred) {
      await loadReleaseDetail(preferred, { resetSearch: true, resetSelection: true });
    } else {
      detail.value = null;
    }
  } catch (caught) {
    if (seq !== loadSeq) {
      return;
    }
    project.value = null;
    releases.value = [];
    detail.value = null;
    selectedReleaseId.value = null;
    error.value = caught instanceof ApiError ? caught.message : '加载版本历史失败，请稍后重试';
  } finally {
    if (seq === loadSeq) {
      loading.value = false;
    }
  }
}

watch(
  projectId,
  (id) => {
    publishOpen.value = false;
    exportOpen.value = false;
    if (id) {
      void loadProjectVersions(id);
    } else {
      project.value = null;
      releases.value = [];
      detail.value = null;
      selectedReleaseId.value = null;
      void loadEntryProjects();
    }
  },
  { immediate: true },
);

watch(iconQuery, (value) => {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  searchTimer = setTimeout(() => {
    const next = value.trim();
    if (!selectedReleaseId.value || next === appliedQuery.value) {
      return;
    }
    appliedQuery.value = next;
    iconsPage.value = 1;
    resetIconSelection();
    void loadReleaseDetail(selectedReleaseId.value);
  }, 250);
});

onBeforeUnmount(() => {
  loadSeq += 1;
  detailSeq += 1;
  entrySeq += 1;
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
});

function selectRelease(release: ReleaseSummary): void {
  if (selectedReleaseId.value === release.id || detailLoading.value) {
    return;
  }
  selectedReleaseId.value = release.id;
  detail.value = null;
  exportOpen.value = false;
  void loadReleaseDetail(release.id, { resetSearch: true, resetSelection: true });
}

function clearIconSearch(): void {
  if (searchTimer) {
    clearTimeout(searchTimer);
  }
  iconQuery.value = '';
  if (!selectedReleaseId.value) {
    return;
  }
  appliedQuery.value = '';
  iconsPage.value = 1;
  resetIconSelection();
  void loadReleaseDetail(selectedReleaseId.value);
}

function goToIconsPage(target: number): void {
  if (!selectedReleaseId.value || !detail.value) {
    return;
  }
  if (target < 1 || target > detail.value.iconsTotalPages || detailLoading.value) {
    return;
  }
  iconsPage.value = target;
  resetIconSelection();
  void loadReleaseDetail(selectedReleaseId.value);
}

function isIconSelected(iconId: string): boolean {
  if (selectionMode.value === 'ids') {
    return selectedIdSet.value.has(iconId);
  }
  return !excludedIdSet.value.has(iconId);
}

function toggleIconSelection(iconId: string): void {
  if (selectionMode.value === 'ids') {
    selectedIds.value = selectedIdSet.value.has(iconId)
      ? selectedIds.value.filter((id) => id !== iconId)
      : [...selectedIds.value, iconId];
    return;
  }
  excludedIds.value = excludedIdSet.value.has(iconId)
    ? excludedIds.value.filter((id) => id !== iconId)
    : [...excludedIds.value, iconId];
}

function selectCurrentPage(): void {
  if (!detail.value) {
    return;
  }
  const pageIds = detail.value.icons.map((icon) => icon.id);
  if (selectionMode.value === 'complement') {
    excludedIds.value = excludedIds.value.filter((id) => !pageIds.includes(id));
    return;
  }
  const next = new Set(selectedIds.value);
  for (const id of pageIds) {
    next.add(id);
  }
  selectedIds.value = Array.from(next);
}

function selectAllSearchResults(): void {
  if (!detail.value || detail.value.iconsTotal <= 0) {
    return;
  }
  selectionMode.value = 'complement';
  selectedIds.value = [];
  excludedIds.value = [];
}

function buildSelectionPayload(): ReleaseIconSelection | null {
  if (!detail.value || selectedIconCount.value <= 0) {
    return null;
  }
  if (selectionMode.value === 'ids') {
    if (selectedIds.value.length === 0) {
      return null;
    }
    return { mode: 'ids', ids: [...selectedIds.value] };
  }
  const q = appliedQuery.value.trim();
  if (q) {
    return {
      mode: 'complement',
      filter: { q },
      excludeIds: [...excludedIds.value],
    };
  }
  return { mode: 'complement', excludeIds: [...excludedIds.value] };
}

function openExport(): void {
  if (!buildSelectionPayload()) {
    return;
  }
  exportVariant.value = 'adjusted';
  exportError.value = '';
  exportOpen.value = true;
}

function requestExportClose(): void {
  if (exporting.value) {
    return;
  }
  exportOpen.value = false;
}

async function confirmExport(): Promise<void> {
  if (!detail.value || exporting.value) {
    return;
  }
  const selection = buildSelectionPayload();
  if (!selection) {
    return;
  }
  const release = detail.value.release;
  const variant = exportVariant.value;
  const count = selectedIconCount.value;
  exporting.value = true;
  exportError.value = '';
  try {
    const { blob, filename } = await projectsApi.exportReleaseSvgs(
      projectId.value,
      release.id,
      selection,
      variant,
    );
    const slug = project.value?.slug ?? 'project';
    const fallback =
      variant === 'original'
        ? `${slug}-${release.version}-original-svgs.zip`
        : `${slug}-${release.version}-svgs.zip`;
    saveBlob(blob, filename ?? fallback);
    toast.show(
      `已导出 ${count} 枚 SVG（版本 ${release.version} · ${variant === 'adjusted' ? '调整后' : '原始'}）`,
    );
    exportOpen.value = false;
  } catch (caught) {
    exportError.value = caught instanceof ApiError ? caught.message : '导出失败，请稍后重试';
  } finally {
    exporting.value = false;
  }
}

async function downloadReleaseZip(release: ReleaseSummary | ReleaseDetail): Promise<void> {
  if (downloadingReleaseId.value) {
    return;
  }
  downloadingReleaseId.value = release.id;
  try {
    const { blob, filename } = await projectsApi.downloadReleaseZip(projectId.value, release.id);
    const slug = project.value?.slug ?? 'project';
    saveBlob(blob, filename ?? `${slug}-${release.version}.zip`);
    toast.show(`已下载 ${release.version} 版本 ZIP`);
  } catch (caught) {
    toast.show(
      caught instanceof ApiError ? caught.message : '下载失败，请稍后重试',
      'danger',
    );
  } finally {
    downloadingReleaseId.value = null;
  }
}

async function copyText(text: string, label: string): Promise<void> {
  if (!text) {
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast.show(`已复制${label}`);
  } catch {
    toast.show('复制失败，请手动选择代码复制', 'danger');
  }
}

function openPublish(): void {
  if (!project.value) {
    return;
  }
  if (!canPublish.value) {
    toast.show(publishDisabledReason.value, 'danger');
    return;
  }
  publishOpen.value = true;
}

async function onPublished(release: ReleaseDetail): Promise<void> {
  if (!projectId.value) {
    return;
  }
  try {
    const [projectResponse, releasesResponse] = await Promise.all([
      projectsApi.get(projectId.value),
      projectsApi.listReleases(projectId.value),
    ]);
    project.value = projectResponse.project;
    releases.value = releasesResponse.releases;
  } catch {
    await loadProjectVersions(projectId.value);
    return;
  }
  selectedReleaseId.value = release.id;
  detail.value = null;
  await loadReleaseDetail(release.id, { resetSearch: true, resetSelection: true });
}

function formatFormats(release: ReleaseSummary | ReleaseDetail): string {
  if (release.fontIconCount <= 0) {
    return '仅 SVG（不生成字体）';
  }
  return release.fontFormats.map((format) => format.toUpperCase()).join(' / ') || '—';
}

function releaseChangeSummary(releaseId: string): string {
  const current = detail.value && detail.value.release.id === releaseId ? detail.value.release : null;
  if (!current) {
    return '选中该版本后在下方查看变更明细';
  }
  const lines = formatReleaseChangeSummary(current.changes, current.configChanges);
  if (current.breakingChanges.length > 0) {
    lines.push(`失效引用 ${current.breakingChanges.length} 项`);
  }
  return lines.length > 0 ? lines.join(' · ') : '无变更记录';
}

function zipTreeFor(release: ReleaseDetail): string {
  return buildReleaseZipTree(release);
}

function glyphFor(icon: ReleaseIconItem) {
  return getReleaseIconPreview(icon);
}

function refsFor(icon: ReleaseIconItem) {
  const config = detail.value?.release.fontConfig ?? project.value?.fontConfig ?? DEFAULT_FONT_CONFIG;
  return getReleaseIconReferences(icon, config);
}

function formatIndex(index: number): string {
  return String(index + 1).padStart(2, '0');
}
</script>

<template>
  <div v-if="isEntry" class="page-pad">
    <div class="page-head">
      <div>
        <div class="page-kicker">RELEASE ARCHIVE · R09 / R11 / R12</div>
        <h1 class="page-title">版本交付历史</h1>
      </div>
      <RButton @click="router.push('/projects')">返回项目索引</RButton>
    </div>
    <p class="field-hint entry-hint">
      选择一个共享项目查看其已发布版本的更新说明、变更明细、引用代码与 ZIP 下载。
    </p>
    <div v-if="entryLoading" class="mono loading-line">LOADING PROJECTS...</div>
    <div v-else-if="entryError" class="form-error error-box" role="alert">
      <span>{{ entryError }}</span>
      <RButton size="sm" @click="loadEntryProjects">重试</RButton>
    </div>
    <div v-else-if="entryProjects.length === 0" class="card-box empty-box">
      <div class="mono empty-kicker">NO PROJECTS YET</div>
      <div class="empty-title">团队还没有项目</div>
      <p class="field-hint">先在项目索引新建或打开一个共享项目。</p>
      <RButton variant="primary" @click="router.push('/projects')">前往项目索引</RButton>
    </div>
    <ul v-else class="entry-list">
      <li v-for="(item, index) in entryProjects" :key="item.id" class="entry-row">
        <div class="entry-main">
          <span class="mono entry-index">{{ formatIndex(index) }}</span>
          <span class="entry-title">{{ item.name }}</span>
          <span class="mono entry-slug">{{ item.slug }}</span>
          <RTag v-if="item.status === 'archived'" variant="warn">ARCHIVED · 只读</RTag>
          <RTag v-else-if="item.isPublishing" variant="blue">发布中</RTag>
          <RTag :variant="item.releaseCount > 0 ? 'mint' : 'default'">
            {{ item.releaseCount > 0 ? `已发布 ${item.releaseCount} 版` : '未发布' }}
          </RTag>
        </div>
        <div class="entry-side">
          <span class="mono entry-meta">
            图标 {{ item.iconCount }} · 草稿 REV {{ item.draftRevision }} · 更新于
            {{ formatDateTime(item.updatedAt) }}
          </span>
          <RButton
            size="sm"
            variant="primary"
            @click="router.push(`/projects/${item.id}/versions`)"
          >
            查看版本 →
          </RButton>
        </div>
      </li>
    </ul>
  </div>

  <div v-else class="page-pad versions-page">
    <div v-if="loading && !project" class="mono loading-line">LOADING RELEASE HISTORY...</div>

    <div v-else-if="error" class="card-box empty-box">
      <div class="mono empty-kicker">RELEASE HISTORY UNAVAILABLE</div>
      <div class="empty-title">{{ error }}</div>
      <div class="box-actions">
        <RButton variant="primary" @click="loadProjectVersions(projectId)">重试</RButton>
        <RButton @click="router.push('/projects')">返回项目索引</RButton>
      </div>
    </div>

    <template v-else-if="project">
      <div class="page-head">
        <div>
          <div class="page-kicker">RELEASE ARCHIVE · R09 / R11 / R12</div>
          <h1 class="page-title">{{ project.name }} · 版本交付历史</h1>
          <div class="page-meta mono">
            {{ project.slug }} ·
            {{
              project.status === 'archived'
                ? 'ARCHIVED · 只读'
                : project.isPublishing
                  ? '发布中'
                  : '可发布'
            }}
            · 草稿 REV {{ project.draftRevision }} · 最新
            {{ project.latestReleaseId ? `已发布 ${project.releaseCount} 版` : '未发布' }}
          </div>
        </div>
        <div class="head-actions">
          <RButton @click="router.push(`/projects/${project.id}`)">返回工作台</RButton>
          <RButton
            variant="primary"
            :disabled="!canPublish"
            :title="publishDisabledReason || '发布新版本'"
            @click="openPublish"
          >
            发布新版本 →
          </RButton>
        </div>
      </div>

      <div v-if="project.status === 'archived'" class="status-banner archived">
        <span class="mono">
          ARCHIVED · 「{{ project.name }}」已归档（只读）：仍可查看历史版本、复制引用代码、下载 ZIP 与按需
          SVG，不能发布新版本。
        </span>
      </div>
      <div v-else-if="project.isPublishing" class="status-banner publishing">
        <span class="mono">
          PUBLISHING · 项目正在发布中，暂不可重复发布或归档；仍可下载以往成功版本。
        </span>
      </div>
      <div v-else-if="!canPublish" class="status-banner archived">
        <span class="mono">{{ publishDisabledReason }}</span>
      </div>

      <div v-if="releases.length === 0" class="card-box empty-box">
        <div class="mono empty-kicker">NO RELEASES YET</div>
        <div class="empty-title">项目尚未发布过版本</div>
        <p class="field-hint">
          发布首个版本后，可按版本查看更新说明、变更明细、复制引用代码并下载完整 ZIP 与按需 SVG。
        </p>
        <RButton v-if="canPublish" variant="primary" @click="openPublish">
          发布首个版本 →
        </RButton>
        <p v-else class="field-hint">{{ publishDisabledReason }}</p>
      </div>

      <template v-else>
        <section class="release-list" aria-label="版本列表">
          <article
            v-for="release in releases"
            :key="release.id"
            class="release-card"
            :class="{ selected: release.id === selectedReleaseId }"
          >
            <div class="release-head">
              <button
                class="release-select"
                type="button"
                :aria-pressed="release.id === selectedReleaseId"
                @click="selectRelease(release)"
              >
                <span class="mono release-version">{{ release.version }}</span>
                <RTag variant="mint">{{ release.iconCount }} GLYPHS</RTag>
                <RTag variant="blue">字体 {{ release.fontIconCount }}</RTag>
                <RTag>仅 SVG {{ release.svgOnlyCount }}</RTag>
                <span v-if="release.id === selectedReleaseId" class="mono selected-mark">
                  当前选中
                </span>
              </button>
              <div class="release-actions">
                <span class="mono release-meta">
                  发布人：{{ release.publisherName }} · {{ formatDateTime(release.publishedAt) }} ·
                  {{ formatFormats(release) }} · {{ formatFileSize(release.zipSize) }}
                </span>
                <RButton
                  size="sm"
                  variant="primary"
                  :disabled="downloadingReleaseId === release.id"
                  @click="downloadReleaseZip(release)"
                >
                  {{ downloadingReleaseId === release.id ? 'DOWNLOADING...' : 'DOWNLOAD ZIP' }}
                </RButton>
              </div>
            </div>
            <div class="release-grid">
              <div class="release-col">
                <div class="mono col-label">更新说明（发布人填写）</div>
                <p class="notes-text" :class="{ muted: !release.notes }">
                  {{ release.notes || '未填写更新说明' }}
                </p>
              </div>
              <div class="release-col">
                <div class="mono col-label">变更明细</div>
                <p class="summary-text">{{ releaseChangeSummary(release.id) }}</p>
              </div>
            </div>
          </article>
        </section>

        <section v-if="selectedReleaseId" class="detail-section">
          <div v-if="detailLoading && !detail" class="mono loading-line">
            LOADING RELEASE DETAIL...
          </div>
          <div v-else-if="detailError && !detail" class="form-error error-box" role="alert">
            <span>{{ detailError }}</span>
            <RButton size="sm" @click="loadReleaseDetail(selectedReleaseId)">重试</RButton>
          </div>
          <template v-else-if="detail">
            <div class="detail-head">
              <div>
                <div class="mono detail-kicker">RELEASE DETAIL · 当前选中版本</div>
                <h2 class="detail-title">
                  {{ project.name }} ·
                  <span class="mono">{{ detail.release.version }}</span>
                </h2>
              </div>
              <div class="mono detail-meta">
                发布人 {{ detail.release.publisherName }} ·
                {{ formatDateTime(detail.release.publishedAt) }} · ZIP
                {{ detail.release.zipFileName }} ({{ formatFileSize(detail.release.zipSize) }})
              </div>
            </div>

            <div v-if="detailError" class="form-error error-box" role="alert">
              <span>{{ detailError }}</span>
              <RButton size="sm" @click="loadReleaseDetail(detail.release.id)">重试</RButton>
            </div>

            <div class="detail-grid">
              <div class="detail-card">
                <div class="mono col-label">更新说明（发布人填写）</div>
                <p class="notes-text" :class="{ muted: !detail.release.notes }">
                  {{ detail.release.notes || '未填写更新说明' }}
                </p>
                <div class="mono col-label spaced">版本统计</div>
                <div class="stat-tags">
                  <RTag variant="mint">{{ detail.release.iconCount }} 图标</RTag>
                  <RTag variant="blue">字体 {{ detail.release.fontIconCount }}</RTag>
                  <RTag>仅 SVG {{ detail.release.svgOnlyCount }}</RTag>
                  <RTag v-for="fmt in detail.release.fontFormats" :key="fmt">
                    {{ fmt.toUpperCase() }}
                  </RTag>
                </div>
                <p class="field-hint">
                  版本快照只读不可修改；编辑草稿或归档项目不影响历史版本，发布人、发布时间与变更明细按发布时冻结保存。
                </p>
              </div>
              <div class="detail-card">
                <div class="mono col-label">ZIP 交付包目录结构</div>
                <pre class="code zip-tree">{{ zipTreeFor(detail.release) }}</pre>
                <p class="field-hint">
                  完整 ZIP 包含字体文件与字体 CSS（全部仅 SVG 时省略）、manifest.json、demo.html、THIRD_PARTY_LICENSES.txt
                  与 svg/ 独立 SVG；按需导出 SVG 不会改变完整版本包。
                </p>
                <div class="zip-actions">
                  <RButton
                    size="sm"
                    variant="primary"
                    :disabled="downloadingReleaseId === detail.release.id"
                    @click="downloadReleaseZip(detail.release)"
                  >
                    {{
                      downloadingReleaseId === detail.release.id
                        ? 'DOWNLOADING...'
                        : `下载 ${detail.release.zipFileName}`
                    }}
                  </RButton>
                </div>
              </div>
            </div>

            <div class="detail-card">
              <div class="mono col-label spaced-bottom">变更明细（保留每项最后修改人）</div>
              <ReleaseChangesPanel
                :changes="detail.release.changes"
                :config-changes="detail.release.configChanges"
                :breaking-changes="detail.release.breakingChanges"
                show-breaking
              />
            </div>

            <div class="detail-card icons-card">
              <div class="icons-toolbar">
                <div>
                  <div class="mono col-label">版本内图标（{{ detail.iconsTotal }} 枚）</div>
                  <p class="field-hint">
                    支持按英文标识、显示名称、搜索关键词与 Unicode 查找；字体图标提供 Class / Unicode
                    引用，仅 SVG 图标仅提供 SVG 引用。
                  </p>
                </div>
                <div class="icon-search-row">
                  <input
                    v-model="iconQuery"
                    class="icon-search"
                    placeholder="标识 / 名称 / 关键词 / Unicode"
                    aria-label="搜索版本内图标"
                  />
                  <RButton v-if="iconQuery" size="sm" @click="clearIconSearch">清空</RButton>
                </div>
              </div>

              <div class="selection-toolbar">
                <span class="mono sel-count">已选 {{ selectedIconCount }} / {{ detail.iconsTotal }} 枚</span>
                <RButton size="sm" :disabled="detail.icons.length === 0" @click="selectCurrentPage">
                  选中本页
                </RButton>
                <RButton size="sm" :disabled="detail.iconsTotal === 0" @click="selectAllSearchResults">
                  全选当前搜索结果 ({{ detail.iconsTotal }})
                </RButton>
                <RButton size="sm" :disabled="selectedIconCount === 0" @click="resetIconSelection">
                  清空选择
                </RButton>
                <RButton
                  size="sm"
                  variant="primary"
                  :disabled="selectedIconCount === 0"
                  @click="openExport"
                >
                  下载所选 SVG ZIP
                </RButton>
                <span class="mono sel-mode">
                  {{
                    selectionMode === 'complement'
                      ? `跨分页全选 · 排除 ${excludedIds.length} 枚`
                      : '当前按图标精确选择'
                  }}
                </span>
              </div>

              <div v-if="detailLoading" class="mono loading-line icon-loading">
                LOADING RELEASE ICONS...
              </div>
              <div v-else-if="detail.icons.length === 0" class="matrix-empty">
                <div class="mono empty-kicker">NO MATCHING RELEASE ICONS</div>
                <p class="field-hint">
                  {{
                    appliedQuery
                      ? `版本 ${detail.release.version} 中没有匹配「${appliedQuery}」的图标。`
                      : '该版本没有图标。'
                  }}
                </p>
                <RButton v-if="appliedQuery" size="sm" @click="clearIconSearch">清空搜索</RButton>
              </div>
              <div v-else class="icon-grid">
                <article
                  v-for="icon in detail.icons"
                  :key="icon.id"
                  class="icon-cell"
                  :class="{ selected: isIconSelected(icon.id) }"
                >
                  <div class="icon-cell-head">
                    <label class="icon-check">
                      <input
                        type="checkbox"
                        :checked="isIconSelected(icon.id)"
                        :aria-label="`选择图标 ${icon.displayName || icon.slug}`"
                        @change="toggleIconSelection(icon.id)"
                      />
                      <span class="mono">
                        {{ icon.mode === 'font' ? (icon.unicodeLabel ?? 'SVG') : 'SVG ONLY' }}
                      </span>
                    </label>
                    <RTag :variant="icon.mode === 'font' ? 'blue' : 'default'">
                      {{ icon.mode === 'font' ? '字体' : '仅 SVG' }}
                    </RTag>
                  </div>
                  <div class="icon-stage">
                    <div class="icon-glyph">
                      <SvgGlyph
                        :svg="glyphFor(icon).svg"
                        :preserve-color="glyphFor(icon).preserveColor"
                      />
                    </div>
                  </div>
                  <div class="icon-name-row">
                    <strong class="icon-name">{{ icon.displayName || icon.slug }}</strong>
                    <span class="mono icon-slug">{{ icon.slug }}</span>
                  </div>
                  <div class="icon-meta mono">
                    <span v-if="icon.groupName">分组：{{ icon.groupName }}</span>
                    <span>最后修改：{{ icon.lastModifiedByName ?? '未知' }} · {{ formatDateTime(icon.lastModifiedAt) }}</span>
                    <span v-if="icon.keywords.length > 0">关键词：{{ icon.keywords.join('、') }}</span>
                  </div>
                  <div class="ref-block">
                    <template v-if="refsFor(icon).isFont">
                      <div class="ref-row">
                        <code class="mono ref-code">{{ refsFor(icon).html }}</code>
                        <RButton size="sm" @click="copyText(refsFor(icon).html ?? '', ' HTML Class 引用')">
                          复制 Class
                        </RButton>
                      </div>
                      <div class="ref-row">
                        <code class="mono ref-code">{{ refsFor(icon).unicodeLabel }}</code>
                        <RButton
                          size="sm"
                          @click="copyText(refsFor(icon).unicodeLabel ?? '', ' Unicode 引用')"
                        >
                          复制 Unicode
                        </RButton>
                      </div>
                    </template>
                    <template v-else>
                      <div class="ref-row">
                        <code class="mono ref-code">{{ refsFor(icon).svgPath }}</code>
                        <RButton
                          size="sm"
                          @click="copyText(refsFor(icon).svgPath ?? '', ' SVG 引用路径')"
                        >
                          复制 SVG 路径
                        </RButton>
                      </div>
                      <span class="field-hint">仅 SVG 图标不提供字体 Class 与 Unicode 引用。</span>
                    </template>
                  </div>
                </article>
              </div>

              <div v-if="detail.iconsTotalPages > 1" class="pagination">
                <RButton
                  size="sm"
                  :disabled="detail.iconsPage <= 1 || detailLoading"
                  @click="goToIconsPage(detail.iconsPage - 1)"
                >
                  ← 上一页
                </RButton>
                <span class="mono pagination-info">
                  第 {{ detail.iconsPage }} / {{ detail.iconsTotalPages }} 页 · 共
                  {{ detail.iconsTotal }} 枚
                </span>
                <RButton
                  size="sm"
                  :disabled="detail.iconsPage >= detail.iconsTotalPages || detailLoading"
                  @click="goToIconsPage(detail.iconsPage + 1)"
                >
                  下一页 →
                </RButton>
              </div>
            </div>
          </template>
        </section>
      </template>
    </template>

    <PublishWizardModal
      v-if="project"
      :open="publishOpen"
      :project-id="project.id"
      :project="project"
      @close="publishOpen = false"
      @published="onPublished"
    />

    <RModal :open="exportOpen" title="下载版本 SVG" size="sm" @close="requestExportClose">
      <div class="modal-form">
        <div class="export-note">
          <div class="mono col-label">RELEASE SVG EXPORT · R09 / R25</div>
          <p class="confirm-text">
            将从版本 <span class="mono">{{ detail?.release.version }}</span> 打包下载
            {{ selectedIconCount }} 枚图标，并附带 THIRD_PARTY_LICENSES.txt；不修改已发布版本包与当前草稿。
          </p>
        </div>
        <div class="field">
          <label class="field-label" for="release-export-variant">图形版本</label>
          <select
            id="release-export-variant"
            v-model="exportVariant"
            class="select"
            :disabled="exporting"
          >
            <option value="adjusted">调整后 SVG（默认，应用该版本已保存的图形调整）</option>
            <option value="original">原始 SVG（不应用图形调整）</option>
          </select>
          <span v-if="exportVariant === 'adjusted'" class="field-hint">
            文件名为 svg/&lt;slug&gt;-&lt;version&gt;.svg，保留原色与渐变。
          </span>
          <span v-else class="field-hint">
            文件名为 svg/&lt;slug&gt;-&lt;version&gt;-original.svg，不应用图形调整。
          </span>
        </div>
        <p v-if="selectionMode === 'complement'" class="field-hint">
          当前为跨分页全选搜索结果模式：版本内 {{ detail?.iconsTotal ?? 0 }} 枚匹配结果，排除
          {{ excludedIds.length }} 枚。
        </p>
        <div v-if="exportError" class="form-error" role="alert">{{ exportError }}</div>
      </div>
      <template #footer>
        <RButton :disabled="exporting" @click="requestExportClose">取消</RButton>
        <RButton
          variant="primary"
          :disabled="exporting || selectedIconCount === 0"
          @click="confirmExport"
        >
          {{ exporting ? 'PACKING...' : `下载 ${selectedIconCount} 枚 SVG ZIP` }}
        </RButton>
      </template>
    </RModal>
  </div>
</template>

<style scoped>
.versions-page {
  max-width: 1280px;
}

.loading-line {
  font-size: 12px;
  color: var(--ink-3);
}

.entry-hint {
  margin-bottom: 16px;
}

.error-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.box-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.empty-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 20px;
  text-align: center;
}

.empty-kicker {
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.empty-title {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.entry-list {
  border-top: 1px solid var(--line);
}

.entry-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 16px 0;
  border-bottom: 1px solid var(--line);
}

.entry-main {
  display: flex;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
  min-width: 0;
}

.entry-index {
  font-size: 12px;
  color: var(--ink-3);
}

.entry-title {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.entry-slug {
  font-size: 11.5px;
  color: var(--ink-3);
}

.entry-side {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.entry-meta {
  font-size: 11px;
  color: var(--ink-3);
}

.page-meta {
  margin-top: 8px;
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.03em;
}

.head-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.status-banner {
  border: 1px solid var(--line);
  border-left: 4px solid var(--klein);
  background: var(--bg-3);
  padding: 10px 12px;
  margin-bottom: 16px;
  font-size: 11px;
  color: var(--ink-2);
  line-height: 1.5;
}

.status-banner.archived {
  border-left-color: var(--warn);
}

.status-banner.publishing {
  border-left-color: var(--klein);
}

.release-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 24px;
}

.release-card {
  border: 1px solid var(--line);
  border-left: 4px solid transparent;
  background: var(--bg-2);
  transition: border-color 0.12s var(--ease);
}

.release-card.selected {
  border-color: var(--line-strong);
  border-left-color: var(--klein);
}

.release-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 14px;
  border-bottom: 1px solid var(--line);
}

.release-select {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  text-align: left;
  padding: 0;
}

.release-version {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.release-card.selected .release-version {
  color: var(--klein);
}

.selected-mark {
  font-size: 10.5px;
  color: var(--klein);
}

.release-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.release-meta {
  font-size: 10.5px;
  color: var(--ink-3);
}

.release-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0;
}

.release-col {
  padding: 12px 14px;
  min-width: 0;
}

.release-col:first-child {
  border-right: 1px solid var(--line);
}

.col-label {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
  margin-bottom: 6px;
}

.col-label.spaced {
  margin-top: 14px;
}

.col-label.spaced-bottom {
  margin-bottom: 10px;
}

.notes-text {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.notes-text.muted {
  color: var(--ink-3);
}

.summary-text {
  font-size: 12px;
  color: var(--ink-2);
  line-height: 1.6;
}

.detail-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.detail-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.detail-kicker {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
  margin-bottom: 4px;
}

.detail-title {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.detail-meta {
  font-size: 10.5px;
  color: var(--ink-3);
}

.detail-grid {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 14px;
}

.detail-card {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.stat-tags {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.zip-tree {
  margin: 0;
  white-space: pre;
  overflow-x: auto;
}

.zip-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.icons-card {
  gap: 12px;
}

.icons-toolbar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.icon-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.icon-search {
  border: none;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
  padding: 4px 0;
  width: 240px;
  max-width: 100%;
  font-size: 12.5px;
}

.icon-search:focus {
  border-bottom-color: var(--klein);
}

.selection-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid var(--line);
  background: var(--bg);
}

.sel-count {
  font-size: 11px;
  color: var(--ink-2);
  margin-right: 4px;
}

.sel-mode {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--ink-3);
}

.icon-loading {
  padding: 20px 0 8px;
}

.matrix-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  color: var(--ink-2);
  padding: 28px 12px;
}

.icon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.icon-cell {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--bg-2);
  min-width: 0;
}

.icon-cell.selected {
  box-shadow: inset 0 0 0 2px var(--klein);
}

.icon-cell-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.icon-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 10.5px;
  color: var(--ink-2);
  cursor: pointer;
}

.icon-check input {
  accent-color: var(--klein);
}

.icon-stage {
  height: 78px;
  border: 1px solid var(--line);
  background: var(--bg);
  display: grid;
  place-items: center;
  background-image: linear-gradient(to right, var(--line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--line) 1px, transparent 1px);
  background-size: 20px 20px;
}

.icon-glyph {
  width: 44px;
  height: 44px;
  color: var(--ink);
}

.icon-name-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.icon-name {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.icon-slug {
  font-size: 10.5px;
  color: var(--ink-3);
}

.icon-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10px;
  color: var(--ink-3);
  line-height: 1.45;
}

.ref-block {
  border-top: 1px solid var(--line);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ref-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ref-code {
  background: #0b0b0c;
  color: #f4f4f1;
  padding: 5px 8px;
  font-size: 10.5px;
  overflow-x: auto;
  white-space: nowrap;
  min-width: 0;
  flex: 1;
}

.pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 12px 0 2px;
  flex-wrap: wrap;
}

.pagination-info {
  font-size: 11px;
  color: var(--ink-3);
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.export-note {
  border: 1px solid var(--line);
  border-left: 4px solid var(--klein);
  background: var(--bg-2);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
}

.confirm-text {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
}

@media (max-width: 960px) {
  .detail-grid,
  .release-grid {
    grid-template-columns: 1fr;
  }

  .release-col:first-child {
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
}

@media (max-width: 640px) {
  .icon-search {
    width: 100%;
  }

  .sel-mode {
    margin-left: 0;
  }
}
</style>
