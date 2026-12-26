<script setup lang="ts">
import type { HomeGalleryIconPreview, HomeGalleryProjectItem, HomeGalleryResponse } from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { projectsApi } from '../api/projects';
import AppIcon from '../components/base/AppIcon.vue';
import HomeBrandStage from '../components/home/HomeBrandStage.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import { useToastStore } from '../stores/toast';
import { saveBlob } from '../utils/download';
import { formatErrorMessage } from '../utils/error-messages';
import { formatVersionLabel } from '../utils/format';

type StatusFilter = 'all' | 'active' | 'archived';
type LayoutMode = 'grid' | 'list';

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
const layoutMode = ref<LayoutMode>('grid');
const search = ref('');
const downloadingId = ref<string | null>(null);
const heroSearchInput = ref<HTMLInputElement | null>(null);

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
    return project.matchedIcons.slice(0, 6);
  }
  return project.previewIcons.slice(0, 6);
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
    toast.show(`已下载 ${project.name} ${formatVersionLabel(project.latestReleaseVersion)}`, 'ok');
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

function onHeroSearchClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (!target || target === heroSearchInput.value || target.closest('.hero-search-clear')) {
    return;
  }
  heroSearchInput.value?.focus();
}

function onHomeKeydown(event: KeyboardEvent): void {
  if (
    event.key !== '/' ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.defaultPrevented
  ) {
    return;
  }
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return;
  }
  event.preventDefault();
  heroSearchInput.value?.focus();
}

onMounted(() => {
  void fetchGallery();
  window.addEventListener('keydown', onHomeKeydown);
});

onBeforeUnmount(() => {
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer);
  }
  window.removeEventListener('keydown', onHomeKeydown);
});
</script>

