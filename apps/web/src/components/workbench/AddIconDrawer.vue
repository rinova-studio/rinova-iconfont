<script setup lang="ts">
import type {
  GroupItem,
  IconSourceItem,
  ImportBatchItemInput,
  SourceIconItem,
} from '@rinova/shared';
import { computed, reactive, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { sourcesApi } from '../../api/sources';
import { useRuntimeStore } from '../../stores/runtime';
import { useToastStore } from '../../stores/toast';
import { toFriendlyErrorMessage } from '../../utils/error-messages';
import {
  buildSourceMeta,
  defaultDisplayNameForIcon,
  isSourceLocal,
  pendingExternalSources,
  readPrivacyAck,
  recordPrivacyAck,
  suggestKeywordsForIcon,
  suggestSlugFromIconKey,
} from '../../utils/sources';
import RButton from '../base/RButton.vue';
import RDrawer from '../base/RDrawer.vue';
import RInput from '../base/RInput.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import RTag from '../base/RTag.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = defineProps<{
  open: boolean;
  projectId: string;
  groups: GroupItem[];
  defaultGroupId?: string | null;
}>();

const emit = defineEmits<{
  close: [];
  imported: [count: number];
}>();

type SourceTab = 'upload' | 'paste' | 'external';
type CustomLibTab = 'iconify' | 'url' | 'file';

interface LocalDraftItem {
  id: string;
  fileName: string;
  rawSvg: string;
  sanitizedSvg: string;
  slug: string;
  displayName: string;
  isMulticolor: boolean;
  error: string;
  conflict: boolean;
  historyReuse: boolean;
  duplicateGraphic: boolean;
  replaceExisting: boolean;
  confirmHistoryReuse: boolean;
  allowDuplicateGraphic: boolean;
}

const runtime = useRuntimeStore();
const toast = useToastStore();

const activeTab = ref<SourceTab>('upload');
const targetGroupId = ref('');

// Tab 1: Local SVG upload
const localItems = ref<LocalDraftItem[]>([]);
const localAnalyzing = ref(false);
const localCommitting = ref(false);
const isDragging = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const localError = ref('');

// Tab 2: Paste SVG
const pasteSvg = ref('');
const pasteSlug = ref('');
const pasteName = ref('');
const pastePreview = ref<{
  sanitizedSvg: string;
  isMulticolor: boolean;
  slugConflict: boolean;
  historyReuse: boolean;
  duplicateGraphic: boolean;
} | null>(null);
const pasteError = ref('');
const pasteBusy = ref(false);

// Tab 3: External icon library
const memberSources = ref<IconSourceItem[]>([]);
const sourcesLoading = ref(false);
const selectedSourceId = ref('__all__');
const extQuery = ref('');
const extResults = ref<SourceIconItem[]>([]);
const extSearching = ref(false);
const extError = ref('');
const extCart = ref<SourceIconItem[]>([]);
const extCommitting = ref(false);
const privacyDismissed = ref(false);
const ackedSourceIds = ref<string[]>(readPrivacyAck());

// Custom library mini panel inside External tab
const customOpen = ref(false);
const customTab = ref<CustomLibTab>('iconify');
const catalogQuery = ref('');
const catalogItems = ref<Array<{ prefix: string; name: string; total: number; license: string; enabled: boolean }>>([]);
const catalogLoading = ref(false);
const enablingPrefix = ref<string | null>(null);
const customUrl = ref('');
const customBusy = ref(false);
const customError = ref('');
const customFileInput = ref<HTMLInputElement | null>(null);

const visibleSources = computed(() => {
  if (!runtime.offlineMode) {
    return memberSources.value;
  }
  return memberSources.value.filter((source) => isSourceLocal(source));
});

const needsPrivacyNotice = computed(() => {
  if (privacyDismissed.value) {
    return false;
  }
  const ids =
    selectedSourceId.value === '__all__'
      ? visibleSources.value.map((s) => s.id)
      : [selectedSourceId.value];
  return pendingExternalSources(visibleSources.value, ids, ackedSourceIds.value).length > 0;
});

const groupOptions = computed<SelectOption[]>(() => [
  { value: '', label: '未分组' },
  ...props.groups.map((group) => ({ value: group.id, label: group.name })),
]);

const sourceOptions = computed<SelectOption[]>(() => [
  { value: '__all__', label: `全部可用来源 (${visibleSources.value.length})` },
  ...visibleSources.value.map((source) => ({
    value: source.id,
    label: `${source.name}${isSourceLocal(source) ? ' · 本地' : ' · 在线'}`,
  })),
]);

const validLocalItems = computed(() =>
  localItems.value.filter((item) => !item.error && item.slug.trim().length > 0),
);

const cartKeySet = computed(() => new Set(extCart.value.map((item) => `${item.sourceId}:${item.iconKey}`)));

const customForm = reactive({
  allowOverwrite: false,
});
void customForm;

async function loadSources(): Promise<void> {
  sourcesLoading.value = true;
  try {
    const res = await sourcesApi.listMine();
    memberSources.value = res.sources;
    runtime.setOffline(res.offlineMode === true);
  } catch {
    memberSources.value = [];
  } finally {
    sourcesLoading.value = false;
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      return;
    }
    targetGroupId.value = props.defaultGroupId ?? '';
    localError.value = '';
    pasteError.value = '';
    extError.value = '';
    customError.value = '';
    void loadSources();
  },
  { immediate: true },
);

