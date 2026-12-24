<script setup lang="ts">
import type {
  ProjectSummary,
  ReleaseDetail,
  ReleaseIconItem,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { writeClipboardText } from '../../utils/clipboard';
import { saveBlob } from '../../utils/download';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatDateTime, formatUnicode, formatVersionLabel } from '../../utils/format';
import { formatFileSize } from '../../utils/release';
import AppIcon from '../base/AppIcon.vue';
import ManualCopyModal from '../base/ManualCopyModal.vue';
import SvgGlyph from '../SvgGlyph.vue';
import InstallGuideDrawer from './InstallGuideDrawer.vue';
import ReleaseChangesPanel from './ReleaseChangesPanel.vue';

const props = defineProps<{
  project: ProjectSummary;
  releases: ReleaseSummary[];
  totalCount?: number;
}>();

const effectiveReleaseCount = computed(() =>
  Math.max(props.releases.length, props.totalCount ?? 0, props.project.releaseCount ?? 0),
);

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

const copiedIconId = ref<string | null>(null);
let copiedTimer: number | null = null;
let copySeq = 0;

const manualCopyTitle = ref('');
const manualCopyText = ref('');

const activeIndex = computed(() =>
  props.releases.findIndex((item) => item.id === selectedReleaseId.value),
);

const sampleFontIcon = computed(() => icons.value.find((i) => i.mode === 'font') ?? null);
const sampleSvgIcon = computed(() => icons.value.find((i) => i.mode === 'svg-only') ?? null);
const sampleGlyphIcon = computed(() => sampleFontIcon.value ?? sampleSvgIcon.value ?? icons.value[0] ?? null);

const sampleGlyphSvg = computed(() => {
  const icon = sampleGlyphIcon.value;
  if (!icon) {
    return '';
  }
  return icon.monochromeSvg && icon.mode === 'font' ? icon.monochromeSvg : icon.originalSvg;
});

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

async function copySnapshotIcon(icon: ReleaseIconItem): Promise<void> {
  const cfg = detail.value?.fontConfig ?? props.project.fontConfig;
  const text =
    icon.mode === 'font'
      ? `<i class="${cfg.baseClass} ${cfg.prefix}${icon.slug}"></i>`
      : `svg/${icon.slug}.svg`;
  const seq = ++copySeq;
  const ok = await writeClipboardText(text);
  if (ok) {
    copiedIconId.value = icon.id;
    toast.show(
      icon.mode === 'font' ? `已复制 HTML：${text}` : `已复制 SVG 路径：${text}`,
    );
    if (copiedTimer !== null) {
      window.clearTimeout(copiedTimer);
    }
    copiedTimer = window.setTimeout(() => {
      if (seq === copySeq) {
        copiedIconId.value = null;
      }
    }, 1400);
  } else {
    manualCopyTitle.value = icon.mode === 'font' ? '复制 HTML 片段' : '复制 SVG 路径';
    manualCopyText.value = text;
  }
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

onBeforeUnmount(() => {
  if (copiedTimer !== null) {
    window.clearTimeout(copiedTimer);
  }
});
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
      <!-- Continuous full-height left rail (22vw, 220–320px) -->
      <aside class="rail-nav" aria-label="历史版本列表">
        <div class="rail-head">
          <span>历史版本</span>
          <span class="rail-count mono">{{ effectiveReleaseCount }}</span>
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
              <span>{{ rel.iconCount }} 枚图标</span>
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
                <span>
                  共 {{ detail.iconCount }} 枚图标（字体 {{ detail.fontIconCount }} · 纯 SVG
                  {{ detail.svgOnlyCount }}）
                </span>
                <span>·</span>
                <span>ZIP {{ formatFileSize(detail.zipSize) }}</span>
              </div>
            </div>

            <div class="ver-hero-actions">
              <button type="button" class="btn" @click="guideOpen = true">
                <AppIcon name="book" :size="14" />
                <span>查看接入方式</span>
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
                <span>{{ downloadingZip ? '下载中...' : '下载版本 ZIP' }}</span>
              </button>
            </div>
          </header>

          <!-- Semantic change diff summary -->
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

          <!-- Click-to-copy independent closed-border snapshot tiles -->
          <section class="ver-section">
            <div class="ver-section-head">
              <h3>
                版本冻结图标快照
                <span class="ver-snapshot-count mono">
                  {{
                    icons.length < detail.iconCount
                      ? `已加载 ${icons.length} / 共 ${detail.iconCount} 枚`
                      : `共 ${detail.iconCount} 枚`
                  }}
                </span>
              </h3>
              <RouterLink
                class="btn btn-sm"
                :to="{ path: `/use/${project.id}`, query: { release: detail.id } }"
              >
                <AppIcon name="external" :size="13" />
                <span>在首页使用视图中打开</span>
              </RouterLink>
            </div>

            <div class="snapshot-tiles">
              <button
                v-for="icon in icons"
                :key="icon.id"
                type="button"
                class="snapshot-tile wave-surface"
                :class="{ ack: copiedIconId === icon.id }"
                :title="`${icon.displayName} (${icon.slug}) — 点击复制`"
                @click="copySnapshotIcon(icon)"
              >
                <span class="tile-code mono">
                  {{ icon.mode === 'font' ? formatUnicode(icon.unicode) : 'SVG' }}
                </span>
                <div class="tile-glyph">
                  <SvgGlyph
                    :svg="icon.monochromeSvg && icon.mode === 'font' ? icon.monochromeSvg : icon.originalSvg"
                    :size="32"
                    :preserve-color="icon.isMulticolor && icon.mode === 'svg-only'"
                    :scale="icon.transform.scale"
                    :offset-x="icon.transform.offsetX"
                    :offset-y="icon.transform.offsetY"
                    :rotate="icon.transform.rotate"
                  />
                </div>
                <span class="tile-name">{{ icon.displayName }}</span>
                <span class="tile-slug mono">{{ icon.slug }}</span>
                <span class="tile-cue">
                  {{
                    copiedIconId === icon.id
                      ? '已复制'
                      : icon.mode === 'font'
                        ? '复制 HTML'
                        : '复制 SVG 路径'
                  }}
                </span>
              </button>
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
      :sample-font-slug="sampleFontIcon?.slug"
      :sample-svg-slug="sampleSvgIcon?.slug"
      :sample-glyph-svg="sampleGlyphSvg"
      :sample-preserve-color="Boolean(sampleGlyphIcon?.isMulticolor && sampleGlyphIcon?.mode === 'svg-only')"
      :downloading="downloadingZip"
      @close="guideOpen = false"
      @download="downloadZip"
    />

    <ManualCopyModal
      :open="Boolean(manualCopyText)"
      :title="manualCopyTitle"
      :content="manualCopyText"
      @close="manualCopyText = ''"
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
  width: clamp(220px, 22vw, 320px);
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
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-2);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.rail-count {
  min-width: 22px;
  height: 18px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  background: var(--soft);
  color: var(--accent);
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
  font-size: 11.5px;
  color: var(--ink-3);
  display: flex;
  gap: 6px;
}

