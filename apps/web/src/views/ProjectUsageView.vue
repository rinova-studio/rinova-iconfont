<script setup lang="ts">
import type {
  DownloadSvgVariant,
  ProjectSummary,
  ReleaseDetail,
  ReleaseIconItem,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';
import RButton from '../components/base/RButton.vue';
import RCheckbox from '../components/base/RCheckbox.vue';
import RDrawer from '../components/base/RDrawer.vue';
import RSelect, { type SelectOption } from '../components/base/RSelect.vue';
import RSlider from '../components/base/RSlider.vue';
import RTag from '../components/base/RTag.vue';
import SvgGlyph from '../components/SvgGlyph.vue';
import BatchBar from '../components/workbench/BatchBar.vue';
import OpticalMagnifier, {
  type MagnifierTarget,
} from '../components/workbench/OpticalMagnifier.vue';
import { useToastStore } from '../stores/toast';
import { saveBlob } from '../utils/download';
import { toFriendlyErrorMessage } from '../utils/error-messages';
import { formatDateTime, formatUnicode, formatVersionLabel } from '../utils/format';
import { formatFileSize } from '../utils/release';

type CellBg = 'white' | 'checker' | 'paper';

const route = useRoute();
const router = useRouter();
const toast = useToastStore();

const projectId = computed(() => String(route.params.projectId ?? ''));

const project = ref<ProjectSummary | null>(null);
const releases = ref<ReleaseSummary[]>([]);
const selectedReleaseId = ref('');
const releaseDetail = ref<ReleaseDetail | null>(null);
const allIcons = ref<ReleaseIconItem[]>([]);
const loading = ref(false);
const iconsLoading = ref(false);
const loadError = ref('');

const activeGroup = ref('__all__');
const search = ref('');
const previewSize = ref(28);
const colorMode = ref<'ink' | 'accent' | 'muted'>('ink');
const cellBg = ref<CellBg>('white');
const hoveredIcon = ref<ReleaseIconItem | null>(null);

const multiSelect = ref(false);
const selectedIds = ref<string[]>([]);
const exporting = ref(false);
const exportVariant = ref<DownloadSvgVariant>('adjusted');
const downloadingZip = ref(false);

const detailIcon = ref<ReleaseIconItem | null>(null);
const detailView = ref<'adjusted' | 'original'>('adjusted');
const detailGuides = ref(true);
const guideOpen = ref(false);

const colorCycle: Array<{ key: 'ink' | 'accent' | 'muted'; label: string; value: string }> = [
  { key: 'ink', label: '墨色', value: 'var(--ink)' },
  { key: 'accent', label: '主色', value: 'var(--accent)' },
  { key: 'muted', label: '次灰', value: 'var(--ink-2)' },
];

const currentColor = computed(
  () => colorCycle.find((item) => item.key === colorMode.value) ?? colorCycle[0]!,
);

const groupTabs = computed(() => {
  const counts = new Map<string, number>();
  for (const icon of allIcons.value) {
    const key = icon.groupName?.trim() || '未分组';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const list: Array<{ key: string; label: string; count: number }> = [
    { key: '__all__', label: '全部', count: allIcons.value.length },
  ];
  for (const [label, count] of counts.entries()) {
    list.push({ key: label, label, count });
  }
  return list;
});

const filteredIcons = computed(() => {
  const q = search.value.trim().toLowerCase();
  return allIcons.value.filter((icon) => {
    const groupLabel = icon.groupName?.trim() || '未分组';
    if (activeGroup.value !== '__all__' && groupLabel !== activeGroup.value) {
      return false;
    }
    if (!q) {
      return true;
    }
    const unicodeText = formatUnicode(icon.unicode).toLowerCase();
    return (
      icon.slug.toLowerCase().includes(q) ||
      icon.displayName.toLowerCase().includes(q) ||
      unicodeText.includes(q) ||
      icon.keywords.some((kw) => kw.toLowerCase().includes(q))
    );
  });
});

const selectedSet = computed(() => new Set(selectedIds.value));

const releaseOptions = computed<SelectOption[]>(() =>
  releases.value.map((rel, index) => ({
    value: rel.id,
    label: `${formatVersionLabel(rel.version)}${index === 0 ? '（最新）' : ''} · ${rel.iconCount} 枚`,
    mono: true,
  })),
);

const fontConfig = computed(
  () => releaseDetail.value?.fontConfig ?? project.value?.fontConfig ?? null,
);

const baseClass = computed(() => fontConfig.value?.baseClass ?? 'iconfont');
const prefix = computed(() => fontConfig.value?.prefix ?? 'icon-');

function iconDisplaySvg(icon: ReleaseIconItem, view: 'adjusted' | 'original' = 'adjusted'): {
  svg: string;
  preserveColor: boolean;
} {
  if (view === 'original') {
    return { svg: icon.originalSvg, preserveColor: icon.isMulticolor };
  }
  const useMono = Boolean(icon.monochromeSvg) && icon.mode === 'font';
  return {
    svg: useMono ? icon.monochromeSvg! : icon.originalSvg,
    preserveColor: icon.isMulticolor && !useMono,
  };
}

const magnifierTarget = computed<MagnifierTarget | null>(() => {
  const icon = hoveredIcon.value ?? filteredIcons.value[0] ?? null;
  if (!icon) {
    return null;
  }
  const display = iconDisplaySvg(icon, 'adjusted');
  const code =
    icon.mode === 'font'
      ? `.${prefix.value}${icon.slug}`
      : `svg/${icon.slug}.svg`;
  const meta =
    icon.mode === 'font'
      ? `${formatUnicode(icon.unicode)} · ${icon.sourceMeta.license || '团队自有'}`
      : `仅 SVG · ${icon.sourceMeta.license || '团队自有'}`;
  return {
    name: icon.displayName || icon.slug,
    code,
    meta,
    svg: display.svg,
    preserveColor: display.preserveColor,
  };
});

const detailPreview = computed(() =>
  detailIcon.value ? iconDisplaySvg(detailIcon.value, detailView.value) : null,
);

const guideCssSnippet = computed(() => {
  const cfg = fontConfig.value;
  if (!cfg) {
    return '';
  }
  const sample = allIcons.value.find((item) => item.mode === 'font')?.slug ?? 'home';
  return `/* 1. 引入字体样式 */
@import "./${cfg.fileName}.css";

/* 2. HTML 字体图标调用 */
<i class="${cfg.baseClass} ${cfg.prefix}${sample}"></i>

/* 3. 独立 SVG 引用 */
<img src="./svg/${sample}.svg" width="24" height="24" alt="${sample}" />`;
});

const zipTreeLines = computed(() => {
  const cfg = fontConfig.value;
  if (!cfg || !releaseDetail.value) {
    return [];
  }
  const lines = [`${project.value?.slug ?? 'icons'}-${releaseDetail.value.version}/`];
  if (releaseDetail.value.fontIconCount > 0) {
    const dir = cfg.fontDir ? `${cfg.fontDir}` : '';
    for (const fmt of cfg.formats) {
      lines.push(`├── ${dir}${cfg.fileName}.${fmt}`);
    }
    lines.push(`├── ${cfg.fileName}.css`);
  }
  lines.push(`├── demo.html`);
  lines.push(`├── manifest.json`);
  lines.push(`├── THIRD_PARTY_LICENSES.txt`);
  lines.push(`└── svg/ (${releaseDetail.value.iconCount} 个独立 SVG 文件)`);
  return lines;
});

const licenseSummary = computed(() => {
  const map = new Map<string, { sourceName: string; license: string; count: number }>();
  for (const icon of allIcons.value) {
    const key = `${icon.sourceMeta.sourceName}|${icon.sourceMeta.license}`;
    const current = map.get(key) ?? {
      sourceName: icon.sourceMeta.sourceName || '未知来源',
      license: icon.sourceMeta.license || '未声明许可',
      count: 0,
    };
    current.count += 1;
    map.set(key, current);
  }
  return Array.from(map.values());
});

async function loadAllIconsForRelease(id: string, releaseId: string): Promise<void> {
  iconsLoading.value = true;
  try {
    const collected: ReleaseIconItem[] = [];
    let page = 1;
    let totalPages = 1;
    let firstDetail: ReleaseDetail | null = null;
    do {
      const response = await projectsApi.getRelease(id, releaseId, {
        page,
        pageSize: 100,
      });
      if (!firstDetail) {
        firstDetail = response.release;
      }
      collected.push(...response.icons);
      totalPages = Math.max(1, response.iconsTotalPages);
      page += 1;
    } while (page <= totalPages && page <= 30);

    releaseDetail.value = firstDetail;
    allIcons.value = collected;
    activeGroup.value = '__all__';
    selectedIds.value = [];
    hoveredIcon.value = collected[0] ?? null;
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '加载版本图标失败')
        : '加载版本图标失败',
      'danger',
    );
  } finally {
    iconsLoading.value = false;
  }
}