async function processLocalFiles(files: FileList | File[]): Promise<void> {
  const svgs = Array.from(files).filter((file) =>
    file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml',
  );
  if (svgs.length === 0) {
    localError.value = '请选择 .svg 格式的文件';
    return;
  }
  localError.value = '';
  localAnalyzing.value = true;
  try {
    const payload: Array<{ svg: string; fileName: string }> = [];
    for (const file of svgs.slice(0, 100)) {
      const content = await file.text();
      payload.push({ svg: content, fileName: file.name });
    }
    const response = await projectsApi.analyzeImportBatch(props.projectId, payload);
    const created: LocalDraftItem[] = response.items.map((item, idx) => {
      const raw = payload[idx]!;
      if (!item.ok || !item.analysis) {
        return {
          id: `${Date.now()}-${idx}-${raw.fileName}`,
          fileName: raw.fileName,
          rawSvg: raw.svg,
          sanitizedSvg: '',
          slug: '',
          displayName: raw.fileName.replace(/\.svg$/i, ''),
          isMulticolor: false,
          error: toFriendlyErrorMessage(item.error?.code, item.error?.message, 'SVG 校验未通过'),
          conflict: false,
          historyReuse: false,
          duplicateGraphic: false,
          replaceExisting: false,
          confirmHistoryReuse: false,
          allowDuplicateGraphic: false,
        };
      }
      const analysis = item.analysis;
      return {
        id: `${Date.now()}-${idx}-${raw.fileName}`,
        fileName: raw.fileName,
        rawSvg: raw.svg,
        sanitizedSvg: analysis.sanitizedSvg,
        slug: analysis.suggestedSlug ?? '',
        displayName: analysis.suggestedDisplayName || raw.fileName.replace(/\.svg$/i, ''),
        isMulticolor: analysis.isMulticolor,
        error: '',
        conflict: Boolean(analysis.slugConflict),
        historyReuse: Boolean(analysis.historyReuse),
        duplicateGraphic: Boolean(analysis.duplicateGraphic),
        replaceExisting: false,
        confirmHistoryReuse: false,
        allowDuplicateGraphic: false,
      };
    });
    localItems.value = [...localItems.value, ...created];
  } catch (error) {
    localError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '解析 SVG 文件失败')
        : '解析 SVG 文件失败';
  } finally {
    localAnalyzing.value = false;
  }
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  if (input.files) {
    void processLocalFiles(input.files);
    input.value = '';
  }
}

function onDropFiles(event: DragEvent): void {
  isDragging.value = false;
  if (event.dataTransfer?.files) {
    void processLocalFiles(event.dataTransfer.files);
  }
}

