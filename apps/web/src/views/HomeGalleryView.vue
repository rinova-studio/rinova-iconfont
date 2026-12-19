<script setup lang="ts">
import type { HomeGalleryProjectItem, HomeGalleryResponse } from '@rinova/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { projectsApi } from '../api/projects';
import AppIcon from '../components/base/AppIcon.vue';
import HomeBrandStage from '../components/home/HomeBrandStage.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import { useToastStore } from '../stores/toast';
import { saveBlob } from '../utils/download';
import { formatErrorMessage } from '../utils/error-messages';
import { formatDate, formatVersionLabel } from '../utils/format';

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
    <!-- Hero: 2-column architectural band with right-side 《聚焦成形》 brand stage (R33) -->
    <section class="home-hero">
      <div class="home-hero-inner">
        <div class="hero-copy">
          <div class="eyebrow">PUBLISHED SPECIMEN LIBRARY</div>
          <h1 class="hero-h1">团队图标库<span>标本目录</span></h1>
          <p class="hero-desc">
            统一浏览已发布版本中的全部图标资产，跨库检索图标名称、标识与 Unicode 码点，并一键下载锁版离线字体包。
          </p>

          <div class="hero-stats">
            <div class="hero-stat">
              <strong class="mono">{{ gallery.stats.publishedProjectCount }}</strong>
              <span>已发布库</span>
            </div>
            <div class="hero-stat">
              <strong class="mono">{{ gallery.stats.totalPublishedIcons }}</strong>
              <span>正式图标总数</span>
            </div>
            <div class="hero-stat">
              <strong class="mono">{{ gallery.stats.activeProjectCount }}</strong>
              <span>活跃维护中</span>
            </div>
          </div>
        </div>

        <div class="hero-stage-col">
          <HomeBrandStage />
        </div>
      </div>
    </section>

    <!-- Toolbar & Published Library Wall -->
    <section class="home-catalog">
      <div class="catalog-bar">
        <div class="subtabs catalog-tabs">
          <button
            type="button"
            class="subtab"
            :class="{ active: statusFilter === 'all' }"
            @click="statusFilter = 'all'"
          >
            全部 ({{ gallery.stats.publishedProjectCount }})
          </button>
          <button
            type="button"
            class="subtab"
            :class="{ active: statusFilter === 'active' }"
            @click="statusFilter = 'active'"
          >
            进行中 ({{ gallery.stats.activeProjectCount }})
          </button>
          <button
            type="button"
            class="subtab"
            :class="{ active: statusFilter === 'archived' }"
            @click="statusFilter = 'archived'"
          >
            已归档 ({{ gallery.stats.archivedProjectCount }})
          </button>
        </div>

        <div class="search-box catalog-search">
          <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
          <input
            v-model="search"
            type="text"
            class="input"
            placeholder="跨库搜索项目名、图标中文名、slug 或 Unicode..."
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
      </div>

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
            重置筛选
          </button>
          <RouterLink class="btn btn-blue" to="/projects">前往项目管理</RouterLink>
        </div>
      </div>

      <!-- 3-column continuous shared-border library wall (R21 / R24 / R34) -->
      <div v-else class="library-wall" data-testid="home-library-wall">
        <article
          v-for="project in gallery.projects"
          :key="project.id"
          class="library-card wave-surface"
          role="button"
          tabindex="0"
          :data-project-slug="project.slug"
          @click="openLibrary(project)"
          @keydown.enter.prevent="openLibrary(project)"
        >
          <div class="card-head">
            <div class="card-title-col">
              <h2 class="card-name">{{ project.name }}</h2>
              <span class="mono card-slug">{{ project.slug }}</span>
            </div>
            <div class="card-badges">
              <span class="tag tag-accent mono">{{ formatVersionLabel(project.latestReleaseVersion) }}</span>
              <span v-if="project.status === 'archived'" class="tag tag-warn">已归档</span>
            </div>
          </div>

          <p class="card-desc">{{ project.description || '团队共享图标字体与 SVG 标本库' }}</p>

          <!-- 7 representative / matched thumbnails jumping directly to icon inspector (R05 / R21) -->
          <div class="card-thumbs">
            <button
              v-for="icon in project.previewIcons.slice(0, 7)"
              :key="icon.id"
              type="button"
              class="thumb-tile"
              :title="`${icon.displayName} (${icon.slug}) — 点击直达该图标`"
              @click.stop="openLibrary(project, icon.slug)"
            >
              <SvgGlyph
                :svg="icon.svg"
                :size="20"
                :preserve-color="icon.preserveColor"
              />
            </button>
            <div v-if="project.previewIcons.length === 0" class="thumb-empty">暂无预览图标</div>
          </div>

          <div v-if="hasQuery && project.matchedIcons.length > 0" class="card-match-hint">
            <span class="mono">命中 {{ project.matchedIcons.length }} 枚图标：</span>
            <button
              v-for="hit in project.matchedIcons.slice(0, 3)"
              :key="hit.id"
              type="button"
              class="match-chip mono"
              @click.stop="openLibrary(project, hit.slug)"
            >
              {{ hit.slug }}
            </button>
          </div>

          <div class="card-foot">
            <div class="card-metrics mono">
              <span>{{ project.iconCount }} 图标</span>
              <span>·</span>
              <span>{{ formatDate(project.latestReleasePublishedAt) }}</span>
            </div>

            <button
              type="button"
              class="btn btn-sm"
              :disabled="downloadingId === project.id"
              @click="downloadLatestZip(project, $event)"
            >
              <AppIcon name="download" :size="13" />
              <span>{{ downloadingId === project.id ? '下载中...' : '下载 ZIP' }}</span>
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
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.home-hero-inner {
  max-width: 1360px;
  margin: 0 auto;
  padding: 28px 32px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(380px, 548px);
  gap: 28px;
  align-items: center;
}

