<script setup lang="ts">
import type {
  ProjectSummary,
  ReleaseDetail,
  ReleaseIconItem,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, ref, watch } from 'vue';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { saveBlob } from '../../utils/download';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatDateTime, formatUnicode, formatVersionLabel } from '../../utils/format';
import { formatFileSize } from '../../utils/release';
import AppIcon from '../base/AppIcon.vue';
import SvgGlyph from '../SvgGlyph.vue';
import InstallGuideDrawer from './InstallGuideDrawer.vue';
import ReleaseChangesPanel from './ReleaseChangesPanel.vue';

const props = defineProps<{
  project: ProjectSummary;
  releases: ReleaseSummary[];
}>();

const emit = defineEmits<{
  publish: [];
}>();

const toast = useToastStore();

const selectedReleaseId = ref('');
const detail = ref<ReleaseDetail | null>(null);
const icons = ref<ReleaseIconItem[]>([]);
const detailLoading = ref(false);
const detailError = ref('');
const downloadingZip = ref(false);
const exportingAll = ref(false);
const guideOpen = ref(false);

const activeIndex = computed(() =>
  props.releases.findIndex((item) => item.id === selectedReleaseId.value),
);

async function loadDetail(releaseId: string): Promise<void> {
  if (!releaseId) {
    detail.value = null;
    icons.value = [];
    return;
  }
  detailLoading.value = true;
  detailError.value = '';
  try {
    const res = await projectsApi.getRelease(props.project.id, releaseId, {
      page: 1,
      pageSize: 500,
    });
    detail.value = res.release;
    icons.value = res.icons;
  } catch (error) {
    detailError.value = formatErrorMessage(error, '加载版本详情失败');
  } finally {
    detailLoading.value = false;
  }
}

watch(
  () => props.releases,
  (list) => {
    if (list.length === 0) {
      selectedReleaseId.value = '';
      detail.value = null;
      icons.value = [];
      return;
    }
    if (!selectedReleaseId.value || !list.some((item) => item.id === selectedReleaseId.value)) {
      selectedReleaseId.value = list[0]!.id;
    }
    void loadDetail(selectedReleaseId.value);
  },
  { immediate: true },
);

function selectRelease(releaseId: string): void {
  selectedReleaseId.value = releaseId;
  void loadDetail(releaseId);
}

async function downloadZip(): Promise<void> {
  if (!detail.value) {
    return;
  }
  downloadingZip.value = true;
  try {
    const result = await projectsApi.downloadReleaseZip(props.project.id, detail.value.id);
    saveBlob(result.blob, result.filename ?? `${props.project.slug}-${detail.value.version}.zip`);
    toast.show(`已下载 ${formatVersionLabel(detail.value.version)} ZIP`);
  } catch (error) {
    toast.show(formatErrorMessage(error, '下载版本包失败'), 'danger');
  } finally {
    downloadingZip.value = false;
  }
}

async function exportAllSvg(): Promise<void> {
  if (!detail.value) {
    return;
  }
  exportingAll.value = true;
  try {
    const result = await projectsApi.exportReleaseSvgs(
      props.project.id,
      detail.value.id,
      { mode: 'complement', excludeIds: [] },
      'adjusted',
    );
    saveBlob(
      result.blob,
      result.filename ?? `${props.project.slug}-${detail.value.version}-svg.zip`,
    );
    toast.show('已导出当前版本全部 SVG');
  } catch (error) {
    toast.show(formatErrorMessage(error, '导出 SVG 失败'), 'danger');
  } finally {
    exportingAll.value = false;
  }
}
</script>