async function loadPage(): Promise<void> {
  const id = projectId.value;
  if (!id) {
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const [projRes, relRes] = await Promise.all([
      projectsApi.get(id),
      projectsApi.listReleases(id),
    ]);
    project.value = projRes.project;
    releases.value = relRes.releases;
    const initialRelease =
      releases.value.find((item) => item.id === projRes.project.latestReleaseId) ??
      releases.value[0];
    if (initialRelease) {
      selectedReleaseId.value = initialRelease.id;
      await loadAllIconsForRelease(id, initialRelease.id);
    } else {
      selectedReleaseId.value = '';
      releaseDetail.value = null;
      allIcons.value = [];
    }
  } catch (error) {
    loadError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '加载项目使用页失败')
        : '加载项目使用页失败';
  } finally {
    loading.value = false;
  }
}

async function onChangeRelease(releaseId: string): Promise<void> {
  if (!releaseId || !projectId.value) {
    return;
  }
  selectedReleaseId.value = releaseId;
  await loadAllIconsForRelease(projectId.value, releaseId);
}

function cycleColor(): void {
  const idx = colorCycle.findIndex((item) => item.key === colorMode.value);
  colorMode.value = colorCycle[(idx + 1) % colorCycle.length]!.key;
}

function toggleIconSelected(iconId: string): void {
  if (!multiSelect.value) {
    return;
  }
  if (selectedSet.value.has(iconId)) {
    selectedIds.value = selectedIds.value.filter((id) => id !== iconId);
  } else {
    selectedIds.value = [...selectedIds.value, iconId];
  }
}