function removeLocalItem(id: string): void {
  localItems.value = localItems.value.filter((item) => item.id !== id);
}

async function commitLocalImports(): Promise<void> {
  if (validLocalItems.value.length === 0) {
    return;
  }
  localCommitting.value = true;
  localError.value = '';
  try {
    const items: ImportBatchItemInput[] = validLocalItems.value.map((item) => ({
      svg: item.rawSvg,
      fileName: item.fileName,
      slug: item.slug.trim(),
      displayName: item.displayName.trim() || item.slug.trim(),
      groupId: targetGroupId.value || undefined,
      replaceExisting: item.replaceExisting || item.conflict,
      confirmHistoryReuse: item.confirmHistoryReuse || item.historyReuse,
      allowDuplicateGraphic: item.allowDuplicateGraphic || item.duplicateGraphic,
    }));
    const res = await projectsApi.commitImportBatch(props.projectId, items);
    const importedCount = res.icons.length;
    toast.show(`成功导入 ${importedCount} 枚图标至当前项目草稿`);
    localItems.value = [];
    emit('imported', importedCount);
    emit('close');
  } catch (error) {
    localError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '导入失败，请检查英文标识')
        : '导入失败，请检查英文标识';
  } finally {
    localCommitting.value = false;
  }
}

async function analyzePaste(): Promise<void> {
  pasteError.value = '';
  pastePreview.value = null;
  if (!pasteSvg.value.trim()) {
    pasteError.value = '请先粘贴完整 SVG 源码';
    return;
  }
  pasteBusy.value = true;
  try {
    const res = await projectsApi.analyzeImport(props.projectId, {
      svg: pasteSvg.value.trim(),
      slug: pasteSlug.value.trim() || undefined,
    });
    pastePreview.value = {
      sanitizedSvg: res.analysis.sanitizedSvg,
      isMulticolor: res.analysis.isMulticolor,
      slugConflict: Boolean(res.analysis.slugConflict),
      historyReuse: Boolean(res.analysis.historyReuse),
      duplicateGraphic: Boolean(res.analysis.duplicateGraphic),
    };
    if (!pasteSlug.value.trim() && res.analysis.suggestedSlug) {
      pasteSlug.value = res.analysis.suggestedSlug;
    }
    if (!pasteName.value.trim()) {
      pasteName.value = res.analysis.suggestedDisplayName || pasteSlug.value;
    }
  } catch (error) {
    pasteError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, 'SVG 校验未通过')
        : 'SVG 校验未通过';
  } finally {
    pasteBusy.value = false;
  }
}

async function commitPaste(): Promise<void> {
  if (!pasteSvg.value.trim() || !pasteSlug.value.trim()) {
    pasteError.value = '请填写英文标识并先完成校验';
    return;
  }
  pasteBusy.value = true;
  pasteError.value = '';
  try {
    await projectsApi.commitImport(props.projectId, {
      svg: pasteSvg.value.trim(),
      slug: pasteSlug.value.trim(),
      displayName: pasteName.value.trim() || pasteSlug.value.trim(),
      groupId: targetGroupId.value || undefined,
      replaceExisting: Boolean(pastePreview.value?.slugConflict),
      confirmHistoryReuse: Boolean(pastePreview.value?.historyReuse),
      allowDuplicateGraphic: Boolean(pastePreview.value?.duplicateGraphic),
    });
    toast.show(`已导入「${pasteName.value.trim() || pasteSlug.value.trim()}」`);
    pasteSvg.value = '';
    pasteSlug.value = '';
    pasteName.value = '';
    pastePreview.value = null;
    emit('imported', 1);
    emit('close');
  } catch (error) {
    pasteError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '导入失败')
        : '导入失败';
  } finally {
    pasteBusy.value = false;
  }
}

function dismissPrivacy(): void {
  const remoteIds = visibleSources.value.filter((s) => !isSourceLocal(s)).map((s) => s.id);
  ackedSourceIds.value = recordPrivacyAck(ackedSourceIds.value, remoteIds);
  privacyDismissed.value = true;
}