<template>
  <div class="versions-layout">
    <div v-if="releases.length === 0" class="versions-empty">
      <strong>尚未发布任何版本</strong>
      <p class="field-hint">发布首个版本后，系统将冻结当前草稿快照、编译字体并生成离线 ZIP 产物。</p>
      <button
        v-if="project.status === 'active'"
        type="button"
        class="btn btn-blue"
        @click="emit('publish')"
      >
        发布首个版本
      </button>
    </div>

    <template v-else>
      <!-- Continuous full-height left rail (22vw, 240–300px) per R10 -->
      <aside class="rail-nav" aria-label="历史版本列表">
        <div class="rail-head">
          <span class="mono">RELEASES · {{ releases.length }}</span>
        </div>
        <div class="rail-list">
          <button
            v-for="(rel, idx) in releases"
            :key="rel.id"
            type="button"
            class="rail-item"
            :class="{ active: rel.id === selectedReleaseId }"
            @click="selectRelease(rel.id)"
          >
            <div class="rail-item-top">
              <strong class="mono">{{ formatVersionLabel(rel.version) }}</strong>
              <span v-if="idx === 0" class="tag tag-accent">最新</span>
            </div>
            <div class="rail-item-meta mono">
              <span>{{ rel.iconCount }} 图标</span>
              <span>·</span>
              <span>{{ formatFileSize(rel.zipSize) }}</span>
            </div>
            <div class="rail-item-time mono">{{ formatDateTime(rel.publishedAt) }}</div>
          </button>
        </div>
      </aside>

      <!-- Right scrollable version detail -->
      <div class="versions-main">
        <div v-if="detailLoading" class="versions-empty">
          <span class="field-hint">正在加载版本详情...</span>
        </div>
        <div v-else-if="detailError" class="versions-empty">
          <div class="form-error" role="alert">{{ detailError }}</div>
          <button type="button" class="btn btn-blue" @click="loadDetail(selectedReleaseId)">
            重试
          </button>
        </div>
        <template v-else-if="detail">
          <header class="ver-hero">
            <div class="ver-hero-left">
              <div class="ver-title-row">
                <h2 class="ver-heading mono">{{ formatVersionLabel(detail.version) }}</h2>
                <span v-if="activeIndex === 0" class="tag tag-accent">当前最新</span>
                <span class="tag">{{ detail.fontIconCount > 0 ? '字体 + SVG' : '纯 SVG' }}</span>
              </div>
              <p class="ver-notes">{{ detail.notes || '无版本说明' }}</p>
              <div class="ver-meta-strip mono">
                <span>发布于 {{ formatDateTime(detail.publishedAt) }}</span>
                <span>·</span>
                <span>总计 {{ detail.iconCount }} 图标</span>
                <span>·</span>
                <span>ZIP {{ formatFileSize(detail.zipSize) }}</span>
              </div>
            </div>

            <div class="ver-hero-actions">
              <button type="button" class="btn" @click="guideOpen = true">
                <AppIcon name="book" :size="14" />
                <span>接入指南</span>
              </button>
              <button
                type="button"
                class="btn"
                :disabled="exportingAll"
                @click="exportAllSvg"
              >
                <AppIcon name="download" :size="14" />
                <span>{{ exportingAll ? '导出中...' : '导出 SVG' }}</span>
              </button>
              <button
                type="button"
                class="btn btn-blue"
                :disabled="downloadingZip"
                @click="downloadZip"
              >
                <AppIcon name="download" :size="14" />
                <span>{{ downloadingZip ? '下载中...' : '下载 ZIP' }}</span>
              </button>
            </div>
          </header>

          <!-- Semantic change diff summary (R11) -->
          <section
            v-if="detail.changes.length > 0 || detail.configChanges.length > 0 || detail.breakingChanges.length > 0"
            class="ver-section"
          >
            <div class="ver-diff-pills">
              <span class="diff-pill diff-add mono">
                + 新增 {{ detail.changes.filter((c) => c.category === 'added').length }}
              </span>
              <span class="diff-pill diff-mod mono">
                ~ 修改 {{ detail.changes.filter((c) => c.category !== 'added' && c.category !== 'deleted').length }}
              </span>
              <span class="diff-pill diff-del mono">
                - 删除 {{ detail.changes.filter((c) => c.category === 'deleted').length }}
              </span>
            </div>
            <ReleaseChangesPanel
              :changes="detail.changes"
              :config-changes="detail.configChanges"
              :breaking-changes="detail.breakingChanges"
              :show-breaking="true"
            />
          </section>

          <!-- Independent closed border snapshot tiles (R11 / R24) -->
          <section class="ver-section">
            <div class="ver-section-head">
              <h3>版本冻结图标快照 ({{ icons.length }})</h3>
              <RouterLink
                class="btn btn-sm"
                :to="{ path: `/use/${project.id}`, query: { release: detail.id } }"
              >
                <AppIcon name="external" :size="13" />
                <span>在首页使用视图中打开</span>
              </RouterLink>
            </div>

            <div class="snapshot-tiles">
              <div
                v-for="icon in icons"
                :key="icon.id"
                class="snapshot-tile"
                :title="`${icon.displayName} (${icon.slug})`"
              >
                <span class="tile-code mono">{{ formatUnicode(icon.unicode) }}</span>
                <div class="tile-glyph">
                  <SvgGlyph
                    :svg="icon.monochromeSvg && icon.mode === 'font' ? icon.monochromeSvg : icon.originalSvg"
                    :size="24"
                    :preserve-color="icon.isMulticolor && icon.mode === 'svg-only'"
                    :scale="icon.transform.scale"
                    :offset-x="icon.transform.offsetX"
                    :offset-y="icon.transform.offsetY"
                  />
                </div>
                <span class="tile-name">{{ icon.displayName }}</span>
                <span class="tile-slug mono">{{ icon.slug }}</span>
              </div>
            </div>
          </section>
        </template>
      </div>
    </template>

    <InstallGuideDrawer
      v-if="detail"
      :open="guideOpen"
      :project-name="project.name"
      :project-slug="project.slug"
      :version="formatVersionLabel(detail.version)"
      :icon-count="detail.iconCount"
      :font-count="detail.fontIconCount"
      :svg-count="detail.svgOnlyCount"
      :font-config="detail.fontConfig"
      :downloading="downloadingZip"
      @close="guideOpen = false"
      @download="downloadZip"
    />
  </div>