function selectAllFiltered(): void {
  const ids = new Set(selectedIds.value);
  for (const icon of filteredIcons.value) {
    ids.add(icon.id);
  }
  selectedIds.value = Array.from(ids);
}

function invertFiltered(): void {
  const next = new Set(selectedIds.value);
  for (const icon of filteredIcons.value) {
    if (next.has(icon.id)) {
      next.delete(icon.id);
    } else {
      next.add(icon.id);
    }
  }
  selectedIds.value = Array.from(next);
}

function exitMultiSelect(): void {
  multiSelect.value = false;
  selectedIds.value = [];
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.show(`已复制 ${label}`);
  } catch {
    toast.show('复制失败，请手动选中复制', 'danger');
  }
}

function quickCopyIcon(icon: ReleaseIconItem): void {
  if (icon.mode === 'font') {
    void copyText(`<i class="${baseClass.value} ${prefix.value}${icon.slug}"></i>`, 'HTML Class');
  } else {
    void copyText(`svg/${icon.slug}.svg`, 'SVG 路径');
  }
}

function openDetail(icon: ReleaseIconItem): void {
  detailIcon.value = icon;
  detailView.value = 'adjusted';
}

function downloadSingleSvg(icon: ReleaseIconItem, variant: DownloadSvgVariant): void {
  const display = iconDisplaySvg(icon, variant);
  const blob = new Blob([display.svg], { type: 'image/svg+xml;charset=utf-8' });
  const suffix = variant === 'original' ? '-original' : '';
  saveBlob(blob, `${icon.slug}${suffix}.svg`);
  toast.show(`已下载 ${icon.slug}${suffix}.svg`);
}

async function downloadVersionZip(): Promise<void> {
  if (!project.value || !selectedReleaseId.value) {
    return;
  }
  downloadingZip.value = true;
  try {
    const result = await projectsApi.downloadReleaseZip(project.value.id, selectedReleaseId.value);
    saveBlob(
      result.blob,
      result.filename ?? `${project.value.slug}-${releaseDetail.value?.version ?? 'release'}.zip`,
    );
    toast.show(`已开始下载版本 ${releaseDetail.value?.version ?? ''} 完整 ZIP`);
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '下载版本包失败')
        : '下载版本包失败',
      'danger',
    );
  } finally {
    downloadingZip.value = false;
  }
}

async function exportSelectedSvgs(): Promise<void> {
  if (!project.value || !selectedReleaseId.value || selectedIds.value.length === 0) {
    return;
  }
  exporting.value = true;
  try {
    const result = await projectsApi.exportReleaseSvgs(
      project.value.id,
      selectedReleaseId.value,
      { mode: 'ids', ids: selectedIds.value },
      exportVariant.value,
    );
    saveBlob(
      result.blob,
      result.filename ?? `${project.value.slug}-${releaseDetail.value?.version ?? 'release'}-svgs.zip`,
    );
    toast.show(`已打包导出 ${selectedIds.value.length} 枚 SVG`);
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '导出 SVG 失败')
        : '导出 SVG 失败',
      'danger',
    );
  } finally {
    exporting.value = false;
  }
}