async function searchExternal(): Promise<void> {
  extError.value = '';
  const q = extQuery.value.trim();
  if (!q) {
    extError.value = '请输入搜索关键词（如 home、arrow、user）';
    return;
  }
  const sourceIds =
    selectedSourceId.value === '__all__'
      ? visibleSources.value.map((source) => source.id)
      : [selectedSourceId.value];
  if (sourceIds.length === 0) {
    extError.value = runtime.offlineMode
      ? '当前离线模式下暂无已缓存的外部图标库，可先上传本地 JSON/ZIP 图库'
      : '当前尚未启用任何外部图标库，请点击「+ 自定义图库」先启用 Iconify 集合或上传本地库';
    return;
  }
  extSearching.value = true;
  try {
    const res = await sourcesApi.search({
      query: q,
      sourceIds,
      limit: 36,
      start: 0,
    });
    extResults.value = res.results;
    if (res.results.length === 0) {
      extError.value = '未找到匹配的外部图标，可尝试换用英文关键词';
    }
  } catch (error) {
    extError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '检索外部图标失败')
        : '检索外部图标失败';
  } finally {
    extSearching.value = false;
  }
}

function toggleCartItem(icon: SourceIconItem): void {
  const key = `${icon.sourceId}:${icon.iconKey}`;
  if (cartKeySet.value.has(key)) {
    extCart.value = extCart.value.filter((item) => `${item.sourceId}:${item.iconKey}` !== key);
  } else {
    extCart.value = [...extCart.value, icon];
  }
}

async function commitExternalCart(): Promise<void> {
  if (extCart.value.length === 0) {
    return;
  }
  extCommitting.value = true;
  extError.value = '';
  try {
    const keysBySource = new Map<string, string[]>();
    for (const item of extCart.value) {
      const list = keysBySource.get(item.sourceId) ?? [];
      list.push(item.iconKey);
      keysBySource.set(item.sourceId, list);
    }
    const fetchedIcons: SourceIconItem[] = [];
    for (const [sourceId, iconKeys] of keysBySource.entries()) {
      const fetched = await sourcesApi.fetchIcons({ sourceId, iconKeys });
      fetchedIcons.push(...fetched.icons);
    }
    if (fetchedIcons.length === 0) {
      extError.value = '未能获取到所选图标的 SVG 内容，请重试';
      return;
    }
    const items: ImportBatchItemInput[] = fetchedIcons.map((icon) => ({
      svg: icon.svg,
      slug: suggestSlugFromIconKey(icon.iconKey),
      displayName: defaultDisplayNameForIcon(icon),
      keywords: suggestKeywordsForIcon(icon),
      groupId: targetGroupId.value || undefined,
      sourceMeta: buildSourceMeta(icon),
      confirmHistoryReuse: true,
      allowDuplicateGraphic: true,
    }));
    const res = await projectsApi.commitImportBatch(props.projectId, items);
    const count = res.icons.length;
    toast.show(`已从外部图标库引入 ${count} 枚图标`);
    extCart.value = [];
    emit('imported', count);
    emit('close');
  } catch (error) {
    extError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '引入外部图标失败')
        : '引入外部图标失败';
  } finally {
    extCommitting.value = false;
  }
}

async function loadCatalog(): Promise<void> {
  catalogLoading.value = true;
  customError.value = '';
  try {
    const res = await sourcesApi.listCatalog(catalogQuery.value);
    catalogItems.value = res.items.slice(0, 30).map((item) => ({
      prefix: item.prefix,
      name: item.name,
      total: item.total,
      license: item.licenseSpdx ?? item.licenseTitle ?? '未声明许可',
      enabled: item.enabled,
    }));
  } catch (error) {
    customError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '获取 Iconify 目录失败')
        : '获取 Iconify 目录失败';
  } finally {
    catalogLoading.value = false;
  }
}