<template>
  <div class="home-page">
    <!-- Hero: 54% / 46% Search-first left column + 4th Magnetic Mark right stage -->
    <section class="home-hero">
      <div class="hero-inner">
        <div class="hero-copy">
          <div class="eyebrow">RINOVA &nbsp;/&nbsp; ICON LIBRARY</div>
          <h1 class="hero-h1">图标广场<span class="hero-dot">.</span></h1>

          <div
            class="hero-search"
            data-testid="home-search-box"
            @click="onHeroSearchClick"
          >
            <AppIcon name="search" :size="20" class="hero-search-icon" />
            <input
              ref="heroSearchInput"
              v-model="search"
              type="search"
              autocomplete="off"
              aria-label="搜索项目、图标、英文标识或 Unicode"
              placeholder="搜索项目、图标、英文标识或 Unicode"
              data-testid="home-search-input"
            />
            <button
              v-if="search"
              type="button"
              class="hero-search-clear"
              aria-label="清空搜索"
              @click="search = ''"
            >
              <AppIcon name="close" :size="15" />
            </button>
            <kbd v-else class="hero-search-kbd mono">/</kbd>
          </div>

          <div class="hero-facts">
            <span><b class="mono">{{ gallery.stats.publishedProjectCount }}</b> 个已发布项目</span>
            <span><b class="mono">{{ gallery.stats.totalPublishedIcons }}</b> 枚图标</span>
            <span class="hero-formats mono">SVG · WOFF2 · WOFF · TTF</span>
          </div>
        </div>

        <div class="hero-stage-col">
          <HomeBrandStage />
        </div>
      </div>
    </section>

    <!-- Filter & Layout Bar -->
    <div class="catalog-filterbar">
      <h2 class="catalog-heading">
        {{ hasQuery ? '搜索结果' : '已发布图标库' }}
        <small class="mono">{{ String(gallery.projects.length).padStart(2, '0') }}</small>
      </h2>

      <RouterLink class="project-creation" to="/projects">
        <AppIcon name="sparkle" :size="16" /> 去项目创作
        <small>草稿和 AI 创作都在项目里，这里只展示已发布的图标</small>
      </RouterLink>
      <div class="catalog-controls">
        <div class="status-strip" role="tablist" aria-label="状态筛选">
          <button
            type="button"
            role="tab"
            :aria-selected="statusFilter === 'all'"
            :class="{ on: statusFilter === 'all' }"
            @click="statusFilter = 'all'"
          >
            全部 ({{ gallery.stats.publishedProjectCount }})
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="statusFilter === 'active'"
            :class="{ on: statusFilter === 'active' }"
            @click="statusFilter = 'active'"
          >
            使用中 ({{ gallery.stats.activeProjectCount }})
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="statusFilter === 'archived'"
            :class="{ on: statusFilter === 'archived' }"
            @click="statusFilter = 'archived'"
          >
            已归档 ({{ gallery.stats.archivedProjectCount }})
          </button>
        </div>

        <div class="layout-switch" role="group" aria-label="布局视图切换">
          <button
            type="button"
            :class="{ on: layoutMode === 'grid' }"
            :aria-pressed="layoutMode === 'grid'"
            aria-label="平铺"
            title="平铺"
            data-testid="home-layout-grid"
            @click="layoutMode = 'grid'"
          >
            <AppIcon name="tiles" :size="16" />
          </button>
          <button
            type="button"
            :class="{ on: layoutMode === 'list' }"
            :aria-pressed="layoutMode === 'list'"
            aria-label="列表"
            title="列表"
            data-testid="home-layout-list"
            @click="layoutMode = 'list'"
          >
            <AppIcon name="rows" :size="16" />
          </button>
        </div>
      </div>
    </div>

    <!-- Published Library Wall -->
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
        <AppIcon name="search" :size="28" />
        <strong>{{ hasQuery || statusFilter !== 'all' ? '没有匹配的项目或图标' : '暂无已发布的图标库' }}</strong>
        <p class="field-hint">
          {{
            hasQuery || statusFilter !== 'all'
              ? '首页仅检索已发布版本中的正式图标（不包含草稿）。可清除筛选条件或换个关键词。'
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
            清除筛选
          </button>
          <RouterLink class="btn btn-blue" to="/projects">前往项目管理</RouterLink>
        </div>
      </div>

      <div
        v-else
        class="library-wall"
        :class="{ 'is-listed': layoutMode === 'list' }"
        data-testid="home-library-wall"
      >
        <article
          v-for="(project, idx) in gallery.projects"
          :key="project.id"
          class="library-card"
          :data-project-slug="project.slug"
        >
          <div class="card-head">
            <span class="card-symbol" :data-tone="idx % 6" aria-hidden="true">
              <AppIcon name="layers" :size="20" />
            </span>
            <div class="card-title-box">
              <h3 class="card-name">
                <button
                  type="button"
                  class="card-cover-btn"
                  :aria-label="`进入 ${project.name}`"
                  @click="openLibrary(project)"
                >
                  {{ project.name }}
                </button>
              </h3>
              <small class="mono card-slug">{{ project.slug }}</small>
            </div>
            <small class="mono card-ver">
              {{ project.status === 'archived' ? '归档 · ' : '' }}{{ formatVersionLabel(project.latestReleaseVersion) }}
            </small>
          </div>

          <p class="card-desc">
            <template v-if="hasQuery && project.matchedIcons.length > 0">
              匹配 {{ project.matchedIcons.length }} 枚图标：{{
                project.matchedIcons.slice(0, 3).map((h) => h.slug).join(' · ')
              }}
            </template>
            <template v-else>{{ project.description || '团队共享图标字体与 SVG 标本库' }}</template>
          </p>

          <div class="card-proof">
            <button
              v-for="icon in cardThumbnails(project)"
              :key="icon.id"
              type="button"
              class="proof-btn"
              :aria-label="`检视 ${icon.displayName || icon.slug}`"
              :title="`${icon.displayName || icon.slug} · ${icon.slug}`"
              @click="openLibrary(project, icon.slug)"
            >
              <SvgGlyph
                :svg="icon.svg"
                :size="26"
                :preserve-color="icon.preserveColor"
              />
            </button>
            <span v-if="cardThumbnails(project).length === 0" class="proof-empty">暂无预览图标</span>
          </div>

          <footer class="card-foot">
            <span class="mono">{{ project.iconCount }} 枚图标</span>
            <button
              type="button"
              class="btn btn-flat card-zip-btn"
              :disabled="downloadingId === project.id"
              :aria-label="`下载 ${project.name} 最新版本 ZIP`"
              @click="downloadLatestZip(project, $event)"
            >
              <AppIcon name="download" :size="15" />
              <span>{{ downloadingId === project.id ? '下载中...' : 'ZIP' }}</span>
            </button>
          </footer>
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
  background:
    linear-gradient(90deg, var(--bg) 40%, transparent 82%),
    radial-gradient(var(--line) 0.95px, transparent 1px) 0 0 / 16px 16px,
    var(--well);
  border-bottom: 1px solid var(--line);
}

.hero-inner {
  display: grid;
  grid-template-columns: 54% 46%;
  align-items: center;
  min-height: 282px;
  padding: 0 var(--edge);
}

.hero-copy {
  padding: 34px 0;
}

.hero-h1 {
  font-size: clamp(36px, 3.6vw, 56px);
  font-weight: 700;
  letter-spacing: -0.035em;
  line-height: 1.08;
  color: var(--ink);
  margin: 10px 0 22px;
}

.hero-dot {
  color: var(--accent);
}

.hero-search {
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: 630px;
  height: 54px;
  padding: 0 16px;
  background: var(--bg);
  border: 1px solid var(--accent);
  box-shadow: 4px 4px 0 var(--soft);
  cursor: text;
}

.hero-search:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.hero-search-icon {
  color: var(--accent);
  flex-shrink: 0;
}

.hero-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  box-shadow: none;
  background: transparent;
  color: var(--ink);
  font-size: 15px;
  height: 100%;
}