watch(projectId, () => {
  void loadPage();
});

onMounted(() => {
  void loadPage();
});
</script>

<template>
  <div class="usage-page">
    <div v-if="loading" class="state-box">
      <span class="mono" style="color: var(--ink-3)">加载中…</span>
    </div>

    <div v-else-if="loadError" class="state-box">
      <p class="form-error">{{ loadError }}</p>
      <div style="display: flex; gap: 8px">
        <RButton @click="router.push('/home')">返回首页</RButton>
        <RButton variant="primary" @click="loadPage">重试</RButton>
      </div>
    </div>

    <div v-else-if="project && releases.length === 0" class="state-box empty-card">
      <div class="eyebrow">尚未发布正式版本</div>
      <h1 class="page-title">{{ project.name }}</h1>
      <p style="color: var(--ink-2)">该项目尚无已发布版本，请先在项目管理工作台中完成发布。</p>
      <div style="display: flex; gap: 8px">
        <RButton @click="router.push('/home')">返回首页</RButton>
        <RButton variant="primary" @click="router.push(`/workbench/${project.id}/draft`)">
          管理此项目 →
        </RButton>
      </div>
    </div>

    <template v-else-if="project && releaseDetail">
      <!-- Project Head + 420px Optical Magnifier -->
      <section class="usage-head">
        <div class="head-left">
          <div class="breadcrumb">
            <RouterLink to="/home" class="crumb-link">首页广场</RouterLink>
            <span class="crumb-sep">/</span>
            <span class="crumb-curr">{{ project.name }}</span>
          </div>

          <div class="head-title-row">
            <h1 class="page-title">{{ project.name }}</h1>
            <div class="head-tags">
              <RTag variant="blue">{{ project.slug }}</RTag>
              <RTag>{{ releaseDetail.iconCount }} 枚图标</RTag>
              <RTag v-if="releaseDetail.fontIconCount > 0">
                前缀 {{ prefix }}
              </RTag>
              <RTag v-if="project.status === 'archived'" variant="amber">已归档 · 只读</RTag>
            </div>
          </div>

          <p class="head-desc">
            {{ project.description || '已发布正式版本快照，仅提供浏览、引用复制与离线资源包下载。' }}
          </p>

          <div class="head-actions">
            <label class="version-picker">
              <span class="vp-label">版本快照</span>
              <div class="vp-select">
                <RSelect
                  :model-value="selectedReleaseId"
                  :options="releaseOptions"
                  size="sm"
                  mono
                  aria-label="版本快照"
                  @update:model-value="onChangeRelease"
                />
              </div>
            </label>

            <RButton
              variant="primary"
              :disabled="downloadingZip"
              @click="downloadVersionZip"
            >
              {{
                downloadingZip
                  ? '正在准备…'
                  : `↓ 下载版本 ZIP (${formatFileSize(releaseDetail.zipSize)})`
              }}
            </RButton>

            <RButton @click="guideOpen = true">使用与安装指南</RButton>

            <RButton
              size="sm"
              class="manage-link"
              @click="router.push(`/workbench/${project.id}/draft`)"
            >
              管理此项目 →
            </RButton>
          </div>
        </div>

        <div class="head-right">
          <OpticalMagnifier :target="magnifierTarget" />
        </div>
      </section>

      <!-- Sticky Ruler Toolbar (Read-only) -->
      <div class="ruler">
        <div class="group-tabs" role="tablist" aria-label="分组筛选">
          <button
            v-for="tab in groupTabs"
            :key="tab.key"
            type="button"
            role="tab"
            :aria-selected="activeGroup === tab.key"
            class="g-tab"
            :class="{ active: activeGroup === tab.key }"
            @click="activeGroup = tab.key"
          >
            <span>{{ tab.label }}</span>
            <span class="mono g-count">{{ tab.count }}</span>
          </button>
        </div>

        <div class="ruler-tools">
          <input
            v-model="search"
            type="search"
            class="input ruler-search"
            placeholder="搜索标识、名称、关键词、Unicode…"
          />

          <div class="size-control" title="预览字号">
            <RSlider
              v-model="previewSize"
              :min="20"
              :max="48"
              :step="2"
              unit="px"
              show-readout
              width="72px"
              aria-label="预览字号"
            />
          </div>

          <button class="btn btn-sm" type="button" title="切换前景色" @click="cycleColor">
            <span class="swatch-dot" :style="{ background: currentColor.value }"></span>
            <span>{{ currentColor.label }}</span>
          </button>

          <div class="seg-filter">
            <button
              type="button"
              class="seg-btn seg-xs"
              :class="{ active: cellBg === 'white' }"
              @click="cellBg = 'white'"
            >
              纯白
            </button>
            <button
              type="button"
              class="seg-btn seg-xs"
              :class="{ active: cellBg === 'checker' }"
              @click="cellBg = 'checker'"
            >
              透明格
            </button>
            <button
              type="button"
              class="seg-btn seg-xs"
              :class="{ active: cellBg === 'paper' }"
              @click="cellBg = 'paper'"
            >
              柔纸底
            </button>
          </div>

          <RButton
            size="sm"
            :variant="multiSelect ? 'primary' : 'default'"
            @click="multiSelect ? exitMultiSelect() : (multiSelect = true)"
          >
            {{ multiSelect ? '退出批量' : '批量导出' }}
          </RButton>
        </div>
      </div>

      <!-- Full-width Hairline Icon Matrix -->
      <div v-if="iconsLoading" class="state-box">
        <span class="mono" style="color: var(--ink-3)">切换版本快照中…</span>
      </div>

      <div v-else-if="filteredIcons.length === 0" class="state-box">
        <p style="color: var(--ink-2)">当前筛选条件下没有匹配的图标</p>
        <RButton @click="search = ''; activeGroup = '__all__'">清空筛选</RButton>
      </div>

      <section v-else class="matrix" :class="[`bg-${cellBg}`, { 'is-multi': multiSelect }]">
        <article
          v-for="icon in filteredIcons"
          :key="icon.id"
          class="glyph-cell"
          :class="{ selected: selectedSet.has(icon.id) }"
          @mouseenter="hoveredIcon = icon"
          @click="multiSelect ? toggleIconSelected(icon.id) : openDetail(icon)"
        >
          <span class="cell-top">
            <span class="mono cell-code">
              {{ icon.mode === 'font' ? formatUnicode(icon.unicode) : 'SVG' }}
            </span>
            <span v-if="multiSelect" class="check-box" :class="{ checked: selectedSet.has(icon.id) }">
              {{ selectedSet.has(icon.id) ? '✓' : '' }}
            </span>
            <span v-else class="cell-meta">
              {{ icon.isMulticolor && icon.mode === 'svg-only' ? '多色仅SVG' : icon.groupName || '未分组' }}
            </span>
          </span>

          <div
            class="cell-stage"
            :style="{
              width: `${previewSize}px`,
              height: `${previewSize}px`,
              color: currentColor.value,
            }"
          >
            <SvgGlyph
              :svg="iconDisplaySvg(icon).svg"
              :preserve-color="iconDisplaySvg(icon).preserveColor"
            />
          </div>

          <div class="cell-foot">
            <div class="cell-name">{{ icon.displayName || icon.slug }}</div>
            <div class="cell-slug mono">{{ icon.slug }}</div>
          </div>

          <div v-if="!multiSelect" class="cell-hover-actions" @click.stop>
            <button type="button" class="hover-btn" @click="quickCopyIcon(icon)">复制</button>
            <button type="button" class="hover-btn" @click="openDetail(icon)">检视</button>
          </div>
        </article>
      </section>

      <!-- Bottom Batch Bar (immediately visible at 0 selected) -->
      <BatchBar
        v-if="multiSelect"
        :selected-count="selectedIds.length"
        :total-count="filteredIcons.length"
        :editable="false"
        :download-label="exporting ? '打包中…' : `导出 SVG (${selectedIds.length})`"
        @select-all="selectAllFiltered"
        @invert="invertFiltered"
        @clear="selectedIds = []"
        @download="exportSelectedSvgs"
        @exit="exitMultiSelect"
      />
    </template>

    <!-- Read-only Icon Detail Drawer (460px) -->
    <RDrawer
      :open="Boolean(detailIcon)"
      :title="detailIcon ? detailIcon.displayName || detailIcon.slug : '图标详情'"
      width="460px"
      @close="detailIcon = null"
    >
      <template v-if="detailIcon && detailPreview">
        <div class="drawer-toolbar">
          <div class="seg-filter">
            <button
              type="button"
              class="seg-btn seg-xs"
              :class="{ active: detailView === 'adjusted' }"
              @click="detailView = 'adjusted'"
            >
              调整后
            </button>
            <button
              type="button"
              class="seg-btn seg-xs"
              :class="{ active: detailView === 'original' }"
              @click="detailView = 'original'"
            >
              原始 SVG
            </button>
          </div>
          <RCheckbox v-model="detailGuides">基准线</RCheckbox>
        </div>

        <div class="optical-stage" :class="{ guides: detailGuides }">
          <div class="optical-glyph">
            <SvgGlyph
              :svg="detailPreview.svg"
              :preserve-color="detailPreview.preserveColor"
            />
          </div>
        </div>

        <!-- Component Live Preview Strip -->
        <div class="live-strip">
          <div class="live-label">组件实景预览</div>
          <div class="live-row">
            <span class="live-primary">
              <span class="live-ico">
                <SvgGlyph :svg="detailPreview.svg" :preserve-color="detailPreview.preserveColor" />
              </span>
              <span>主操作按钮</span>
            </span>
            <span class="live-menu">
              <span class="live-ico">
                <SvgGlyph :svg="detailPreview.svg" :preserve-color="detailPreview.preserveColor" />
              </span>
              <span>菜单项</span>
            </span>
            <span class="live-icon-btn">
              <span class="live-ico">
                <SvgGlyph :svg="detailPreview.svg" :preserve-color="detailPreview.preserveColor" />
              </span>
            </span>
          </div>
        </div>

        <div class="detail-meta-grid">
          <div class="meta-item">
            <span class="meta-k">英文标识</span>
            <span class="mono meta-v">{{ detailIcon.slug }}</span>
          </div>
          <div class="meta-item">
            <span class="meta-k">输出类型</span>
            <span class="meta-v">{{ detailIcon.mode === 'font' ? '字体图标 + SVG' : '仅独立 SVG' }}</span>
          </div>
          <div class="meta-item">
            <span class="meta-k">Unicode</span>
            <span class="mono meta-v">{{ detailIcon.unicode ? formatUnicode(detailIcon.unicode) : '—' }}</span>
          </div>
          <div class="meta-item">
            <span class="meta-k">所属分组</span>
            <span class="meta-v">{{ detailIcon.groupName || '未分组' }}</span>
          </div>
          <div class="meta-item">
            <span class="meta-k">来源</span>
            <span class="meta-v">{{ detailIcon.sourceMeta.sourceName || '团队自有' }}</span>
          </div>
          <div class="meta-item">
            <span class="meta-k">许可协议</span>
            <span class="meta-v">{{ detailIcon.sourceMeta.license || '未声明' }}</span>
          </div>
        </div>

        <div class="snippet-block">
          <div class="snippet-head">
            <span class="field-label">前端引用代码</span>
            <RButton
              size="sm"
              @click="
                copyText(
                  detailIcon.mode === 'font'
                    ? `<i class=&quot;${baseClass} ${prefix}${detailIcon.slug}&quot;></i>`
                    : `<img src=&quot;./svg/${detailIcon.slug}.svg&quot; alt=&quot;${detailIcon.slug}&quot; />`,
                  '引用代码',
                )
              "
            >
              复制代码
            </RButton>
          </div>
          <pre class="code">{{
            detailIcon.mode === 'font'
              ? `<i class="${baseClass} ${prefix}${detailIcon.slug}"></i>`
              : `<img src="./svg/${detailIcon.slug}.svg" alt="${detailIcon.slug}" />`
          }}</pre>
        </div>
      </template>

      <template #footer>
        <RButton v-if="detailIcon" @click="downloadSingleSvg(detailIcon, 'original')">
          原始 SVG
        </RButton>
        <RButton v-if="detailIcon" @click="downloadSingleSvg(detailIcon, 'adjusted')">
          下载 SVG
        </RButton>
        <RButton
          v-if="detailIcon"
          variant="primary"
          @click="quickCopyIcon(detailIcon)"
        >
          {{ detailIcon.mode === 'font' ? '复制 Class' : '复制路径' }}
        </RButton>
      </template>
    </RDrawer>

    <!-- Install Guide Drawer (720px) -->
    <RDrawer
      :open="guideOpen"
      :title="`使用与安装指南 · ${formatVersionLabel(releaseDetail?.version)}`"
      width="720px"
      @close="guideOpen = false"
    >
      <template v-if="releaseDetail && project">
        <div class="guide-section">
          <h4 class="guide-title">Web 工程接入示例</h4>
          <pre class="code">{{ guideCssSnippet }}</pre>
        </div>

        <div class="guide-section">
          <h4 class="guide-title">当前版本 ZIP 目录结构</h4>
          <pre class="code">{{ zipTreeLines.join('\n') }}</pre>
        </div>

        <div class="guide-section">
          <h4 class="guide-title">版本更新说明</h4>
          <div class="card-box guide-notes">
            <div class="mono" style="font-size: 11px; color: var(--ink-3); margin-bottom: 6px">
              发布人：{{ releaseDetail.publisherName }} · {{ formatDateTime(releaseDetail.publishedAt) }}
            </div>
            <p style="color: var(--ink-2); white-space: pre-wrap">
              {{ releaseDetail.notes || '本次发布未填写更新说明。' }}
            </p>
          </div>
        </div>

        <div class="guide-section">
          <h4 class="guide-title">第三方开源许可汇总</h4>
          <div class="license-table">
            <div class="license-row head">
              <span>来源</span>
              <span>许可协议</span>
              <span class="mono">数量</span>
            </div>
            <div v-for="row in licenseSummary" :key="`${row.sourceName}-${row.license}`" class="license-row">
              <span>{{ row.sourceName }}</span>
              <span class="mono">{{ row.license }}</span>
              <span class="mono">{{ row.count }} 枚</span>
            </div>
          </div>
        </div>
      </template>

      <template #footer>
        <RButton @click="copyText(guideCssSnippet, '接入代码')">复制接入代码</RButton>
        <RButton variant="primary" :disabled="downloadingZip" @click="downloadVersionZip">
          ↓ 下载完整 ZIP
        </RButton>
      </template>
    </RDrawer>
  </div>