async function enableIconifyPrefix(prefix: string): Promise<void> {
  enablingPrefix.value = prefix;
  customError.value = '';
  try {
    await sourcesApi.enableIconify(prefix);
    toast.show(`已启用开源图标集 ${prefix}`);
    await loadSources();
    const target = catalogItems.value.find((item) => item.prefix === prefix);
    if (target) {
      target.enabled = true;
    }
  } catch (error) {
    customError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '启用图标集失败')
        : '启用图标集失败';
  } finally {
    enablingPrefix.value = null;
  }
}

async function addCustomUrl(): Promise<void> {
  if (!customUrl.value.trim()) {
    customError.value = '请输入有效的在线图标库地址';
    return;
  }
  customBusy.value = true;
  customError.value = '';
  try {
    const res = await sourcesApi.addCustomUrl({ baseUrl: customUrl.value.trim() });
    toast.show(`已接入在线图库「${res.source.name}」`);
    customUrl.value = '';
    customOpen.value = false;
    await loadSources();
    selectedSourceId.value = res.source.id;
  } catch (error) {
    customError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '接入在线图库失败')
        : '接入在线图库失败';
  } finally {
    customBusy.value = false;
  }
}

async function onCustomFileUpload(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) {
    return;
  }
  customBusy.value = true;
  customError.value = '';
  try {
    const isZip = file.name.toLowerCase().endsWith('.zip');
    const res = isZip
      ? await sourcesApi.uploadLocalZip(file)
      : await sourcesApi.uploadLocalJson(file);
    toast.show(`已导入本地图库「${res.source.name}」`);
    customOpen.value = false;
    await loadSources();
    selectedSourceId.value = res.source.id;
  } catch (error) {
    customError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '上传本地图库失败')
        : '上传本地图库失败';
  } finally {
    customBusy.value = false;
  }
}
</script>