.hero-search input:focus,
.hero-search input:focus-visible {
  outline: none;
  box-shadow: none;
}

.hero-search-clear {
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-2);
}

.hero-search-clear:hover {
  color: var(--accent);
  background: var(--soft);
}

.hero-search-kbd {
  padding: 1px 7px;
  border: 1px solid var(--line);
  background: var(--well);
  color: var(--ink-2);
  font-size: 12px;
}

.hero-facts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 20px;
  margin-top: 18px;
  font-size: 13px;
  color: var(--ink-2);
}

.hero-facts b {
  color: var(--ink);
  font-size: 14px;
}

.hero-formats {
  font-size: 11px;
  border-left: 1px solid var(--line);
  padding-left: 20px;
}

.hero-stage-col {
  min-width: 0;
}

.catalog-filterbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 22px var(--edge) 16px;
}

.project-creation {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line));
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
  margin-right: auto;
}
.project-creation:hover { border-color: var(--accent); }
.project-creation small { color: var(--ink-2); font-weight: 400; }
.catalog-heading {
  font-size: 19px;
  font-weight: 650;
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
}

.catalog-heading small {
  font-size: 14px;
  color: var(--accent);
}

.catalog-controls {
  display: flex;
  align-items: center;
  gap: 14px;
}

.status-strip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.status-strip button {
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
  padding: 0 12px;
  font-size: 13px;
  color: var(--ink-2);
  background: transparent;
}

.status-strip button:hover,
.status-strip button.on {
  background: var(--soft);
  color: var(--accent);
}

.status-strip button.on {
  font-weight: 600;
}

.layout-switch {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border-left: 1px solid var(--line);
  padding-left: 14px;
}

.layout-switch button {
  width: var(--ctrl-h);
  height: var(--ctrl-h);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-2);
}

.layout-switch button:hover,
.layout-switch button.on {
  background: var(--soft);
  color: var(--accent);
}

