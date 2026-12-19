<script setup lang="ts">
import type {
  ProjectSummary,
  ReleaseDetail,
  ReleaseIconItem,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { saveBlob } from '../../utils/download';
import { toFriendlyErrorMessage } from '../../utils/error-messages';
import { formatDateTime, formatUnicode, formatVersionLabel } from '../../utils/format';
import { formatFileSize } from '../../utils/release';
import RButton from '../base/RButton.vue';
import RTag from '../base/RTag.vue';
import SvgGlyph from '../SvgGlyph.vue';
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

const activeIndex = computed(() =>
  props.releases.findIndex((item) => item.id === selectedReleaseId.value),
);

const zipTreeLines = computed(() => {
  if (!detail.value) {
    return [];
  }
  const cfg = detail.value.fontConfig;
  const lines = [`${props.project.slug}-${detail.value.version}/`];
  if (detail.value.fontIconCount > 0) {
    const dir = cfg.fontDir ? `${cfg.fontDir}` : '';
    for (const fmt of cfg.formats) {
      lines.push(`├── ${dir}${cfg.fileName}.${fmt}`);
    }
    lines.push(`├── ${cfg.fileName}.css`);
  }
  lines.push('├── demo.html');
  lines.push('├── manifest.json');
  lines.push('├── THIRD_PARTY_LICENSES.txt');
  lines.push(`└── svg/ (${detail.value.iconCount} 个独立 SVG)`);
  return lines;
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
      pageSize: 100,
    });
    detail.value = res.release;
    icons.value = res.icons;
  } catch (error) {
    detailError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '加载版本详情失败')
        : '加载版本详情失败';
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

async function copyCode(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.show(`已复制 ${label}`);
  } catch {
    toast.show('复制失败，请手动复制', 'danger');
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
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '下载失败')
        : '下载失败',
      'danger',
    );
  } finally {
    downloadingZip.value = false;
  }
}

async function exportAllSvgs(): Promise<void> {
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
      result.filename ?? `${props.project.slug}-${detail.value.version}-svgs.zip`,
    );
    toast.show(`已打包导出 ${formatVersionLabel(detail.value.version)} 全部 SVG`);
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '导出失败')
        : '导出失败',
      'danger',
    );
  } finally {
    exportingAll.value = false;
  }
}

function previewFor(icon: ReleaseIconItem): { svg: string; preserveColor: boolean } {
  const useMono = Boolean(icon.monochromeSvg) && icon.mode === 'font';
  return {
    svg: useMono ? icon.monochromeSvg! : icon.originalSvg,
    preserveColor: icon.isMulticolor && !useMono,
  };
}
</script>