<template>
  <RDrawer
    :open="open"
    title="添加图标到当前项目"
    width="720px"
    @close="emit('close')"
  >
    <!-- Top Segmented Tabs + Target Group -->
    <div class="add-top">
      <div class="seg-filter" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'upload'"
          class="seg-btn"
          :class="{ active: activeTab === 'upload' }"
          @click="activeTab = 'upload'"
        >
          上传本地 SVG
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'paste'"
          class="seg-btn"
          :class="{ active: activeTab === 'paste' }"
          @click="activeTab = 'paste'"
        >
          粘贴 SVG 源码
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'external'"
          class="seg-btn"
          :class="{ active: activeTab === 'external' }"
          @click="activeTab = 'external'"
        >
          引入外部图标
        </button>
      </div>

      <div class="group-picker">
        <span class="gp-label">导入分组</span>
        <div class="gp-select">
          <RSelect
            v-model="targetGroupId"
            :options="groupOptions"
            size="sm"
            aria-label="导入分组"
          />
        </div>
      </div>
    </div>

    <!-- TAB 1: Upload Local SVG -->
    <div v-if="activeTab === 'upload'" class="tab-pane">
      <div
        class="drop-zone"
        :class="{ dragging: isDragging }"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="onDropFiles"
        @click="fileInput?.click()"
      >
        <input
          ref="fileInput"
          type="file"
          accept=".svg,image/svg+xml"
          multiple
          class="visually-hidden"
          @change="onFileChange"
        />
        <div class="drop-title">
          {{ localAnalyzing ? '正在安全净化并校验 SVG…' : '拖拽或点击选择 SVG 文件' }}
        </div>
        <div class="drop-sub">支持多选；自动离线将中文文件名转为英文标识并检测重图与冲突。</div>
      </div>

      <div v-if="localError" class="form-error">{{ localError }}</div>

      <div v-if="localItems.length > 0" class="import-list">
        <div v-for="item in localItems" :key="item.id" class="import-row" :class="{ bad: Boolean(item.error) }">
          <div class="ir-preview">
            <SvgGlyph v-if="item.sanitizedSvg" :svg="item.sanitizedSvg" :preserve-color="item.isMulticolor" />
            <span v-else class="mono" style="font-size: 10px; color: var(--danger)">ERR</span>
          </div>

          <div class="ir-body">
            <div v-if="item.error" class="ir-err">{{ item.fileName }}：{{ item.error }}</div>
            <template v-else>
              <div class="ir-inputs">
                <input v-model="item.slug" class="input mono ir-in" placeholder="英文标识" />
                <input v-model="item.displayName" class="input ir-in" placeholder="显示名称" />
              </div>
              <div class="ir-tags">
                <RTag v-if="item.isMulticolor" variant="amber">多色 · 默认仅 SVG</RTag>
                <RTag v-if="item.conflict" variant="danger">标识冲突（将覆盖）</RTag>
                <RTag v-if="item.historyReuse" variant="blue">复用历史标识</RTag>
                <RTag v-if="item.duplicateGraphic" variant="warn">图形重复</RTag>
              </div>
            </template>
          </div>

          <button type="button" class="btn btn-sm" @click="removeLocalItem(item.id)">移除</button>
        </div>
      </div>
    </div>

    <!-- TAB 2: Paste SVG -->
    <div v-else-if="activeTab === 'paste'" class="tab-pane">
      <div v-if="pasteError" class="form-error">{{ pasteError }}</div>

      <div class="field">
        <label class="field-label">SVG 源码</label>
        <textarea
          v-model="pasteSvg"
          class="textarea"
          style="min-height: 150px"
          placeholder='<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="..."/></svg>'
        ></textarea>
      </div>

      <div style="display: flex; justify-content: flex-end">
        <RButton :disabled="pasteBusy" @click="analyzePaste">
          {{ pasteBusy ? '校验中…' : '安全校验并预览' }}
        </RButton>
      </div>

      <div v-if="pastePreview" class="paste-result">
        <div class="paste-stage">
          <SvgGlyph :svg="pastePreview.sanitizedSvg" :preserve-color="pastePreview.isMulticolor" />
        </div>
        <div class="paste-fields">
          <RInput v-model="pasteSlug" label="英文标识" placeholder="例如：home-fill" />
          <RInput v-model="pasteName" label="显示名称" placeholder="例如：实心首页" />
          <div class="ir-tags">
            <RTag v-if="pastePreview.isMulticolor" variant="amber">多色 · 默认仅 SVG</RTag>
            <RTag v-if="pastePreview.slugConflict" variant="danger">标识已存在（将覆盖）</RTag>
            <RTag v-if="pastePreview.historyReuse" variant="blue">复用历史标识</RTag>
            <RTag v-if="pastePreview.duplicateGraphic" variant="warn">图形重复</RTag>
          </div>
        </div>
      </div>
    </div>

    <!-- TAB 3: External Icon Library -->
    <div v-else class="tab-pane">
      <!-- Compact single-row toolbar -->
      <div class="ext-bar">
        <div class="ext-select">
          <RSelect
            v-model="selectedSourceId"
            :options="sourceOptions"
            size="sm"
            :disabled="sourcesLoading"
            aria-label="外部图标来源"
          />
        </div>

        <input
          v-model="extQuery"
          type="search"
          class="input ext-search"
          placeholder="输入英文关键词搜索（如 home / search）…"
          @keydown.enter="searchExternal"
        />

        <RButton variant="primary" :disabled="extSearching" @click="searchExternal">
          {{ extSearching ? '检索中…' : '搜索' }}
        </RButton>

        <RButton
          variant="ink"
          @click="customOpen = !customOpen; if (customOpen && catalogItems.length === 0) void loadCatalog()"
        >
          + 自定义图库
        </RButton>
      </div>

      <!-- Dismissible privacy notice -->
      <div v-if="needsPrivacyNotice" class="privacy-strip">
        <span>联网检索会向外部在线图标服务发送搜索关键词，不会上传项目内任何私有图标数据。</span>
        <button type="button" class="btn btn-sm" @click="dismissPrivacy">知道了</button>
      </div>

      <!-- Custom Library Inline Panel -->
      <div v-if="customOpen" class="custom-panel">
        <div class="custom-tabs">
          <button
            type="button"
            class="seg-btn"
            :class="{ active: customTab === 'iconify' }"
            @click="customTab = 'iconify'"
          >
            开源图标集目录
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: customTab === 'url' }"
            @click="customTab = 'url'"
          >
            在线地址
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: customTab === 'file' }"
            @click="customTab = 'file'"
          >
            本地 JSON / ZIP
          </button>
          <button type="button" class="btn btn-sm" style="margin-left: auto" @click="customOpen = false">
            收起
          </button>
        </div>

        <div v-if="customError" class="form-error">{{ customError }}</div>

        <div v-if="customTab === 'iconify'" class="custom-body">
          <div style="display: flex; gap: 8px">
            <input
              v-model="catalogQuery"
              class="input"
              placeholder="筛选图标集（如 lucide、tabler、mdi）"
              @keydown.enter="loadCatalog"
            />
            <RButton :disabled="catalogLoading" @click="loadCatalog">
              {{ catalogLoading ? '加载中…' : '查找' }}
            </RButton>
          </div>
          <div class="catalog-list">
            <div v-for="item in catalogItems" :key="item.prefix" class="catalog-row">
              <div>
                <strong>{{ item.name }}</strong>
                <span class="mono" style="margin-left: 6px; font-size: 11px; color: var(--ink-3)">
                  {{ item.prefix }} · {{ item.total }} 枚 · {{ item.license }}
                </span>
              </div>
              <RButton
                size="sm"
                :variant="item.enabled ? 'default' : 'primary'"
                :disabled="item.enabled || enablingPrefix === item.prefix"
                @click="enableIconifyPrefix(item.prefix)"
              >
                {{ item.enabled ? '已启用' : enablingPrefix === item.prefix ? '启用中…' : '启用' }}
              </RButton>
            </div>
          </div>
        </div>

        <div v-else-if="customTab === 'url'" class="custom-body">
          <div style="display: flex; gap: 8px">
            <input
              v-model="customUrl"
              class="input"
              placeholder="https://example.com/icon-library"
            />
            <RButton variant="primary" :disabled="customBusy" @click="addCustomUrl">
              {{ customBusy ? '接入中…' : '校验并接入' }}
            </RButton>
          </div>
        </div>

        <div v-else class="custom-body">
          <input
            ref="customFileInput"
            type="file"
            accept=".json,.zip"
            class="visually-hidden"
            @change="onCustomFileUpload"
          />
          <RButton :disabled="customBusy" @click="customFileInput?.click()">
            {{ customBusy ? '导入中…' : '选择本地 JSON 或 ZIP 图标库文件' }}
          </RButton>
        </div>
      </div>

      <div v-if="extError" class="form-error">{{ extError }}</div>

      <!-- 3-Column External Icons Matrix -->
      <div v-if="extResults.length > 0" class="ext-grid">
        <button
          v-for="icon in extResults"
          :key="`${icon.sourceId}:${icon.iconKey}`"
          type="button"
          class="ext-cell"
          :class="{ picked: cartKeySet.has(`${icon.sourceId}:${icon.iconKey}`) }"
          @click="toggleCartItem(icon)"
        >
          <span class="ext-ico">
            <SvgGlyph v-if="icon.svg" :svg="icon.svg" />
          </span>
          <span class="ext-name">{{ icon.displayName || icon.iconKey }}</span>
          <span class="mono ext-meta">
            {{ cartKeySet.has(`${icon.sourceId}:${icon.iconKey}`) ? '✓ 已选' : icon.sourceCode }}
          </span>
        </button>
      </div>
      <div v-else-if="!extSearching" class="ext-empty">
        <span class="mono" style="color: var(--ink-3)">
          {{
            visibleSources.length === 0
              ? '请先点击「+ 自定义图库」启用 Iconify 集合或上传本地图标库'
              : '输入关键词开始搜索外部图标'
          }}
        </span>
      </div>
    </div>

    <template #footer>
      <RButton @click="emit('close')">取消</RButton>
      <RButton
        v-if="activeTab === 'upload'"
        variant="primary"
        :disabled="validLocalItems.length === 0 || localCommitting"
        @click="commitLocalImports"
      >
        {{ localCommitting ? '导入中…' : `确认导入 (${validLocalItems.length})` }}
      </RButton>
      <RButton
        v-else-if="activeTab === 'paste'"
        variant="primary"
        :disabled="!pastePreview || !pasteSlug.trim() || pasteBusy"
        @click="commitPaste"
      >
        {{ pasteBusy ? '导入中…' : '确认导入' }}
      </RButton>
      <RButton
        v-else
        variant="primary"
        :disabled="extCart.length === 0 || extCommitting"
        @click="commitExternalCart"
      >
        {{ extCommitting ? '引入中…' : `确认引入 (${extCart.length})` }}
      </RButton>
    </template>
  </RDrawer>
