<script setup lang="ts">
import type { HomeGalleryIconPreview, HomeGalleryProjectItem, HomeGalleryResponse } from '@rinova/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { projectsApi } from '../api/projects';
import AppIcon from '../components/base/AppIcon.vue';
import HomeBrandStage from '../components/home/HomeBrandStage.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import { useSlidingTabBar } from '../composables/useSlidingTabBar';
import { useToastStore } from '../stores/toast';
import { saveBlob } from '../utils/download';
import { formatErrorMessage } from '../utils/error-messages';
import { formatVersionLabel } from '../utils/format';

type StatusFilter = 'all' | 'active' | 'archived';

const router = useRouter();
const toast = useToastStore();

const gallery = ref<HomeGalleryResponse>({
  projects: [],
  stats: {
    publishedProjectCount: 0,
    activeProjectCount: 0,
    archivedProjectCount: 0,
    totalPublishedIcons: 0,
  },
});

const loading = ref(false);
const loadError = ref('');
const statusFilter = ref<StatusFilter>('all');
const search = ref('');
const downloadingId = ref<string | null>(null);
const filterTabsRef = ref<HTMLElement | null>(null);

const { indicatorStyle } = useSlidingTabBar(filterTabsRef, statusFilter);

let debounceTimer: number | null = null;

async function fetchGallery(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    gallery.value = await projectsApi.homeGallery({
      q: search.value.trim() || undefined,
      status: statusFilter.value,
    });
  } catch (error) {
    loadError.value = formatErrorMessage(error, '加载已发布图标库失败');
  } finally {
    loading.value = false;
  }
}

watch(statusFilter, () => {
  void fetchGallery();
});

watch(search, () => {
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer);
  }
  debounceTimer = window.setTimeout(() => {
    void fetchGallery();
  }, 180);
});

const hasQuery = computed(() => search.value.trim().length > 0);

function cardThumbnails(project: HomeGalleryProjectItem): HomeGalleryIconPreview[] {
  if (hasQuery.value && project.matchedIcons.length > 0) {
    return project.matchedIcons.slice(0, 7);
  }
  return project.previewIcons.slice(0, 7);
}

function formatCardIndex(idx: number): string {
  return String(idx + 1).padStart(2, '0');
}

function openLibrary(project: HomeGalleryProjectItem, iconSlug?: string): void {
  void router.push({
    path: `/use/${project.id}`,
    query: iconSlug ? { icon: iconSlug } : undefined,
  });
}

async function downloadLatestZip(project: HomeGalleryProjectItem, event: MouseEvent): Promise<void> {
  event.stopPropagation();
  if (!project.latestReleaseId) {
    return;
  }
  downloadingId.value = project.id;
  try {
    const { blob, filename } = await projectsApi.downloadReleaseZip(
      project.id,
      project.latestReleaseId,
    );
    saveBlob(blob, filename || `${project.slug}-${project.latestReleaseVersion}.zip`);
    toast.show(`已下载 ${project.name} ${formatVersionLabel(project.latestReleaseVersion)}`);
  } catch (error) {
    toast.show(formatErrorMessage(error, '下载版本包失败'), 'danger');
  } finally {
    downloadingId.value = null;
  }
}

function resetFilters(): void {
  statusFilter.value = 'all';
  search.value = '';
}

onMounted(() => {
  void fetchGallery();
});
</script>