</template>

<style scoped>
.versions-layout {
  height: 100%;
  min-height: 0;
  display: flex;
}

.versions-empty {
  flex: 1;
  padding: 56px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
}

.rail-nav {
  width: clamp(240px, 22vw, 300px);
  flex-shrink: 0;
  border-right: 1px solid var(--line);
  background: var(--bg-subtle);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.rail-head {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  font-size: 11px;
  font-weight: 700;
  color: var(--ink-3);
  letter-spacing: 0.06em;
}

.rail-list {
  flex: 1;
  overflow-y: auto;
}

.rail-item {
  width: 100%;
  padding: 13px 16px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ink-2);
  background: transparent;
  transition: background 0.12s, color 0.12s;
}

.rail-item:hover {
  background: var(--bg);
  color: var(--ink);
}

.rail-item.active {
  background: var(--bg);
  color: var(--ink);
  box-shadow: inset 3px 0 0 var(--accent);
}

.rail-item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.rail-item-meta,
.rail-item-time {
  font-size: 11px;
  color: var(--ink-3);
  display: flex;
  gap: 6px;
}

.versions-main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 24px 28px 64px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.ver-hero {
  padding-bottom: 20px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.ver-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ver-heading {
  font-size: 40px;
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 1;
  color: var(--ink);
}

.ver-notes {
  margin-top: 10px;
  font-size: 13px;
  color: var(--ink-2);
}

.ver-meta-strip {
  margin-top: 8px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--ink-3);
}

.ver-hero-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ver-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ver-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ver-section-head h3 {
  font-size: 14px;
  font-weight: 700;
}

.ver-diff-pills {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.diff-pill {
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 9px;
  border: 1px solid var(--line);
}

.diff-add {
  background: var(--mint-soft);
  color: var(--mint);
  border-color: rgba(31, 122, 77, 0.3);
}

.diff-mod {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: rgba(var(--accent-rgb), 0.35);
}

.diff-del {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: rgba(197, 48, 48, 0.3);
}

/* Independent closed-border snapshot tiles (R11) */
.snapshot-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(122px, 1fr));
  gap: 10px;
}

.snapshot-tile {
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.tile-code {
  align-self: flex-start;
  font-size: 9.5px;
  color: var(--ink-3);
}

.tile-glyph {
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ink);
}

.tile-name {
  font-size: 11.5px;
  font-weight: 600;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-slug {
  font-size: 10px;
  color: var(--ink-3);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 860px) {
  .versions-layout {
    flex-direction: column;
  }

  .rail-nav {
    width: 100%;
    max-height: 200px;
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
}
</style>
