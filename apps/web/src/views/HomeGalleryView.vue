<script setup lang="ts">
import type { ProjectPreviewIcon, ProjectSummary } from '@rinova/shared';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';
import RButton from '../components/base/RButton.vue';
import RTag from '../components/base/RTag.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import { useRuntimeStore } from '../stores/runtime';
import { useToastStore } from '../stores/toast';
import { saveBlob } from '../utils/download';
import { toFriendlyErrorMessage } from '../utils/error-messages';
import { formatDate, formatVersionLabel } from '../utils/format';

type StatusFilter = 'all' | 'active' | 'archived';

interface HeroProjection {
  project: ProjectSummary;
  icon: ProjectPreviewIcon;
}

const router = useRouter();
const runtime = useRuntimeStore();
const toast = useToastStore();

const allProjects = ref<ProjectSummary[]>([]);
const loading = ref(false);
const loadError = ref('');
const statusFilter = ref<StatusFilter>('all');
const search = ref('');
const downloadingId = ref<string | null>(null);
const hoveredProjection = ref<HeroProjection | null>(null);

const publishedProjects = computed(() =>
  allProjects.value.filter((project) => project.releaseCount > 0),
);

const filteredProjects = computed(() => {
  const q = search.value.trim().toLowerCase();
  return publishedProjects.value.filter((project) => {
    if (statusFilter.value === 'active' && project.status !== 'active') {
      return false;
    }
    if (statusFilter.value === 'archived' && project.status !== 'archived') {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      project.name.toLowerCase().includes(q) ||
      project.slug.toLowerCase().includes(q) ||
      (project.description ?? '').toLowerCase().includes(q)
    );
  });
});

const totalIcons = computed(() =>
  publishedProjects.value.reduce((sum, project) => sum + project.iconCount, 0),
);

const activeCount = computed(
  () => publishedProjects.value.filter((project) => project.status === 'active').length,
);

const archivedCount = computed(
  () => publishedProjects.value.filter((project) => project.status === 'archived').length,
);

const defaultProjection = computed<HeroProjection | null>(() => {
  for (const project of publishedProjects.value) {
    const firstIcon = project.previewIcons?.[0];
    if (firstIcon) {
      return { project, icon: firstIcon };
    }
  }
  return null;
});

const activeProjection = computed(() => hoveredProjection.value ?? defaultProjection.value);

async function loadProjects(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const response = await projectsApi.list('');
    allProjects.value = response.projects;
  } catch (error) {
    loadError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '加载图标库失败')
        : '加载图标库失败';
  } finally {
    loading.value = false;
  }
}

function openUsage(projectId: string): void {
  void router.push(`/use/${projectId}`);
}

function resetFilters(): void {
  statusFilter.value = 'all';
  search.value = '';
}

function versionLabel(project: ProjectSummary): string {
  return project.latestReleaseVersion
    ? formatVersionLabel(project.latestReleaseVersion)
    : `已发 ${project.releaseCount} 版`;
}

function formatShortDate(value: number | null | undefined): string {
  if (!value) {
    return '—';
  }
  return formatDate(value);
}

function padPreviewIcons(icons: ProjectPreviewIcon[] | undefined): Array<ProjectPreviewIcon | null> {
  const result: Array<ProjectPreviewIcon | null> = [];
  const source = icons ?? [];
  for (let index = 0; index < 12; index += 1) {
    result.push(source[index] ?? null);
  }
  return result;
}

async function downloadLatestZip(project: ProjectSummary): Promise<void> {
  if (!project.latestReleaseId) {
    return;
  }
  downloadingId.value = project.id;
  try {
    const result = await projectsApi.downloadReleaseZip(project.id, project.latestReleaseId);
    saveBlob(
      result.blob,
      result.filename ?? `${project.slug}-${project.latestReleaseVersion ?? 'latest'}.zip`,
    );
    toast.show(`已开始下载「${project.name}」${versionLabel(project)} ZIP`);
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '下载版本包失败')
        : '下载版本包失败',
      'danger',
    );
  } finally {
    downloadingId.value = null;
  }
}

onMounted(() => {
  void loadProjects();
});
</script>