.versions-main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  padding-bottom: 64px;
}

.ver-hero {
  padding: 24px var(--pad);
  border-bottom: 1px solid var(--line);
  background: linear-gradient(95deg, var(--accent-soft), var(--bg) 72%);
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
  font-size: 46px;
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 1;
  color: var(--accent);
}

.ver-notes {
  margin-top: 10px;
  font-size: 13.5px;
  color: var(--ink-2);
}

.ver-meta-strip {
  margin-top: 8px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--ink-3);
}

.ver-hero-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ver-section {
  padding: 20px var(--pad) 0;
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
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ver-snapshot-count {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-2);
}

.ver-diff-pills {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.diff-pill {
  font-size: 12px;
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

/* Clickable closed-border snapshot tiles */
.snapshot-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(112px, 100%), 1fr));
  gap: 8px;
}

.snapshot-tile {
  position: relative;
  height: 126px;
  border: 1px solid var(--line);
  background-color: var(--bg);
  padding: 10px 8px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  text-align: center;
  color: var(--ink);
  overflow: hidden;
}

.tile-code {
  align-self: flex-start;
  font-size: 10px;
  color: var(--ink-3);
}

.tile-glyph {
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ink);
  transition: transform 0.14s ease;
}

.snapshot-tile:hover .tile-glyph {
  transform: translateY(-2px);
}

.tile-name {
  font-size: 12px;
  font-weight: 600;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-slug {
  font-size: 10.5px;
  color: var(--ink-3);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-cue {
  position: absolute;
  inset: auto 0 0 0;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11.5px;
  font-weight: 600;
  background: var(--accent);
  color: var(--bg);
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.snapshot-tile:hover .tile-cue,
.snapshot-tile:focus-visible .tile-cue {
  opacity: 1;
  transform: translateY(0);
}

.snapshot-tile.ack .tile-cue {
  opacity: 1;
  transform: translateY(0);
  background: var(--mint);
  color: #ffffff;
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