<template>
  <div class="home-page">
    <!-- Hero: 1.4fr : 1fr flush architectural band with right-side 《聚焦成形》 brand stage -->
    <section class="home-hero">
      <div class="hero-copy">
        <div class="hero-copy-body">
          <div class="eyebrow">RINOVA　/　图标广场</div>
          <h1 class="hero-h1">团队图标交付库<span class="hero-dot">.</span></h1>
          <p class="hero-desc">
            仅展示已发布版本的图标资产，跨库检索图标名称、标识与 Unicode，点击任意图标直达检视并下载离线字体包。
          </p>
        </div>

        <div class="hero-stats">
          <div class="hero-stat">
            <strong class="mono">{{ gallery.stats.publishedProjectCount }}</strong>
            <span>已发布项目</span>
          </div>
          <div class="hero-stat">
            <strong class="mono">{{ gallery.stats.totalPublishedIcons }}</strong>
            <span>交付图标</span>
          </div>
          <div class="hero-stat">
            <strong class="mono">4</strong>
            <span>文件格式</span>
          </div>
        </div>
      </div>

      <div class="hero-stage-col">
        <HomeBrandStage />
      </div>
    </section>

    <!-- Sticky Search & Filter Bar -->
    <div class="catalog-bar">
      <div class="search-box catalog-search">
        <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
        <input
          v-model="search"
          type="text"
          class="input"
          placeholder="搜索项目名称、图标名称、标识或 Unicode..."
          data-testid="home-search-input"
        />
        <button
          v-if="search"
          type="button"
          class="search-box-clear"
          aria-label="清空搜索"
          @click="search = ''"
        >
          <AppIcon name="close" :size="13" />
        </button>
      </div>

      <div
        ref="filterTabsRef"
        class="subtabs has-slider catalog-tabs"
        role="tablist"
        aria-label="状态筛选"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="statusFilter === 'all'"
          class="subtab"
          :class="{ active: statusFilter === 'all' }"
          @click="statusFilter = 'all'"
        >
          全部 ({{ gallery.stats.publishedProjectCount }})
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="statusFilter === 'active'"
          class="subtab"
          :class="{ active: statusFilter === 'active' }"
          @click="statusFilter = 'active'"
        >
          使用中 ({{ gallery.stats.activeProjectCount }})
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="statusFilter === 'archived'"
          class="subtab"
          :class="{ active: statusFilter === 'archived' }"
          @click="statusFilter = 'archived'"
        >
          已归档 ({{ gallery.stats.archivedProjectCount }})
        </button>
        <span class="subtab-indicator" :style="indicatorStyle" aria-hidden="true" />
      </div>
    </div>

    <!-- Published Library Wall (14px clearance below filter bar) -->
    <section class="home-catalog">
      <div v-if="loadError" class="home-state-box">
        <div class="form-error" role="alert">{{ loadError }}</div>
        <button type="button" class="btn btn-blue" @click="fetchGallery">
          <AppIcon name="refresh" :size="14" />
          <span>重试加载</span>
        </button>
      </div>

      <div v-else-if="loading && gallery.projects.length === 0" class="home-state-box">
        <span class="field-hint">正在加载已发布图标库...</span>
      </div>

      <div v-else-if="gallery.projects.length === 0" class="home-state-box">
        <strong>{{ hasQuery || statusFilter !== 'all' ? '未找到匹配的图标库或图标' : '暂无已发布的图标库' }}</strong>
        <p class="field-hint">
          {{
            hasQuery || statusFilter !== 'all'
              ? '首页仅检索已发布版本中的正式图标（不包含草稿）。可尝试切换筛选或修改关键词。'
              : '前往项目管理创建项目并发布首个版本后，图标库会自动展示在此处。'
          }}
        </p>
        <div class="home-empty-actions">
          <button
            v-if="hasQuery || statusFilter !== 'all'"
            type="button"
            class="btn"
            @click="resetFilters"
          >
            恢复显示全部
          </button>
          <RouterLink class="btn btn-blue" to="/projects">前往项目管理</RouterLink>
        </div>
      </div>

      <div v-else class="library-wall" data-testid="home-library-wall">
        <article
          v-for="(project, idx) in gallery.projects"
          :key="project.id"
          class="library-card wave-surface"
          :data-project-slug="project.slug"
        >
          <button
            type="button"
            class="card-enter"
            :aria-label="`进入 ${project.name}`"
            @click="openLibrary(project)"
          />

          <div class="card-head">
            <div class="card-title-row">
              <span class="card-num mono">{{ formatCardIndex(idx) }}</span>
              <h2 class="card-name">{{ project.name }}</h2>
            </div>
            <span
              class="tag"
              :class="project.status === 'archived' ? 'tag-warn' : 'tag-accent'"
            >
              {{ project.status === 'archived' ? '已归档 · 只读' : '已发布' }}
            </span>
          </div>

          <p class="card-desc">{{ project.description || '团队共享图标字体与 SVG 标本库' }}</p>

          <!-- 7 representative / matched thumbnails jumping directly to icon inspector -->
          <div class="card-thumbs">
            <button
              v-for="icon in cardThumbnails(project)"
              :key="icon.id"
              type="button"
              class="thumb-tile"
              :title="`${icon.displayName} (${icon.slug}) — 点击直达该图标`"
              :aria-label="`查看 ${icon.displayName} (${icon.slug})`"
              @click.stop="openLibrary(project, icon.slug)"
            >
              <SvgGlyph
                class="thumb-glyph"
                :svg="icon.svg"
                :size="24"
                :preserve-color="icon.preserveColor"
              />
            </button>
            <div v-if="cardThumbnails(project).length === 0" class="thumb-empty">暂无预览图标</div>
          </div>

          <div class="card-foot">
            <div class="card-metrics mono">
              <span>{{ formatVersionLabel(project.latestReleaseVersion) }}</span>
              <span v-if="hasQuery && project.matchedIcons.length > 0" class="card-hits">
                命中 {{ project.matchedIcons.slice(0, 3).map((h) => h.slug).join(' · ') }}
                <template v-if="project.matchedIcons.length > 3">
                  +{{ project.matchedIcons.length - 3 }}
                </template>
              </span>
              <span v-else>{{ project.iconCount }} 枚图标</span>
            </div>

            <button
              type="button"
              class="btn btn-flat card-zip-btn"
              :disabled="downloadingId === project.id"
              :aria-label="`下载 ${project.name} 最新版本 ZIP`"
              @click="downloadLatestZip(project, $event)"
            >
              <AppIcon name="download" :size="14" />
              <span>{{ downloadingId === project.id ? '下载中...' : 'ZIP' }}</span>
            </button>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home-page {
  min-height: 100%;
  background: var(--bg);
}