.home-catalog {
  padding: 0 var(--edge) 54px;
}

.home-state-box {
  border: 1px solid var(--line);
  background: var(--well);
  padding: 52px 24px;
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

.library-wall {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.library-wall.is-listed {
  grid-template-columns: 1fr;
}

.library-card {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 22px 22px 10px;
  background: var(--bg);
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  transition: box-shadow 160ms var(--ease);
}

.library-card:hover,
.library-card:focus-within {
  box-shadow: inset 0 0 0 1.5px var(--accent);
}

.library-wall.is-listed .library-card {
  display: grid;
  grid-template-columns: 1.2fr 1fr 1.1fr 0.7fr;
  align-items: center;
  gap: 2vw;
  padding: 16px 20px;
}

.card-head {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.card-symbol {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  background: var(--soft);
  color: var(--accent);
  flex-shrink: 0;
}

.card-title-box {
  flex: 1;
  min-width: 0;
}

.card-name {
  font-size: 17px;
  font-weight: 650;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-cover-btn {
  padding: 0;
  min-height: 0;
  font: inherit;
  color: var(--ink);
  text-align: left;
  background: none !important;
}

.card-cover-btn::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
}

.library-card:hover .card-cover-btn {
  color: var(--accent);
}

.card-slug,
.card-ver {
  font-size: 12px;
  color: var(--ink-2);
}

.card-ver {
  flex-shrink: 0;
}

.card-desc {
  font-size: 13px;
  color: var(--ink-2);
  margin: 14px 0;
  line-height: 1.55;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 40px;
}

.library-wall.is-listed .card-desc {
  margin: 0;
  min-height: 0;
}

.card-proof {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-evenly;
  min-height: 68px;
  background: var(--well);
  color: var(--ink);
}

.library-wall.is-listed .card-proof,
.library-wall.is-listed .proof-btn {
  min-height: 52px;
}

.proof-btn {
  flex: 1;
  min-width: 0;
  min-height: 68px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.proof-btn:hover,
.proof-btn:focus-visible {
  background: var(--soft);
  color: var(--accent);
  box-shadow: inset 0 -2px 0 var(--accent);
}

.proof-empty {
  font-size: 12px;
  color: var(--ink-3);
  padding: 12px;
}

.card-foot {
  margin-top: auto;
  padding-top: 9px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ink-2);
}

.library-wall.is-listed .card-foot {
  padding-top: 0;
  justify-content: flex-end;
  gap: 14px;
}

.card-zip-btn {
  position: relative;
  z-index: 2;
  color: var(--accent);
  padding: 0 10px;
}

@media (max-width: 1140px) {
  .library-wall.is-listed .library-card {
    grid-template-columns: 1.4fr 1.1fr 0.8fr;
  }

  .library-wall.is-listed .card-desc {
    display: none;
  }
}

@media (max-width: 960px) {
  .hero-inner {
    display: block;
    min-height: 0;
  }

  .hero-copy {
    padding-bottom: 8px;
  }

  .hero-formats {
    display: none;
  }

  .library-wall:not(.is-listed) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .hero-copy {
    padding: 24px 0 6px;
  }

  .hero-h1 {
    font-size: 36px;
    margin: 8px 0 16px;
  }

  .hero-search {
    height: 50px;
    padding: 0 12px;
    gap: 8px;
  }

  .hero-search input {
    font-size: 16px;
  }

  .hero-search-kbd,
  .layout-switch {
    display: none;
  }

  .catalog-filterbar {
    padding: 14px var(--edge) 12px;
    gap: 8px;
  }

  .status-strip button {
    height: var(--ctrl-h);
    min-height: var(--ctrl-h);
    padding: 0 10px;
    font-size: 12px;
  }

  .library-wall,
  .library-wall:not(.is-listed),
  .library-wall.is-listed {
    grid-template-columns: 1fr;
  }

  .library-wall.is-listed .library-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }
}
</style>