</template>

<style scoped>
.usage-page {
  min-height: calc(100vh - 58px);
  display: flex;
  flex-direction: column;
  padding-bottom: 84px;
}

.usage-head {
  display: grid;
  grid-template-columns: 1fr 420px;
  gap: 24px;
  padding: 24px 28px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.head-left {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.breadcrumb {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-3);
}

.crumb-link {
  color: var(--ink-2);
}

.crumb-link:hover {
  color: var(--accent);
}

.crumb-curr {
  color: var(--ink);
  font-weight: 600;
}

.head-title-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.head-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.head-desc {
  color: var(--ink-2);
  font-size: 12.5px;
  max-width: 680px;
}

.head-actions {
  margin-top: 6px;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.version-picker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.vp-label {
  font-size: 11.5px;
  color: var(--ink-3);
  white-space: nowrap;
}

.vp-select {
  width: auto;
  min-width: 170px;
  min-height: 32px;
  padding: 4px 8px;
}

.manage-link {
  margin-left: auto;
}

/* Sticky Ruler */
.ruler {
  position: sticky;
  top: 58px;
  z-index: 30;
  background: var(--bg);
  border-bottom: 1px solid var(--line);
  padding: 10px 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.group-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}

.group-tabs::-webkit-scrollbar {
  display: none;
}

.g-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  font-size: 12px;
  color: var(--ink-2);
  border: 1px solid transparent;
  white-space: nowrap;
}

.g-tab:hover {
  color: var(--ink);
  background: var(--bg-subtle);
}

.g-tab.active {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: rgba(var(--accent-rgb), 0.35);
  font-weight: 600;
}

.g-count {
  font-size: 10.5px;
  color: var(--ink-3);
}

.ruler-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ruler-search {
  width: 220px;
  min-height: 30px;
  padding: 4px 9px;
}

.size-control {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px;
}

.size-val {
  font-size: 11px;
  color: var(--ink-3);
  min-width: 30px;
}

.size-control input[type='range'] {
  width: 68px;
  accent-color: var(--accent);
}

.swatch-dot {
  width: 10px;
  height: 10px;
  border: 1px solid var(--line-strong);
  display: inline-block;
}

.seg-xs {
  padding: 4px 8px;
  font-size: 11px;
}

/* Matrix */
.matrix {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  border-left: 1px solid var(--line);
}

.glyph-cell {
  position: relative;
  height: 152px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: center;
  cursor: pointer;
  background: var(--bg);
  transition: all 0.12s var(--ease);
}

.matrix.bg-paper .glyph-cell {
  background: var(--paper-tint);
}

.matrix.bg-checker .glyph-cell {
  background-image:
    linear-gradient(45deg, var(--bg-well) 25%, transparent 25%),
    linear-gradient(-45deg, var(--bg-well) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, var(--bg-well) 75%),
    linear-gradient(-45deg, transparent 75%, var(--bg-well) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.glyph-cell.selected {
  background: var(--accent-soft) !important;
  box-shadow: inset 0 0 0 2px var(--accent);
}

.glyph-cell:hover {
  background: var(--accent) !important;
  color: #ffffff;
}

.matrix.is-multi .glyph-cell:hover {
  background: var(--accent-soft) !important;
  color: var(--ink);
}

.cell-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  color: var(--ink-3);
}

.glyph-cell:hover .cell-top,
.glyph-cell:hover .cell-slug {
  color: rgba(255, 255, 255, 0.8);
}

.matrix.is-multi .glyph-cell:hover .cell-top,
.matrix.is-multi .glyph-cell:hover .cell-slug {
  color: var(--ink-3);
}

.cell-meta {
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.check-box {
  width: 16px;
  height: 16px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  display: grid;
  place-items: center;
  font-size: 11px;
  color: #ffffff;
}

.check-box.checked {
  background: var(--accent);
  border-color: var(--accent);
}

.cell-stage {
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.glyph-cell:hover .cell-stage {
  color: #ffffff !important;
}

.matrix.is-multi .glyph-cell:hover .cell-stage {
  color: inherit !important;
}

.cell-foot {
  width: 100%;
  text-align: center;
  min-width: 0;
}

.cell-name {
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-slug {
  font-size: 10px;
  color: var(--ink-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-hover-actions {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-top: 1px solid rgba(255, 255, 255, 0.25);
  background: var(--accent-hover);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s;
}

.glyph-cell:hover .cell-hover-actions {
  opacity: 1;
  pointer-events: auto;
}

.glyph-cell:hover .cell-foot {
  opacity: 0;
}

.hover-btn {
  padding: 7px 6px;
  font-size: 11px;
  font-weight: 600;
  color: #ffffff;
  border-right: 1px solid rgba(255, 255, 255, 0.2);
}

.hover-btn:last-child {
  border-right: none;
}

.hover-btn:hover {
  background: rgba(255, 255, 255, 0.15);
}

/* Detail Drawer */
.drawer-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.guide-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-2);
  cursor: pointer;
}

.optical-stage {
  height: 176px;
  background: var(--bg-vellum);
  border: 1px solid var(--line-strong);
  display: grid;
  place-items: center;
  position: relative;
}

.optical-stage.guides {
  background-image:
    linear-gradient(to right, rgba(var(--accent-rgb), 0.1) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(var(--accent-rgb), 0.1) 1px, transparent 1px);
  background-size: 22px 22px;
}

.optical-stage.guides::before {
  content: '';
  position: absolute;
  width: 124px;
  height: 124px;
  border: 1px dashed rgba(var(--accent-rgb), 0.3);
  pointer-events: none;
}

.optical-glyph {
  width: 88px;
  height: 88px;
  color: var(--ink);
}

.live-strip {
  border: 1px solid var(--line);
  padding: 12px;
  background: var(--bg-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.live-label {
  font-size: 11px;
  color: var(--ink-3);
}

.live-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.live-primary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  background: var(--accent);
  color: #ffffff;
  font-size: 12px;
}

.live-menu {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  font-size: 12px;
}

.live-icon-btn {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
}

.live-ico {
  width: 15px;
  height: 15px;
  display: inline-flex;
}

.detail-meta-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
}

.meta-item {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 9px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.meta-k {
  font-size: 10.5px;
  color: var(--ink-3);
}

.meta-v {
  font-size: 12px;
  color: var(--ink);
  word-break: break-all;
}

.snippet-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.snippet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

/* Guide Drawer */
.guide-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.guide-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.guide-notes {
  padding: 14px;
}

.license-table {
  border: 1px solid var(--line);
}

.license-row {
  display: grid;
  grid-template-columns: 1.5fr 1fr 80px;
  gap: 10px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
}

.license-row:last-child {
  border-bottom: none;
}

.license-row.head {
  background: var(--bg-subtle);
  font-weight: 600;
  color: var(--ink-2);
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

.empty-card {
  max-width: 520px;
  margin: 48px auto;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

@media (max-width: 1080px) {
  .usage-head {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 720px) {
  .usage-head,
  .ruler {
    padding: 14px 16px;
  }

  .ruler-search {
    width: 100%;
  }

  .manage-link {
    margin-left: 0;
  }
}
</style>