<template>
  <div v-if="releases.length === 0" class="empty-versions">
    <div class="eyebrow">尚未发布版本</div>
    <h3>还没有任何不可变发布快照</h3>
    <p>完成草稿图标导入与检查后，点击「发布新版本」即可生成离线 ZIP 并自动上架首页广场。</p>
    <RButton
      variant="primary"
      :disabled="project.status === 'archived' || project.iconCount === 0"
      @click="emit('publish')"
    >
      + 发布首个版本
    </RButton>
  </div>

  <!-- Master-Detail Split: 320px + 1fr -->
  <div v-else class="versions-split">
    <aside class="timeline" aria-label="版本时间轴">
      <div class="tl-head">
        <span class="tl-title">历史版本 ({{ releases.length }})</span>
        <RButton
          size="sm"
          variant="primary"
          :disabled="project.status === 'archived'"
          @click="emit('publish')"
        >
          + 发布
        </RButton>
      </div>
      <div class="tl-list">
        <button
          v-for="(rel, index) in releases"
          :key="rel.id"
          type="button"
          class="tl-item"
          :class="{ active: rel.id === selectedReleaseId }"
          @click="selectRelease(rel.id)"
        >
          <div class="tl-row">
            <span class="mono tl-ver">{{ formatVersionLabel(rel.version) }}</span>
            <RTag v-if="index === 0" variant="mint">最新</RTag>
          </div>
          <p class="tl-note">{{ rel.notes || '未填写更新说明' }}</p>
          <div class="tl-meta mono">
            <span>{{ rel.iconCount }} 枚 · {{ rel.publisherName }}</span>
            <span>{{ formatDateTime(rel.publishedAt) }}</span>
          </div>
        </button>
      </div>
    </aside>

    <section class="version-detail">
      <div v-if="detailLoading" class="state-inline mono">加载版本详情中…</div>
      <div v-else-if="detailError" class="form-error">{{ detailError }}</div>

      <template v-else-if="detail">
        <!-- Detail Header -->
        <div class="vd-head">
          <div>
            <div class="vd-title-line">
              <h2 class="mono vd-ver">{{ formatVersionLabel(detail.version) }}</h2>
              <RTag v-if="activeIndex === 0" variant="mint">当前最新</RTag>
              <RTag v-for="fmt in detail.fontFormats" :key="fmt">{{ fmt.toUpperCase() }}</RTag>
              <RTag>{{ formatFileSize(detail.zipSize) }}</RTag>
            </div>
            <div class="vd-meta mono">
              发布人：{{ detail.publisherName }} · {{ formatDateTime(detail.publishedAt) }} ·
              字体 {{ detail.fontIconCount }} 枚 / 仅 SVG {{ detail.svgOnlyCount }} 枚
            </div>
          </div>

          <div class="vd-actions">
            <RButton
              @click="
                copyCode(
                  `<link rel=&quot;stylesheet&quot; href=&quot;./${detail.fontConfig.fileName}.css&quot; />`,
                  '样式引用',
                )
              "
            >
              复制引用代码
            </RButton>
            <RButton variant="primary" :disabled="downloadingZip" @click="downloadZip">
              {{ downloadingZip ? '下载中…' : '↓ 下载版本 ZIP' }}
            </RButton>
          </div>
        </div>

        <!-- Middle 2-Column Cards -->
        <div class="vd-grid">
          <div class="vd-card">
            <h4 class="vd-card-title">更新说明与变更明细</h4>
            <p class="vd-notes">{{ detail.notes || '本次发布未填写更新说明。' }}</p>
            <div class="vd-changes">
              <ReleaseChangesPanel
                :changes="detail.changes"
                :config-changes="detail.configChanges"
                empty-text="该版本为初始快照或无明细差异记录。"
              />
            </div>
          </div>

          <div class="vd-card">
            <h4 class="vd-card-title">ZIP 交付包目录结构</h4>
            <pre class="code">{{ zipTreeLines.join('\n') }}</pre>
            <div class="vd-hash mono">SHA-256: {{ detail.zipSha256.slice(0, 24) }}…</div>
          </div>
        </div>

        <!-- Snapshot Glyph Matrix -->
        <div class="vd-card">
          <div class="vd-matrix-head">
            <h4 class="vd-card-title">版本快照字形 ({{ detail.iconCount }} 枚)</h4>
            <RButton size="sm" :disabled="exportingAll" @click="exportAllSvgs">
              {{ exportingAll ? '打包中…' : '导出全部 SVG' }}
            </RButton>
          </div>

          <div class="snap-grid">
            <button
              v-for="icon in icons"
              :key="icon.id"
              type="button"
              class="snap-cell"
              :title="`点击复制 ${icon.mode === 'font' ? `.${detail.fontConfig.prefix}${icon.slug}` : icon.slug}`"
              @click="
                copyCode(
                  icon.mode === 'font'
                    ? `<i class=&quot;${detail.fontConfig.baseClass} ${detail.fontConfig.prefix}${icon.slug}&quot;></i>`
                    : `svg/${icon.slug}.svg`,
                  icon.mode === 'font' ? 'Class' : 'SVG 路径',
                )
              "
            >
              <span class="snap-ico">
                <SvgGlyph
                  :svg="previewFor(icon).svg"
                  :preserve-color="previewFor(icon).preserveColor"
                />
              </span>
              <span class="snap-name">{{ icon.displayName || icon.slug }}</span>
              <span class="mono snap-code">
                {{ icon.mode === 'font' ? formatUnicode(icon.unicode) : 'SVG' }}
              </span>
            </button>
          </div>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.empty-versions {
  max-width: 520px;
  margin: 48px auto;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 40px 32px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.empty-versions h3 {
  font-size: 18px;
  font-weight: 700;
}

.empty-versions p {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.6;
}

.versions-split {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  min-height: calc(100vh - 280px);
}

.timeline {
  border-right: 1px solid var(--line);
  background: var(--bg-subtle);
  display: flex;
  flex-direction: column;
}

.tl-head {
  padding: 14px 16px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--bg);
}

.tl-title {
  font-size: 13px;
  font-weight: 700;
}

.tl-list {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

.tl-item {
  position: relative;
  text-align: left;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line);
  background: transparent;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: background 0.12s;
}

.tl-item:hover {
  background: var(--bg);
}

.tl-item.active {
  background: var(--bg);
  box-shadow: inset 4px 0 0 var(--accent);
}

.tl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.tl-ver {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}

.tl-item.active .tl-ver {
  color: var(--accent);
}

.tl-note {
  font-size: 12px;
  color: var(--ink-2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.tl-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10.5px;
  color: var(--ink-3);
}

.version-detail {
  padding: 24px 28px 80px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
}

.vd-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line);
}

.vd-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.vd-ver {
  font-size: 26px;
  font-weight: 700;
  color: var(--ink);
}

.vd-meta {
  margin-top: 6px;
  font-size: 11.5px;
  color: var(--ink-3);
}

.vd-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.vd-grid {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 16px;
}

.vd-card {
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.vd-card-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.vd-notes {
  font-size: 12.5px;
  color: var(--ink-2);
  white-space: pre-wrap;
  background: var(--bg-subtle);
  padding: 10px 12px;
  border: 1px solid var(--line);
}

.vd-changes {
  max-height: 360px;
  overflow-y: auto;
}

.vd-hash {
  font-size: 10.5px;
  color: var(--ink-3);
}

.vd-matrix-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.snap-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.snap-cell {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 12px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  background: var(--bg);
  transition: all 0.12s;
}

.snap-cell:hover {
  background: var(--accent-soft);
  color: var(--accent);
}

.snap-ico {
  width: 22px;
  height: 22px;
  display: inline-flex;
  color: inherit;
}

.snap-name {
  font-size: 11px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.snap-code {
  font-size: 9.5px;
  color: var(--ink-3);
}

.state-inline {
  padding: 40px;
  text-align: center;
  color: var(--ink-3);
}

@media (max-width: 1080px) {
  .vd-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 920px) {
  .versions-split {
    grid-template-columns: 1fr;
  }

  .timeline {
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
}
</style>