.hero-h1 {
  font-size: clamp(28px, 3vw, 38px);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.12;
  color: var(--ink);
}

.hero-h1 span {
  color: var(--accent);
}

.hero-desc {
  margin-top: 10px;
  font-size: 13px;
  color: var(--ink-2);
  max-width: 520px;
  line-height: 1.65;
}

.hero-stats {
  margin-top: 18px;
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
}

.hero-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.hero-stat strong {
  font-size: 20px;
  font-weight: 700;
  color: var(--ink);
}

.hero-stat span {
  font-size: 11px;
  color: var(--ink-3);
}

.home-catalog {
  max-width: 1360px;
  margin: 0 auto;
  padding: 20px 32px 72px;
}

.catalog-bar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--line);
  margin-bottom: 14px; /* R21: 14px clean gap before cards */
}

.catalog-tabs {
  margin-bottom: -1px;
  border-bottom: none;
}

.catalog-search {
  width: 340px;
  max-width: 100%;
  margin-bottom: 8px;
}

.home-state-box {
  border: 1px solid var(--line);
  padding: 48px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
}

.home-empty-actions {
  display: flex;
  gap: 8px;
}

/* 3-col shared-border wall without dangling lines (R24) */
.library-wall {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.library-card {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background-color: var(--bg);
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  cursor: pointer;
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.card-title-col {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.card-name {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.015em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-slug {
  font-size: 11px;
  color: var(--ink-3);
}

.card-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.card-desc {
  font-size: 12.5px;
  color: var(--ink-2);
  min-height: 36px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-thumbs {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
  background: var(--bg-subtle);
}

.thumb-tile {
  height: 44px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ink);
  background: var(--bg);
  transition: background 0.12s, color 0.12s;
}

.thumb-tile:hover {
  background: var(--accent-soft);
  color: var(--accent);
}

.thumb-empty {
  grid-column: 1 / -1;
  padding: 12px;
  text-align: center;
  font-size: 11.5px;
  color: var(--ink-3);
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.card-match-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--ink-2);
}

.match-chip {
  padding: 2px 6px;
  border: 1px solid rgba(var(--accent-rgb), 0.35);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10.5px;
}

.match-chip:hover {
  background: var(--accent);
  color: #ffffff;
}

.card-foot {
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.card-metrics {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--ink-3);
}

@media (max-width: 1120px) {
  .home-hero-inner {
    grid-template-columns: 1fr;
  }

  .library-wall {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .home-hero-inner,
  .home-catalog {
    padding-left: 16px;
    padding-right: 16px;
  }

  .library-wall {
    grid-template-columns: 1fr;
  }

  .catalog-search {
    width: 100%;
  }
}
</style>