.home-hero {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.hero-copy {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background-image: radial-gradient(var(--line) 0.75px, transparent 0.9px);
  background-size: 12px 12px;
}

.hero-copy-body {
  padding: 28px var(--pad) 22px;
}

.hero-h1 {
  font-size: clamp(32px, 3.8vw, 56px);
  font-weight: 800;
  letter-spacing: -0.04em;
  line-height: 1.06;
  color: var(--ink);
  margin: 0;
}

.hero-dot {
  color: var(--accent);
}

.hero-desc {
  margin-top: 12px;
  font-size: 14px;
  color: var(--ink-2);
  max-width: 560px;
  line-height: 1.6;
}

.hero-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border-top: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg) 82%, transparent);
}

.hero-stat {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 14px var(--pad);
  border-right: 1px solid var(--line);
}

.hero-stat:last-child {
  border-right: none;
}

.hero-stat strong {
  font-size: 26px;
  font-weight: 700;
  color: var(--ink);
  line-height: 1;
}

.hero-stat span {
  font-size: 12.5px;
  color: var(--ink-2);
}

.hero-stage-col {
  min-width: 0;
  display: flex;
}

/* Sticky Search & Filter Bar */
.catalog-bar {
  position: sticky;
  top: 0;
  z-index: 3;
  background: var(--bg);
  border-bottom: 1px solid var(--line);
  padding: 0 var(--pad);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}

.catalog-search {
  width: min(380px, 100%);
  padding: 6px 0;
}

.catalog-tabs {
  margin-bottom: 0;
  border-bottom: none;
  flex-shrink: 0;
}

/* 14px clearance below filter bar */
.home-catalog {
  padding: 14px var(--pad) 56px;
}

.home-state-box {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 44px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}

.home-empty-actions {
  display: flex;
  gap: 10px;
  margin-top: 6px;
}

/* 3-column continuous shared hairline card wall (no phantom border on empty tail slots) */
.library-wall {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.library-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  background: var(--bg);
  border: 1px solid var(--line);
  margin: -1px 0 0 -1px;
  cursor: pointer;
}

.card-enter {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: transparent;
  border: none;
  cursor: pointer;
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.card-title-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.card-num {
  font-size: 12px;
  color: var(--ink-3);
  flex-shrink: 0;
}

.card-name {
  font-size: 17px;
  font-weight: 700;
  color: var(--ink);
  letter-spacing: -0.02em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color 0.14s var(--ease);
}

.library-card:hover .card-name,
.library-card:focus-within .card-name {
  color: var(--accent);
}

.card-desc {
  font-size: 13px;
  color: var(--ink-2);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 39px;
}

.card-thumbs {
  position: relative;
  z-index: 2;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 2px;
}

.thumb-tile {
  aspect-ratio: 1 / 1;
  display: grid;
  place-items: center;
  background: var(--bg-subtle);
  color: var(--ink);
  transition: background 0.14s var(--ease), color 0.14s var(--ease), box-shadow 0.14s var(--ease);
}

.thumb-tile:hover,
.thumb-tile:focus-visible {
  background: var(--accent-soft);
  color: var(--accent);
  box-shadow: inset 0 -2px 0 var(--accent);
}

.thumb-glyph {
  transition: transform 0.18s var(--ease);
}

.thumb-tile:hover .thumb-glyph,
.thumb-tile:focus-visible .thumb-glyph {
  transform: translateY(-4px) scale(1.12);
}

.thumb-empty {
  grid-column: 1 / -1;
  padding: 12px;
  background: var(--bg-subtle);
  color: var(--ink-3);
  font-size: 12px;
  text-align: center;
}

.card-foot {
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.card-metrics {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--ink-2);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-hits {
  color: var(--accent);
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-zip-btn {
  position: relative;
  z-index: 2;
  flex-shrink: 0;
  padding: 0 10px;
}

@media (max-width: 1050px) {
  .library-wall {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 800px) {
  .home-hero {
    grid-template-columns: 1fr;
  }

  .hero-stats {
    grid-template-columns: repeat(3, 1fr);
  }

  .library-wall {
    grid-template-columns: 1fr;
  }

  .catalog-bar {
    padding-top: 8px;
  }

  .catalog-search {
    width: 100%;
  }
}
</style>