</template>

<style scoped>
.add-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.group-picker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.gp-label {
  font-size: 12px;
  color: var(--ink-3);
  white-space: nowrap;
}

.gp-select {
  width: auto;
  min-width: 130px;
  min-height: 30px;
  padding: 4px 8px;
}

.tab-pane {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.drop-zone {
  border: 1.5px dashed var(--line-strong);
  background: var(--bg-subtle);
  padding: 36px 24px;
  text-align: center;
  cursor: pointer;
  transition: all 0.14s;
}

.drop-zone:hover,
.drop-zone.dragging {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.drop-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.drop-sub {
  margin-top: 6px;
  font-size: 12px;
  color: var(--ink-2);
}

.import-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
  border-right: 1px solid var(--line);
}

.import-row {
  display: grid;
  grid-template-columns: 44px 1fr auto;
  gap: 12px;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}

.import-row.bad {
  background: var(--danger-soft);
}

.ir-preview {
  width: 44px;
  height: 44px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 8px;
  display: grid;
  place-items: center;
}

.ir-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.ir-inputs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.ir-in {
  min-height: 30px;
  padding: 4px 8px;
  font-size: 12px;
}

.ir-tags {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.ir-err {
  font-size: 12px;
  color: var(--danger);
}

.paste-result {
  display: grid;
  grid-template-columns: 112px 1fr;
  gap: 16px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 14px;
}

.paste-stage {
  width: 112px;
  height: 112px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  padding: 20px;
  display: grid;
  place-items: center;
}

.paste-fields {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ext-bar {
  display: grid;
  grid-template-columns: 165px 1fr auto auto;
  gap: 8px;
}

.ext-select,
.ext-search {
  min-height: 32px;
}

.privacy-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  background: var(--accent-soft);
  border: 1px solid rgba(var(--accent-rgb), 0.25);
  border-left: 3px solid var(--accent);
  font-size: 11.5px;
  color: var(--ink);
}

.custom-panel {
  border: 1px solid var(--line-strong);
  background: var(--bg-subtle);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.custom-tabs {
  display: flex;
  align-items: center;
  gap: 0;
  border-bottom: 1px solid var(--line);
  padding-bottom: 8px;
}

.custom-tabs .seg-btn {
  border: 1px solid var(--line);
  border-right: none;
  background: var(--bg);
}

.custom-tabs .seg-btn:last-of-type {
  border-right: 1px solid var(--line);
}

.custom-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.catalog-list {
  max-height: 190px;
  overflow-y: auto;
  border: 1px solid var(--line);
  background: var(--bg);
}

.catalog-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
}

.catalog-row:last-child {
  border-bottom: none;
}

.ext-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--line);
  border-left: 1px solid var(--line);
  max-height: 360px;
  overflow-y: auto;
}

.ext-cell {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 14px 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  background: var(--bg);
  transition: all 0.12s;
}

.ext-cell:hover {
  background: var(--bg-subtle);
}

.ext-cell.picked {
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 2px var(--accent);
}

.ext-ico {
  width: 24px;
  height: 24px;
  color: var(--ink);
  display: inline-flex;
}

.ext-name {
  font-size: 11.5px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ext-meta {
  font-size: 10px;
  color: var(--accent);
}

.ext-empty {
  border: 1px dashed var(--line);
  padding: 40px 20px;
  text-align: center;
}

@media (max-width: 680px) {
  .ext-bar {
    grid-template-columns: 1fr;
  }

  .ext-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