<template>
  <div class="home-page">
    <!-- Hero: 1.42fr : 1fr -->
    <section class="hero">
      <div class="hero-left">
        <div>
          <div class="eyebrow">已发布图标库广场</div>
          <h1 class="hero-h1">团队统一<br />图标交付库<span class="hero-dot">.</span></h1>
          <p class="hero-desc">
            集中陈列团队所有已发布正式版本的图标资产。点击任意卡片进入纯净使用页，快速检索字形、复制引用代码或下载离线版本包。
          </p>
        </div>

        <div class="hero-kpis">
          <div class="kpi-cell">
            <div class="kpi-num mono">{{ publishedProjects.length }}</div>
            <div class="kpi-label">已发布图标库</div>
          </div>
          <div class="kpi-cell">
            <div class="kpi-num mono">{{ totalIcons }}</div>
            <div class="kpi-label">已交付字形总数</div>
          </div>
          <div class="kpi-cell">
            <div class="kpi-num mono">4</div>
            <div class="kpi-label">格式 WOFF2/WOFF/TTF/SVG</div>
          </div>
          <div class="kpi-cell">
            <div class="kpi-num mono" :class="runtime.offlineMode ? 'text-warn' : 'text-mint'">
              {{ runtime.offlineMode ? '离线' : '就绪' }}
            </div>
            <div class="kpi-label">{{ runtime.offlineMode ? '内网离线运行中' : '离线编译就绪态' }}</div>
          </div>
        </div>
      </div>

      <div class="hero-right">
        <div class="draft-head">
          <span class="mono draft-kicker">24×24 光学制图检视台</span>
          <span class="mono draft-tip">悬停下方缩略字形联动</span>
        </div>

        <div v-if="activeProjection" class="draft-body">
          <div class="draft-frame">
            <span class="guide-circle" aria-hidden="true"></span>
            <span class="guide-square" aria-hidden="true"></span>
            <span class="guide-h" aria-hidden="true"></span>
            <span class="guide-v" aria-hidden="true"></span>
            <div class="draft-glyph">
              <SvgGlyph
                :svg="activeProjection.icon.svg"
                :preserve-color="activeProjection.icon.preserveColor"
              />
            </div>
          </div>

          <div class="draft-info">
            <div class="draft-project mono">{{ activeProjection.project.name }}</div>
            <div class="draft-name">{{ activeProjection.icon.displayName }}</div>
            <div class="draft-class mono">
              .{{ activeProjection.project.fontConfig.prefix }}{{ activeProjection.icon.slug }}
            </div>
            <div class="draft-btn-preview">
              <span class="preview-label">组件实景比例</span>
              <span class="preview-primary-btn">
                <span class="preview-btn-icon">
                  <SvgGlyph
                    :svg="activeProjection.icon.svg"
                    :preserve-color="activeProjection.icon.preserveColor"
                  />
                </span>
                <span>{{ activeProjection.icon.displayName }}</span>
              </span>
            </div>
          </div>
        </div>

        <div v-else class="draft-empty">
          <span class="mono">发布首个版本后，图标将在此处投射检视</span>
        </div>
      </div>
    </section>

    <!-- Sticky Filter Bar -->
    <div class="gallery-bar">
      <div class="seg-filter" role="tablist" aria-label="状态筛选">
        <button
          type="button"
          role="tab"
          :aria-selected="statusFilter === 'all'"
          class="seg-btn"
          :class="{ active: statusFilter === 'all' }"
          @click="statusFilter = 'all'"
        >
          全部已发布 <span class="mono">({{ publishedProjects.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="statusFilter === 'active'"
          class="seg-btn"
          :class="{ active: statusFilter === 'active' }"
          @click="statusFilter = 'active'"
        >
          活跃维护 <span class="mono">({{ activeCount }})</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="statusFilter === 'archived'"
          class="seg-btn"
          :class="{ active: statusFilter === 'archived' }"
          @click="statusFilter = 'archived'"
        >
          已归档历史库 <span class="mono">({{ archivedCount }})</span>
        </button>
      </div>

      <div class="gallery-actions">
        <input
          v-model="search"
          type="search"
          class="input search-input"
          placeholder="搜索项目名称、标识或简介…"
          aria-label="搜索已发布项目"
        />
        <RButton @click="router.push('/projects')">管理项目 →</RButton>
      </div>
    </div>

    <!-- Error -->
    <div v-if="loadError" class="state-box">
      <p class="form-error">{{ loadError }}</p>
      <RButton @click="loadProjects">重试</RButton>
    </div>

    <!-- Loading -->
    <div v-else-if="loading" class="state-box">
      <span class="mono" style="color: var(--ink-3)">加载中…</span>
    </div>

    <!-- Empty (No published projects) -->
    <div v-else-if="publishedProjects.length === 0" class="state-box empty-box">
      <div class="eyebrow">暂无已发布图标库</div>
      <h2 class="empty-title">发布首个版本后，项目将自动上架首页广场</h2>
      <p class="empty-desc">
        未发布过的草稿项目仅在「项目管理」中维护，不会出现在首页。前往项目管理新建项目或发布已有草稿即可在此集中展示。
      </p>
      <RButton variant="primary" @click="router.push('/projects')">前往项目管理新建或发布</RButton>
    </div>

    <!-- Empty Search -->
    <div v-else-if="filteredProjects.length === 0" class="state-box empty-box">
      <p class="empty-desc">没有匹配当前筛选条件的已发布图标库</p>
      <RButton @click="resetFilters">恢复显示全部</RButton>
    </div>

    <!-- 3-Column Specimen Card Wall -->
    <section v-else class="lib-grid" aria-label="已发布图标库列表">
      <article
        v-for="(project, idx) in filteredProjects"
        :key="project.id"
        class="lib-card"
        @click="openUsage(project.id)"
      >
        <span class="card-top-bar" aria-hidden="true"></span>

        <div class="lc-head">
          <span class="mono lc-idx">{{ String(idx + 1).padStart(2, '0') }}</span>
          <span class="mono lc-slug">{{ project.slug }}</span>
        </div>

        <div class="lc-title-row">
          <h2 class="lc-title">{{ project.name }}</h2>
          <div class="lc-badges">
            <RTag variant="blue">{{ versionLabel(project) }}</RTag>
            <RTag v-if="project.status === 'archived'" variant="amber">已归档</RTag>
          </div>
        </div>

        <p class="lc-desc">
          {{ project.description || '团队共享维护的正式图标字体库，点击进入查看与下载。' }}
        </p>

        <div class="lc-matrix">
          <div
            v-for="(icon, cellIdx) in padPreviewIcons(project.previewIcons)"
            :key="icon ? `${project.id}-${icon.slug}` : `${project.id}-empty-${cellIdx}`"
            class="lc-cell"
            :class="{ empty: !icon }"
            :title="icon ? `${icon.displayName} (${icon.slug})` : ''"
            @mouseenter="icon && (hoveredProjection = { project, icon })"
          >
            <span v-if="icon" class="lc-glyph">
              <SvgGlyph :svg="icon.svg" :preserve-color="icon.preserveColor" />
            </span>
          </div>
        </div>

        <div class="lc-mid">
          <div class="lc-tags">
            <RTag>{{ project.iconCount }} 枚图标</RTag>
            <RTag v-for="fmt in project.fontConfig.formats.slice(0, 3)" :key="fmt">
              {{ fmt.toUpperCase() }}
            </RTag>
          </div>
          <RButton
            size="sm"
            :disabled="!project.latestReleaseId || downloadingId === project.id"
            @click.stop="downloadLatestZip(project)"
          >
            {{ downloadingId === project.id ? '下载中…' : '下载 ZIP ↓' }}
          </RButton>
        </div>

        <div class="lc-foot">
          <div class="lc-creator">
            <span class="creator-dot" aria-hidden="true"></span>
            <span>{{ project.creatorName || '团队成员' }}</span>
          </div>
          <div class="mono lc-meta">
            {{ project.releaseCount }} 次发布 · {{ formatShortDate(project.latestReleasePublishedAt ?? project.updatedAt) }}
          </div>
        </div>
      </article>
    </section>
  </div>
</template>

<style scoped>
.home-page {
  min-height: calc(100vh - 58px);
  display: flex;
  flex-direction: column;
}

.hero {
  display: grid;
  grid-template-columns: 1.42fr 1fr;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.hero-left {
  padding: 40px 36px 0;
  border-right: 1px solid var(--line);
  background-color: var(--bg);
  background-image: radial-gradient(var(--dot-color) 1.25px, transparent 1.25px);
  background-size: 24px 24px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 32px;
}

.hero-h1 {
  font-size: clamp(36px, 4.1vw, 54px);
  font-weight: 700;
  line-height: 1.04;
  letter-spacing: -0.04em;
  color: var(--ink);
}

.hero-dot {
  color: var(--accent);
}

.hero-desc {
  margin-top: 14px;
  max-width: 520px;
  font-size: 13px;
  line-height: 1.65;
  color: var(--ink-2);
}

.hero-kpis {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  margin: 0 -36px;
  border-top: 1px solid var(--line);
  background: var(--bg);
}

.kpi-cell {
  padding: 16px 20px;
  border-right: 1px solid var(--line);
}

.kpi-cell:last-child {
  border-right: none;
}

.kpi-num {
  font-size: 22px;
  font-weight: 700;
  color: var(--ink);
  line-height: 1.1;
}

.kpi-label {
  margin-top: 4px;
  font-size: 11px;
  color: var(--ink-3);
}

.text-mint {
  color: var(--mint);
}

.text-warn {
  color: var(--warn);
}

.hero-right {
  background: var(--bg-vellum);
  padding: 28px 32px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 18px;
}

.draft-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.draft-kicker {
  font-size: 10.5px;
  font-weight: 700;
  color: var(--accent);
  letter-spacing: 0.06em;
}

.draft-tip {
  font-size: 10.5px;
  color: var(--ink-3);
}

.draft-body {
  display: flex;
  align-items: center;
  gap: 24px;
  flex: 1;
}

.draft-frame {
  width: 156px;
  height: 156px;
  flex-shrink: 0;
  background-color: var(--bg);
  background-image:
    linear-gradient(to right, rgba(var(--accent-rgb), 0.1) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(var(--accent-rgb), 0.1) 1px, transparent 1px);
  background-size: 22px 22px;
  border: 1px solid var(--line-strong);
  position: relative;
  display: grid;
  place-items: center;
}

.guide-circle {
  position: absolute;
  inset: 18px;
  border-radius: 50%;
  border: 1px dashed rgba(var(--accent-rgb), 0.35);
  pointer-events: none;
}

.guide-square {
  position: absolute;
  inset: 24px;
  border: 1px solid rgba(var(--accent-rgb), 0.22);
  pointer-events: none;
}

.guide-h {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: rgba(var(--accent-rgb), 0.22);
  pointer-events: none;
}

.guide-v {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  background: rgba(var(--accent-rgb), 0.22);
  pointer-events: none;
}

.draft-glyph {
  width: 80px;
  height: 80px;
  color: var(--ink);
  position: relative;
  z-index: 1;
}

.draft-info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.draft-project {
  font-size: 11px;
  color: var(--ink-3);
}

.draft-name {
  font-size: 22px;
  font-weight: 700;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.draft-class {
  font-size: 12px;
  color: var(--code-ink);
  background: var(--code-bg);
  border: 1px solid var(--line);
  padding: 4px 8px;
  display: inline-block;
  align-self: flex-start;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.draft-btn-preview {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preview-label {
  font-size: 10.5px;
  color: var(--ink-3);
}

.preview-primary-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  background: var(--accent);
  color: #ffffff;
  padding: 7px 14px;
  font-size: 12px;
  font-weight: 500;
  align-self: flex-start;
}

.preview-btn-icon {
  width: 14px;
  height: 14px;
  display: inline-flex;
}

.draft-empty {
  flex: 1;
  display: grid;
  place-items: center;
  border: 1px dashed var(--line-strong);
  color: var(--ink-3);
  font-size: 12px;
  padding: 32px;
  text-align: center;
}

/* Sticky filter bar */
.gallery-bar {
  position: sticky;
  top: 58px;
  z-index: 30;
  background: var(--bg);
  border-bottom: 1px solid var(--line);
  padding: 12px 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.gallery-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.search-input {
  width: 260px;
}

/* 3-Column Card Wall */
.lib-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  background: var(--bg);
}

.lib-card {
  position: relative;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 22px 24px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  cursor: pointer;
  background: var(--bg);
  transition: background 0.16s var(--ease);
}

.lib-card:hover {
  background: var(--bg-subtle);
}

.card-top-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  background: linear-gradient(90deg, var(--accent), var(--grad-end));
  opacity: 0;
  transition: opacity 0.18s var(--ease);
}

.lib-card:hover .card-top-bar {
  opacity: 1;
}

.lc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
}

.lc-idx {
  color: var(--accent);
  font-weight: 700;
}

.lc-slug {
  color: var(--ink-3);
}

.lc-title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.lc-title {
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: var(--ink);
  line-height: 1.2;
}

.lc-badges {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.lc-desc {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.55;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 38px;
}

.lc-matrix {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
  background: var(--bg);
}

.lc-cell {
  aspect-ratio: 1;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  display: grid;
  place-items: center;
  color: var(--ink);
  transition: all 0.12s var(--ease);
}

.lc-cell:not(.empty):hover {
  background: var(--accent-soft);
  color: var(--accent);
}

.lc-glyph {
  width: 20px;
  height: 20px;
  display: inline-flex;
}

.lc-mid {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.lc-tags {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.lc-foot {
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--ink-3);
}

.lc-creator {
  display: flex;
  align-items: center;
  gap: 6px;
}

.creator-dot {
  width: 8px;
  height: 8px;
  background: var(--accent);
  display: inline-block;
}

.state-box {
  padding: 56px 28px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  text-align: center;
}

.empty-box {
  max-width: 520px;
  margin: 48px auto;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

.empty-title {
  font-size: 20px;
  font-weight: 700;
}

.empty-desc {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.6;
}

@media (max-width: 1140px) {
  .lib-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 1024px) {
  .hero {
    grid-template-columns: 1fr;
  }

  .hero-left {
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
}

@media (max-width: 720px) {
  .lib-grid {
    grid-template-columns: 1fr;
  }

  .hero-kpis {
    grid-template-columns: repeat(2, 1fr);
  }

  .gallery-bar {
    padding: 12px 16px;
  }

  .search-input {
    width: 100%;
  }
}
</style>
