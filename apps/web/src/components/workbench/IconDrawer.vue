<script setup lang="ts">
import {
  DEFAULT_TRANSFORM,
  iconSlugSchema,
  type GroupItem,
  type IconItem,
  type IconMode,
  type IconTransform,
  type ProjectSummary,
  type SlugHistoryInfo,
  type UpdateIconInput,
} from '@rinova/shared';
import { computed, reactive, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { saveBlob } from '../../utils/download';
import { formatDateTime, formatUnicode } from '../../utils/format';
import {
  formatTransformSummary,
  getDrawerPreview,
  getIconPreview,
  isDefaultTransform,
  isSameTransform,
} from '../../utils/preview';
import { parseKeywordsInput } from '../../utils/svg';
import RButton from '../base/RButton.vue';
import RDrawer from '../base/RDrawer.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = defineProps<{
  open: boolean;
  projectId: string;
  iconId: string | null;
  project: ProjectSummary | null;
  groups: GroupItem[];
}>();

const emit = defineEmits<{
  close: [];
  updated: [icon: IconItem];
  deleted: [iconId: string];
}>();

const toast = useToastStore();

type ConflictOperation =
  | 'metadata'
  | 'transform'
  | 'reset'
  | 'mono-confirm'
  | 'mode'
  | 'delete'
  | 'replace';

interface ConflictState {
  operation: ConflictOperation;
  current: IconItem;
  message: string;
  modeTarget?: IconMode;
}

interface PendingReplace {
  svg: string;
  fileName: string;
  sanitizedSvg: string;
  isMulticolor: boolean;
}

const icon = ref<IconItem | null>(null);
const loading = ref(false);
const loadError = ref('');
const activeView = ref<'font' | 'original'>('font');

const form = reactive({
  slug: '',
  displayName: '',
  keywordsInput: '',
  groupId: '',
});
const fieldErrors = reactive({
  slug: '',
  displayName: '',
  keywords: '',
  general: '',
});

const draftTransform = ref<IconTransform>({ ...DEFAULT_TRANSFORM });
const savingInfo = ref(false);
const savingTransform = ref(false);
const transformError = ref('');
const actionError = ref('');
const modeBusy = ref(false);
const historyReuse = ref<SlugHistoryInfo | null>(null);
const confirmHistoryReuse = ref(false);

const monoPreview = ref<string | null>(null);
const monoPreviewLoading = ref(false);
const monoError = ref('');

const conflict = ref<ConflictState | null>(null);
const resolvingConflict = ref(false);

const deleteOpen = ref(false);
const deleteBusy = ref(false);

const replaceInput = ref<HTMLInputElement | null>(null);
const replaceAnalyzing = ref(false);
const replaceError = ref('');
const pendingReplace = ref<PendingReplace | null>(null);
const replaceConfirmOpen = ref(false);
const replaceBusy = ref(false);

const downloading = ref<'adjusted' | 'original' | null>(null);

let loadSeq = 0;
let monoSeq = 0;
let replaceSeq = 0;

const editable = computed(() => Boolean(icon.value) && props.project?.status === 'active');
const prefix = computed(() => props.project?.fontConfig.prefix ?? 'icon-');
const baseClass = computed(() => props.project?.fontConfig.baseClass ?? 'iconfont');
const drawerTitle = computed(() =>
  icon.value ? icon.value.displayName || icon.value.slug : '图标详情',
);
const monoNeedsConfirm = computed(() => {
  if (!icon.value || !icon.value.isMulticolor) {
    return false;
  }
  return !icon.value.monochromeSvg || icon.value.monochromeStale;
});
const hasFreshMonochrome = computed(
  () => Boolean(icon.value?.monochromeSvg) && !icon.value?.monochromeStale,
);
const transformDirty = computed(() =>
  icon.value ? !isSameTransform(draftTransform.value, icon.value.transform) : false,
);
const formDirty = computed(() => {
  if (!icon.value) {
    return false;
  }
  return (
    form.slug.trim() !== icon.value.slug ||
    form.displayName.trim() !== icon.value.displayName ||
    JSON.stringify(parseKeywordsInput(form.keywordsInput)) !==
      JSON.stringify(icon.value.keywords) ||
    (form.groupId || null) !== icon.value.groupId
  );
});
const preview = computed(() =>
  icon.value ? getDrawerPreview(icon.value, draftTransform.value, activeView.value) : null,
);
const serverPreview = computed(() =>
  conflict.value ? getIconPreview(conflict.value.current) : null,
);
const pendingReplacePreview = computed(() =>
  pendingReplace.value
    ? { svg: pendingReplace.value.sanitizedSvg, preserveColor: pendingReplace.value.isMulticolor }
    : null,
);
const codeSnippet = computed(() => {
  if (!icon.value) {
    return '';
  }
  if (icon.value.mode === 'font') {
    return `<i class="${baseClass.value} ${prefix.value}${icon.value.slug}"></i>\n/* Unicode: ${formatUnicode(icon.value.unicode)} */`;
  }
  const alt = escapeHtml(icon.value.displayName || icon.value.slug);
  return `<!-- 仅 SVG 输出，不生成字体字形 -->\n<img src="svg/${icon.value.slug}.svg" alt="${alt}" />`;
});
const primarySvgOnlyActionLabel = computed(() => {
  if (!icon.value) {
    return '';
  }
  if (icon.value.unicode !== null) {
    return `恢复为字体图标（沿用 ${formatUnicode(icon.value.unicode)}）`;
  }
  return '设为字体图标（按需分配 Unicode）';
});

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function syncForm(next: IconItem): void {
  form.slug = next.slug;
  form.displayName = next.displayName;
  form.keywordsInput = next.keywords.join(', ');
  form.groupId = next.groupId ?? '';
}

function clearMessages(): void {
  fieldErrors.slug = '';
  fieldErrors.displayName = '';
  fieldErrors.keywords = '';
  fieldErrors.general = '';
  transformError.value = '';
  actionError.value = '';
  replaceError.value = '';
  monoError.value = '';
  historyReuse.value = null;
  confirmHistoryReuse.value = false;
}

function resetTransient(): void {
  icon.value = null;
  loadError.value = '';
  activeView.value = 'font';
  draftTransform.value = { ...DEFAULT_TRANSFORM };
  monoPreview.value = null;
  monoPreviewLoading.value = false;
  conflict.value = null;
  deleteOpen.value = false;
  deleteBusy.value = false;
  replaceConfirmOpen.value = false;
  pendingReplace.value = null;
  replaceBusy.value = false;
  replaceAnalyzing.value = false;
  savingInfo.value = false;
  savingTransform.value = false;
  modeBusy.value = false;
  downloading.value = null;
  clearMessages();
}

function applyLoadedIcon(next: IconItem): void {
  icon.value = next;
  syncForm(next);
  draftTransform.value = { ...next.transform };
  clearMessages();
  conflict.value = null;
  void refreshMonoPreview(next);
}

function applyUpdatedIcon(
  next: IconItem,
  options: { syncForm?: boolean; syncTransform?: boolean; syncMonoPreview?: boolean } = {},
): void {
  icon.value = next;
  if (options.syncForm) {
    syncForm(next);
    historyReuse.value = null;
    confirmHistoryReuse.value = false;
  }
  if (options.syncTransform) {
    draftTransform.value = { ...next.transform };
  }
  if (options.syncMonoPreview !== false) {
    void refreshMonoPreview(next);
  }
}

async function loadIcon(): Promise<void> {
  if (!props.open || !props.iconId) {
    return;
  }
  const seq = loadSeq + 1;
  loadSeq = seq;
  loading.value = true;
  loadError.value = '';
  try {
    const response = await projectsApi.getIcon(props.projectId, props.iconId);
    if (seq !== loadSeq) {
      return;
    }
    applyLoadedIcon(response.icon);
  } catch (caught) {
    if (seq === loadSeq) {
      loadError.value = caught instanceof ApiError ? caught.message : '加载图标失败，请稍后重试';
    }
  } finally {
    if (seq === loadSeq) {
      loading.value = false;
    }
  }
}

watch(
  () => [props.open, props.iconId] as const,
  ([open]) => {
    if (open) {
      resetTransient();
      void loadIcon();
    } else {
      loadSeq += 1;
      monoSeq += 1;
      replaceSeq += 1;
      resetTransient();
    }
  },
  { immediate: true },
);

async function refreshMonoPreview(target: IconItem | null = icon.value): Promise<void> {
  const seq = monoSeq + 1;
  monoSeq = seq;
  if (!target || !target.isMulticolor) {
    monoPreview.value = null;
    monoPreviewLoading.value = false;
    monoError.value = '';
    return;
  }
  monoPreviewLoading.value = true;
  monoError.value = '';
  try {
    const response = await projectsApi.previewMonochrome(props.projectId, target.id);
    if (seq !== monoSeq) {
      return;
    }
    monoPreview.value = response.previewSvg;
  } catch (caught) {
    if (seq === monoSeq) {
      monoPreview.value = null;
      monoError.value = caught instanceof ApiError ? caught.message : '单色预览失败，请稍后重试';
    }
  } finally {
    if (seq === monoSeq) {
      monoPreviewLoading.value = false;
    }
  }
}

function parseCurrentIcon(details: unknown): IconItem | null {
  if (!details || typeof details !== 'object') {
    return null;
  }
  const current = (details as { current?: unknown }).current;
  if (!current || typeof current !== 'object') {
    return null;
  }
  const candidate = current as Partial<IconItem>;
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.slug !== 'string' ||
    typeof candidate.version !== 'number'
  ) {
    return null;
  }
  return current as IconItem;
}

function parseSlugHistory(details: unknown): SlugHistoryInfo | null {
  if (!details || typeof details !== 'object') {
    return null;
  }
  const history = (details as { history?: unknown }).history;
  if (!history || typeof history !== 'object') {
    return null;
  }
  const candidate = history as Partial<SlugHistoryInfo>;
  if (typeof candidate.slug !== 'string' || typeof candidate.lastSvg !== 'string') {
    return null;
  }
  return history as SlugHistoryInfo;
}

function mapValidationErrors(details: unknown): boolean {
  if (!Array.isArray(details)) {
    return false;
  }
  let mapped = false;
  for (const issue of details) {
    const path = String((issue as { path?: unknown }).path ?? '');
    const message = String((issue as { message?: unknown }).message ?? '参数不合法');
    if (path === 'slug') {
      fieldErrors.slug = message;
      mapped = true;
    } else if (path === 'displayName') {
      fieldErrors.displayName = message;
      mapped = true;
    } else if (path === 'keywords') {
      fieldErrors.keywords = message;
      mapped = true;
    }
  }
  return mapped;
}

function handleMutationError(caught: unknown, operation: ConflictOperation): void {
  if (caught instanceof ApiError) {
    if (caught.code === 'ICON_CONFLICT') {
      const current = parseCurrentIcon(caught.details);
      if (current) {
        conflict.value = { operation, current, message: caught.message };
        return;
      }
    }
    if (operation === 'metadata') {
      if (caught.code === 'SLUG_HISTORY_CONFIRMATION_REQUIRED') {
        const history = parseSlugHistory(caught.details);
        if (history) {
          historyReuse.value = history;
          confirmHistoryReuse.value = false;
          fieldErrors.slug = '该英文标识曾被历史图标使用，请核对旧图后确认复用';
          return;
        }
      }
      if (caught.code === 'ICON_SLUG_CONFLICT') {
        fieldErrors.slug = caught.message;
        return;
      }
      if (caught.code === 'VALIDATION_ERROR' && mapValidationErrors(caught.details)) {
        return;
      }
      fieldErrors.general = caught.message;
      return;
    }
    if (operation === 'mono-confirm') {
      monoError.value = caught.message;
      return;
    }
    if (operation === 'replace') {
      replaceError.value = caught.message;
      return;
    }
    if (operation === 'transform' || operation === 'reset') {
      transformError.value = caught.message;
      return;
    }
    actionError.value = caught.message;
    return;
  }
  if (operation === 'mono-confirm') {
    monoError.value = '操作失败，请稍后重试';
  } else if (operation === 'replace') {
    replaceError.value = '操作失败，请稍后重试';
  } else if (operation === 'transform' || operation === 'reset') {
    transformError.value = '操作失败，请稍后重试';
  } else {
    actionError.value = '操作失败，请稍后重试';
  }
}

function onSlugFieldInput(value: string): void {
  form.slug = value;
  fieldErrors.slug = '';
  historyReuse.value = null;
  confirmHistoryReuse.value = false;
}

async function saveInfo(options?: {
  expectedVersion?: number;
  confirmHistoryReuse?: boolean;
}): Promise<void> {
  if (!icon.value || !editable.value) {
    return;
  }
  fieldErrors.slug = '';
  fieldErrors.displayName = '';
  fieldErrors.keywords = '';
  fieldErrors.general = '';
  const payload: UpdateIconInput = {
    expectedVersion: options?.expectedVersion ?? icon.value.version,
  };
  let hasChange = false;
  const slugValue = form.slug.trim();
  if (slugValue !== icon.value.slug) {
    const parsed = iconSlugSchema.safeParse(slugValue);
    if (!parsed.success) {
      fieldErrors.slug = parsed.error.issues[0]?.message ?? '英文标识格式不合法';
      return;
    }
    payload.slug = parsed.data;
    hasChange = true;
  }
  const displayName = form.displayName.trim();
  if (displayName !== icon.value.displayName) {
    payload.displayName = displayName;
    hasChange = true;
  }
  const keywords = parseKeywordsInput(form.keywordsInput);
  if (JSON.stringify(keywords) !== JSON.stringify(icon.value.keywords)) {
    payload.keywords = keywords;
    hasChange = true;
  }
  const groupId = form.groupId || null;
  if (groupId !== icon.value.groupId) {
    payload.groupId = groupId;
    hasChange = true;
  }
  if (!hasChange) {
    toast.show('没有需要保存的信息修改');
    return;
  }
  if (options?.confirmHistoryReuse || confirmHistoryReuse.value) {
    payload.confirmHistoryReuse = true;
  }
  savingInfo.value = true;
  try {
    const response = await projectsApi.updateIcon(props.projectId, icon.value.id, payload);
    applyUpdatedIcon(response.icon, {
      syncForm: true,
      syncTransform: false,
      syncMonoPreview: false,
    });
    emit('updated', response.icon);
    toast.show('已保存图标信息');
  } catch (caught) {
    handleMutationError(caught, 'metadata');
  } finally {
    savingInfo.value = false;
  }
}

function adjustOffset(deltaX: number, deltaY: number): void {
  const clamp = (value: number) => Math.max(-100, Math.min(100, Math.round(value * 10) / 10));
  draftTransform.value.offsetX = clamp(draftTransform.value.offsetX + deltaX);
  draftTransform.value.offsetY = clamp(draftTransform.value.offsetY + deltaY);
}

function onScaleInput(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  if (Number.isFinite(value)) {
    draftTransform.value.scale = value;
  }
}

function rotateClockwise(): void {
  const next = (draftTransform.value.rotate + 90) % 360;
  draftTransform.value.rotate = next as IconTransform['rotate'];
}

function toggleFlipH(): void {
  draftTransform.value.flipH = !draftTransform.value.flipH;
}

function toggleFlipV(): void {
  draftTransform.value.flipV = !draftTransform.value.flipV;
}

function cancelTransformDraft(): void {
  if (icon.value) {
    draftTransform.value = { ...icon.value.transform };
  }
}

async function saveTransform(expectedVersion?: number): Promise<void> {
  if (!icon.value || !editable.value) {
    return;
  }
  if (expectedVersion === undefined && !transformDirty.value) {
    toast.show('图形微调没有变化');
    return;
  }
  transformError.value = '';
  savingTransform.value = true;
  try {
    const response = await projectsApi.updateTransform(props.projectId, icon.value.id, {
      transform: { ...draftTransform.value },
      expectedVersion: expectedVersion ?? icon.value.version,
    });
    applyUpdatedIcon(response.icon, {
      syncForm: false,
      syncTransform: true,
      syncMonoPreview: false,
    });
    emit('updated', response.icon);
    toast.show('已保存图形微调');
  } catch (caught) {
    handleMutationError(caught, 'transform');
  } finally {
    savingTransform.value = false;
  }
}

async function resetTransform(expectedVersion?: number): Promise<void> {
  if (!icon.value || !editable.value) {
    return;
  }
  if (expectedVersion === undefined && isDefaultTransform(icon.value.transform)) {
    draftTransform.value = { ...DEFAULT_TRANSFORM };
    toast.show('已恢复默认图形调整');
    return;
  }
  transformError.value = '';
  savingTransform.value = true;
  try {
    const response = await projectsApi.resetTransform(props.projectId, icon.value.id, {
      expectedVersion: expectedVersion ?? icon.value.version,
    });
    applyUpdatedIcon(response.icon, {
      syncForm: false,
      syncTransform: true,
      syncMonoPreview: false,
    });
    emit('updated', response.icon);
    toast.show('已恢复默认图形调整');
  } catch (caught) {
    handleMutationError(caught, 'reset');
  } finally {
    savingTransform.value = false;
  }
}

async function confirmMonochromeAction(expectedVersion?: number): Promise<void> {
  if (!icon.value || !editable.value) {
    return;
  }
  modeBusy.value = true;
  monoError.value = '';
  actionError.value = '';
  try {
    const response = await projectsApi.confirmMonochrome(props.projectId, icon.value.id, {
      expectedVersion: expectedVersion ?? icon.value.version,
    });
    applyUpdatedIcon(response.icon, {
      syncForm: false,
      syncTransform: false,
      syncMonoPreview: false,
    });
    if (response.icon.monochromeSvg) {
      monoPreview.value = response.icon.monochromeSvg;
    }
    emit('updated', response.icon);
    toast.show(
      response.icon.unicode !== null
        ? `已确认单色转换，Unicode ${formatUnicode(response.icon.unicode)}`
        : '已确认单色转换',
    );
  } catch (caught) {
    handleMutationError(caught, 'mono-confirm');
  } finally {
    modeBusy.value = false;
  }
}

async function switchMode(
  target: IconMode,
  expectedVersion?: number,
): Promise<void> {
  if (!icon.value || !editable.value) {
    return;
  }
  if (
    target === 'font' &&
    icon.value.isMulticolor &&
    (!icon.value.monochromeSvg || icon.value.monochromeStale)
  ) {
    actionError.value = '多色图标需先确认单色转换后才能设为字体图标';
    return;
  }
  modeBusy.value = true;
  actionError.value = '';
  try {
    const response = await projectsApi.setIconMode(props.projectId, icon.value.id, {
      mode: target,
      expectedVersion: expectedVersion ?? icon.value.version,
    });
    applyUpdatedIcon(response.icon, {
      syncForm: false,
      syncTransform: false,
      syncMonoPreview: false,
    });
    emit('updated', response.icon);
    toast.show(
      target === 'svg-only'
        ? '已改为「仅 SVG」，原编码永久保留'
        : '已设为字体图标',
    );
  } catch (caught) {
    if (caught instanceof ApiError && caught.code === 'ICON_CONFLICT') {
      const current = parseCurrentIcon(caught.details);
      if (current) {
        conflict.value = {
          operation: 'mode',
          current,
          message: caught.message,
          modeTarget: target,
        };
        return;
      }
    }
    handleMutationError(caught, 'mode');
  } finally {
    modeBusy.value = false;
  }
}

function primarySvgOnlyAction(): void {
  if (!icon.value) {
    return;
  }
  if (icon.value.isMulticolor && (!icon.value.monochromeSvg || icon.value.monochromeStale)) {
    void confirmMonochromeAction();
    return;
  }
  void switchMode('font');
}

async function download(variant: 'adjusted' | 'original'): Promise<void> {
  if (!icon.value) {
    return;
  }
  downloading.value = variant;
  actionError.value = '';
  try {
    const response = await projectsApi.downloadIconSvg(props.projectId, icon.value.id, variant);
    const fallback =
      variant === 'original'
        ? `${icon.value.slug}-draft-original.svg`
        : `${icon.value.slug}-draft.svg`;
    saveBlob(response.blob, response.filename ?? fallback);
    toast.show(variant === 'original' ? '已下载原始 SVG' : '已下载调整后 SVG');
  } catch (caught) {
    actionError.value = caught instanceof ApiError ? caught.message : '下载失败，请稍后重试';
  } finally {
    downloading.value = null;
  }
}

async function copyCode(): Promise<void> {
  try {
    await navigator.clipboard.writeText(codeSnippet.value);
    toast.show('已复制引用代码');
  } catch {
    toast.show('复制失败，请手动选择代码复制', 'danger');
  }
}

function askReplace(): void {
  if (!editable.value || replaceAnalyzing.value) {
    return;
  }
  replaceError.value = '';
  replaceInput.value?.click();
}

async function onReplaceFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !icon.value) {
    return;
  }
  replaceError.value = '';
  if (!file.name.toLowerCase().endsWith('.svg')) {
    replaceError.value = '仅支持 .svg 文件';
    return;
  }
  if (file.size > 2_000_000) {
    replaceError.value = 'SVG 文件过大，请精简后重试（上限 2 MB）';
    return;
  }
  const seq = replaceSeq + 1;
  replaceSeq = seq;
  replaceAnalyzing.value = true;
  try {
    const raw = await file.text();
    const response = await projectsApi.analyzeImport(props.projectId, {
      svg: raw,
      fileName: file.name,
    });
    if (seq !== replaceSeq) {
      return;
    }
    pendingReplace.value = {
      svg: raw,
      fileName: file.name,
      sanitizedSvg: response.analysis.sanitizedSvg,
      isMulticolor: response.analysis.isMulticolor,
    };
    replaceConfirmOpen.value = true;
  } catch (caught) {
    if (seq === replaceSeq) {
      replaceError.value = caught instanceof ApiError ? caught.message : 'SVG 检查失败，请稍后重试';
    }
  } finally {
    if (seq === replaceSeq) {
      replaceAnalyzing.value = false;
    }
  }
}

function cancelReplaceConfirm(): void {
  if (replaceBusy.value) {
    return;
  }
  replaceConfirmOpen.value = false;
  pendingReplace.value = null;
  replaceError.value = '';
}

async function confirmReplaceAction(expectedVersion?: number): Promise<void> {
  if (!icon.value || !pendingReplace.value || !editable.value) {
    return;
  }
  replaceBusy.value = true;
  replaceError.value = '';
  try {
    const response = await projectsApi.replaceIcon(props.projectId, icon.value.id, {
      svg: pendingReplace.value.svg,
      fileName: pendingReplace.value.fileName,
      expectedVersion: expectedVersion ?? icon.value.version,
    });
    applyUpdatedIcon(response.icon, {
      syncForm: true,
      syncTransform: true,
      syncMonoPreview: true,
    });
    replaceConfirmOpen.value = false;
    pendingReplace.value = null;
    emit('updated', response.icon);
    toast.show('已替换原图，图形微调已重置');
  } catch (caught) {
    if (caught instanceof ApiError && caught.code === 'ICON_CONFLICT') {
      replaceConfirmOpen.value = false;
      handleMutationError(caught, 'replace');
      return;
    }
    handleMutationError(caught, 'replace');
  } finally {
    replaceBusy.value = false;
  }
}

function askDelete(): void {
  if (editable.value) {
    deleteOpen.value = true;
  }
}

async function confirmDeleteAction(expectedVersion?: number): Promise<void> {
  if (!icon.value || !editable.value) {
    return;
  }
  deleteBusy.value = true;
  actionError.value = '';
  try {
    const deletedId = icon.value.id;
    const deletedSlug = icon.value.slug;
    await projectsApi.deleteIcon(
      props.projectId,
      deletedId,
      expectedVersion ?? icon.value.version,
    );
    deleteOpen.value = false;
    emit('deleted', deletedId);
    emit('close');
    toast.show(`已从草稿删除 ${deletedSlug}，已分配编码占用保留`);
  } catch (caught) {
    deleteOpen.value = false;
    handleMutationError(caught, 'delete');
  } finally {
    deleteBusy.value = false;
  }
}

function adoptServerVersion(): void {
  const state = conflict.value;
  if (!state) {
    return;
  }
  conflict.value = null;
  applyLoadedIcon(state.current);
  emit('updated', state.current);
  toast.show('已采用服务器最新版本');
}

async function keepLocalAndRetry(): Promise<void> {
  const state = conflict.value;
  if (!state) {
    return;
  }
  conflict.value = null;
  resolvingConflict.value = true;
  const current = state.current;
  icon.value = current;
  emit('updated', current);
  try {
    if (state.operation === 'metadata') {
      await saveInfo({ expectedVersion: current.version });
    } else if (state.operation === 'transform') {
      await saveTransform(current.version);
    } else if (state.operation === 'reset') {
      await resetTransform(current.version);
    } else if (state.operation === 'mono-confirm') {
      await confirmMonochromeAction(current.version);
    } else if (state.operation === 'mode') {
      await switchMode(state.modeTarget ?? (current.mode === 'font' ? 'svg-only' : 'font'), current.version);
    } else if (state.operation === 'delete') {
      await confirmDeleteAction(current.version);
    } else if (state.operation === 'replace') {
      await confirmReplaceAction(current.version);
    }
  } finally {
    resolvingConflict.value = false;
  }
}
</script>

<template>
  <RDrawer :open="open" :title="drawerTitle" @close="emit('close')">
    <div v-if="loading" class="mono field-hint">LOADING ICON...</div>
    <div v-else-if="loadError" class="form-error" role="alert">{{ loadError }}</div>

    <template v-else-if="icon">
      <div class="drawer-meta">
        <span class="mono drawer-ident">.{{ prefix }}{{ icon.slug }}</span>
        <span class="mono drawer-code">
          {{ icon.mode === 'font' ? formatUnicode(icon.unicode) : 'SVG ONLY' }}
        </span>
        <span v-if="icon.isMulticolor" class="tag tag-warn">多色</span>
        <span v-if="icon.mode === 'font'" class="tag tag-blue">字体</span>
        <span v-else class="tag">仅 SVG</span>
      </div>

      <div v-if="!editable" class="archive-note mono">
        PROJECT ARCHIVED · 只读模式：可查看、复制代码与下载 SVG
      </div>

      <div v-if="conflict" class="card-box conflict-card">
        <div class="mono conflict-title">SAVE CONFLICT · {{ conflict.message }}</div>
        <p class="field-hint">
          本页编辑基于 v{{ icon.version }}，服务器当前为 v{{ conflict.current.version }}。请对照后选择采用服务器版本，或保留本次修改覆盖。
        </p>
        <div class="conflict-previews">
          <div class="preview-stack">
            <div class="conflict-preview">
              <SvgGlyph
                v-if="preview"
                :svg="preview.svg"
                :preserve-color="preview.preserveColor"
              />
            </div>
            <span class="mono preview-caption">本地修改</span>
          </div>
          <div class="preview-stack">
            <div class="conflict-preview">
              <SvgGlyph
                v-if="serverPreview"
                :svg="serverPreview.svg"
                :preserve-color="serverPreview.preserveColor"
              />
            </div>
            <span class="mono preview-caption">服务器 v{{ conflict.current.version }}</span>
          </div>
        </div>
        <div class="mono conflict-current">
          服务器：{{ conflict.current.displayName || conflict.current.slug }} · .{{ prefix }}{{ conflict.current.slug }} ·
          {{ conflict.current.mode === 'font' ? formatUnicode(conflict.current.unicode) : 'SVG ONLY' }}
        </div>
        <div class="conflict-actions">
          <RButton size="sm" :disabled="resolvingConflict" @click="adoptServerVersion">
            采用服务器版本
          </RButton>
          <RButton
            size="sm"
            variant="primary"
            :disabled="resolvingConflict"
            @click="keepLocalAndRetry"
          >
            {{ conflict.operation === 'delete' ? '以最新版本删除' : '保留我的修改并重试' }}
          </RButton>
        </div>
      </div>

      <div class="stage-head">
        <span class="mono field-label">OPTICAL STAGE · 165PX</span>
        <div class="view-toggle">
          <RButton
            size="sm"
            :variant="activeView === 'font' ? 'primary' : 'default'"
            @click="activeView = 'font'"
          >
            {{ icon.mode === 'font' ? '调整后 / 字体' : '调整后 SVG' }}
          </RButton>
          <RButton
            size="sm"
            :variant="activeView === 'original' ? 'primary' : 'default'"
            @click="activeView = 'original'"
          >
            原始 SVG
          </RButton>
        </div>
      </div>
      <div class="drawer-stage">
        <div class="stage-cross-h"></div>
        <div class="stage-cross-v"></div>
        <div v-if="preview" class="drawer-glyph">
          <SvgGlyph :svg="preview.svg" :preserve-color="preview.preserveColor" />
        </div>
      </div>
      <div class="mono stage-caption">
        <template v-if="activeView === 'original'">原始 SVG · 未应用图形微调</template>
        <template v-else>
          {{ icon.mode === 'font' ? '字体效果' : '调整后原色' }} · {{ formatTransformSummary(draftTransform) }}
          <template v-if="transformDirty"> · 未保存</template>
        </template>
      </div>

      <div class="drawer-section">
        <div class="section-title mono">ATTRIBUTES</div>
        <div class="grid-2">
          <RInput
            :model-value="form.slug"
            label="英文标识（唯一）"
            mono
            autocomplete="off"
            :disabled="!editable"
            :error="fieldErrors.slug"
            @update:model-value="onSlugFieldInput"
          />
          <RInput
            :model-value="form.displayName"
            label="显示名称（不改引用）"
            :disabled="!editable"
            :error="fieldErrors.displayName"
            @update:model-value="form.displayName = $event"
          />
        </div>
        <div class="field">
          <label class="field-label" for="drawer-keywords">搜索关键词（逗号分隔，不改引用）</label>
          <input
            id="drawer-keywords"
            v-model="form.keywordsInput"
            class="input"
            :class="{ 'has-error': Boolean(fieldErrors.keywords) }"
            :disabled="!editable"
            placeholder="例如：主页, 房子, house"
          />
          <span v-if="fieldErrors.keywords" class="field-error" role="alert">
            {{ fieldErrors.keywords }}
          </span>
        </div>
        <div class="grid-2">
          <div class="field">
            <label class="field-label" for="drawer-group">所属分组（单组）</label>
            <select id="drawer-group" v-model="form.groupId" class="select" :disabled="!editable">
              <option value="">未分组</option>
              <option v-for="group in groups" :key="group.id" :value="group.id">
                {{ group.name }}
              </option>
            </select>
          </div>
          <div class="field">
            <span class="field-label">原图</span>
            <div class="replace-row">
              <input
                ref="replaceInput"
                class="visually-hidden"
                type="file"
                accept=".svg,image/svg+xml"
                @change="onReplaceFileChange"
              />
              <RButton
                size="sm"
                :disabled="!editable || replaceAnalyzing"
                @click="askReplace"
              >
                {{ replaceAnalyzing ? 'CHECKING...' : '替换原图' }}
              </RButton>
              <span class="field-hint">保留标识与编码，重置微调</span>
            </div>
          </div>
        </div>
        <div v-if="replaceError" class="form-error" role="alert">{{ replaceError }}</div>

        <div v-if="historyReuse" class="item-conflict">
          <div class="history-row">
            <div class="history-preview">
              <SvgGlyph :svg="historyReuse.lastSvg" preserve-color />
            </div>
            <p class="field-hint">
              旧标识 <strong>{{ historyReuse.slug }}</strong> 曾被
              {{ historyReuse.fate === 'deleted' ? '删除' : '改名' }}，旧编码
              {{ historyReuse.lastUnicode === null ? '无' : formatUnicode(historyReuse.lastUnicode) }}
              不会转移；确认复用后旧 Class 可能指向新图形。
            </p>
          </div>
          <label class="check-line">
            <input v-model="confirmHistoryReuse" type="checkbox" />
            确认复用旧标识（不继承旧编码，保留历史记录）
          </label>
        </div>

        <div v-if="fieldErrors.general" class="form-error" role="alert">
          {{ fieldErrors.general }}
        </div>
        <div v-if="editable" class="section-actions">
          <RButton
            size="sm"
            variant="primary"
            :disabled="!formDirty || savingInfo"
            @click="saveInfo()"
          >
            {{ savingInfo ? 'SAVING...' : '保存图标信息' }}
          </RButton>
          <span v-if="formDirty" class="mono unsaved-note">有未保存修改</span>
        </div>
      </div>

      <div class="drawer-section">
        <div class="transform-head">
          <span class="section-title mono">SCALE / OFFSET / ROTATE</span>
          <span class="mono transform-summary">{{ formatTransformSummary(draftTransform) }}</span>
        </div>
        <input
          class="transform-range"
          type="range"
          min="60"
          max="140"
          step="1"
          :value="draftTransform.scale"
          :disabled="!editable"
          aria-label="等比缩放"
          @input="onScaleInput"
        />
        <div class="ctrl-grid">
          <button
            class="ctrl"
            type="button"
            :disabled="!editable"
            @click="adjustOffset(0, -2)"
          >
            ↑ 上移
          </button>
          <button
            class="ctrl"
            type="button"
            :disabled="!editable"
            @click="adjustOffset(0, 2)"
          >
            ↓ 下移
          </button>
          <button
            class="ctrl"
            type="button"
            :disabled="!editable"
            @click="adjustOffset(-2, 0)"
          >
            ← 左移
          </button>
          <button
            class="ctrl"
            type="button"
            :disabled="!editable"
            @click="adjustOffset(2, 0)"
          >
            → 右移
          </button>
          <button
            class="ctrl"
            type="button"
            :disabled="!editable"
            @click="draftTransform.offsetX = 0"
          >
            水平居中
          </button>
          <button
            class="ctrl"
            type="button"
            :disabled="!editable"
            @click="draftTransform.offsetY = 0"
          >
            垂直居中
          </button>
          <button class="ctrl" type="button" :disabled="!editable" @click="rotateClockwise">
            旋转 90°
          </button>
          <button
            class="ctrl"
            :class="{ active: draftTransform.flipH }"
            type="button"
            :disabled="!editable"
            @click="toggleFlipH"
          >
            水平翻转
          </button>
          <button
            class="ctrl"
            :class="{ active: draftTransform.flipV }"
            type="button"
            :disabled="!editable"
            @click="toggleFlipV"
          >
            垂直翻转
          </button>
        </div>
        <div v-if="editable" class="transform-actions">
          <RButton
            size="sm"
            variant="primary"
            :disabled="!transformDirty || savingTransform"
            @click="saveTransform()"
          >
            {{ savingTransform ? 'SAVING...' : '保存微调' }}
          </RButton>
          <RButton size="sm" :disabled="!transformDirty || savingTransform" @click="cancelTransformDraft">
            取消未保存更改
          </RButton>
          <span v-if="transformDirty" class="mono unsaved-note">预览已生效，保存后写入共享草稿</span>
        </div>
        <div v-if="transformError" class="form-error" role="alert">{{ transformError }}</div>
      </div>

      <div v-if="icon.isMulticolor" class="drawer-section mono-section">
        <div class="section-title mono">MONOCHROME CONVERSION</div>
        <div v-if="monoPreviewLoading" class="field-hint mono">生成单色预览中…</div>
        <div v-else-if="monoError" class="mono-error">
          <div class="form-error" role="alert">{{ monoError }}</div>
          <RButton size="sm" @click="refreshMonoPreview(icon)">重试预览</RButton>
        </div>
        <div v-else-if="monoPreview" class="mono-compare">
          <div class="preview-stack">
            <div class="mono-preview">
              <SvgGlyph :svg="icon.originalSvg" preserve-color />
            </div>
            <span class="mono preview-caption">原始 SVG</span>
          </div>
          <div class="preview-stack">
            <div class="mono-preview">
              <SvgGlyph :svg="monoPreview" />
            </div>
            <span class="mono preview-caption">单色效果</span>
          </div>
        </div>
        <p v-if="icon.monochromeStale" class="mono-warn">
          原图已替换，单色结果已过期，请核对并重新确认后再发布。
        </p>
        <p v-else-if="monoNeedsConfirm" class="field-hint">
          确认后写入单色结果并按需分配 Unicode；原始 SVG 与原始颜色始终保留。
        </p>
        <p v-else-if="icon.mode === 'font'" class="field-hint">
          单色结果已确认，将用于字体生成；独立 SVG 仍保留原始颜色与渐变。
        </p>
        <RButton
          v-if="editable && monoNeedsConfirm"
          variant="primary"
          :disabled="modeBusy || monoPreviewLoading || !monoPreview"
          @click="confirmMonochromeAction()"
        >
          {{
            icon.mode === 'svg-only'
              ? '确认转为单色字体（按需分配 Unicode）'
              : `重新确认单色转换（沿用 ${formatUnicode(icon.unicode)}）`
          }}
        </RButton>
      </div>

      <div v-if="editable" class="drawer-section mode-actions">
        <template v-if="icon.mode === 'svg-only'">
          <RButton
            v-if="!icon.isMulticolor || hasFreshMonochrome"
            variant="primary"
            :disabled="modeBusy"
            @click="primarySvgOnlyAction"
          >
            {{ primarySvgOnlyActionLabel }}
          </RButton>
          <p class="field-hint">
            {{
              icon.isMulticolor && !hasFreshMonochrome
                ? '多色图标需先在上方确认单色效果，再设为字体图标并分配 Unicode。'
                : '设为字体图标时沿用已有编码或按需分配新编码；发布后可用 Class 与 Unicode 引用。'
            }}
          </p>
        </template>
        <template v-else>
          <RButton :disabled="modeBusy" @click="switchMode('svg-only')">
            改为「仅 SVG」（保留编码 {{ icon.unicode !== null ? formatUnicode(icon.unicode) : '未分配' }}）
          </RButton>
          <p class="field-hint">
            原编码永久保留；发布前将提示原 Class 与 Unicode 引用失效，旧版资源保持不变。
          </p>
        </template>
      </div>

      <div v-if="actionError" class="form-error" role="alert">{{ actionError }}</div>

      <div class="drawer-section">
        <div class="code-head">
          <span class="section-title mono">REFERENCE</span>
          <RButton size="sm" @click="copyCode">复制代码</RButton>
        </div>
        <pre class="code drawer-code-block">{{ codeSnippet }}</pre>
      </div>

      <div class="drawer-section source-box">
        <div class="mono source-line">
          来源：{{ icon.sourceMeta.sourceName }}（{{ icon.sourceMeta.license }}）
        </div>
        <div class="mono source-line">
          最后修改：{{ icon.updatedByName ?? '未知' }} · {{ formatDateTime(icon.updatedAt) }}
        </div>
        <div class="mono source-line">
          创建：{{ formatDateTime(icon.createdAt) }} · v{{ icon.version }}
        </div>
      </div>
    </template>

    <template #footer>
      <div v-if="icon" class="drawer-foot">
        <div class="drawer-foot-group">
          <RButton
            size="sm"
            variant="primary"
            :disabled="downloading !== null"
            @click="download('adjusted')"
          >
            {{ downloading === 'adjusted' ? 'DOWNLOADING...' : '下载 SVG' }}
          </RButton>
          <RButton
            size="sm"
            :disabled="downloading !== null"
            @click="download('original')"
          >
            原始 SVG
          </RButton>
        </div>
        <div v-if="editable" class="drawer-foot-group">
          <RButton
            size="sm"
            :disabled="savingTransform || (!transformDirty && icon && isDefaultTransform(icon.transform))"
            @click="resetTransform()"
          >
            恢复默认
          </RButton>
          <RButton
            size="sm"
            variant="danger"
            :disabled="deleteBusy"
            @click="askDelete"
          >
            删除
          </RButton>
        </div>
      </div>
    </template>
  </RDrawer>

  <RModal :open="deleteOpen" title="从草稿删除图标" size="sm" @close="deleteOpen = false">
    <p class="confirm-text">
      确定从草稿删除「{{ icon?.displayName || icon?.slug }}」？删除后图标移出当前草稿，旧标识需重新确认才能复用。
    </p>
    <ul class="delete-points">
      <li>
        已分配编码
        {{ icon?.unicode !== null && icon?.unicode !== undefined ? formatUnicode(icon.unicode) : '无' }}
        永久保留占用，不会释放给其他图标。
      </li>
      <li>旧标识与旧图写入历史记录；已发布版本保持不变。</li>
    </ul>
    <template #footer>
      <RButton :disabled="deleteBusy" @click="deleteOpen = false">取消</RButton>
      <RButton variant="danger" :disabled="deleteBusy" @click="confirmDeleteAction()">
        {{ deleteBusy ? 'DELETING...' : '确认删除' }}
      </RButton>
    </template>
  </RModal>

  <RModal
    :open="replaceConfirmOpen"
    title="替换图标原图"
    size="sm"
    @close="cancelReplaceConfirm"
  >
    <div v-if="pendingReplace" class="replace-confirm">
      <p class="confirm-text">
        替换后保留英文标识、显示名称、分组与已有编码，图形微调重置为默认；原图更新为
        <span class="mono">{{ pendingReplace.fileName }}</span>。
      </p>
      <div class="conflict-previews">
        <div class="preview-stack">
          <div class="conflict-preview">
            <SvgGlyph v-if="icon" :svg="icon.originalSvg" preserve-color />
          </div>
          <span class="mono preview-caption">当前原图</span>
        </div>
        <div class="preview-stack">
          <div class="conflict-preview">
            <SvgGlyph
              v-if="pendingReplacePreview"
              :svg="pendingReplacePreview.svg"
              :preserve-color="pendingReplacePreview.preserveColor"
            />
          </div>
          <span class="mono preview-caption">新原图</span>
        </div>
      </div>
      <div
        v-if="pendingReplace.isMulticolor && icon?.mode === 'font'"
        class="item-note danger"
      >
        <span class="mono">BREAKING CHANGE</span>
        新图为多色，替换后将改为「仅 SVG」；旧单色结果保留并标记过期，发布前将提示原 Class 与 Unicode 引用失效，旧版资源不变。
      </div>
      <div v-else-if="pendingReplace.isMulticolor" class="field-hint">
        新图为多色，将保持「仅 SVG」用途，不占用新编码。
      </div>
      <div v-else class="field-hint">新图为单色，沿用当前用途并保留原编码。</div>
      <div v-if="replaceError" class="form-error" role="alert">{{ replaceError }}</div>
    </div>
    <template #footer>
      <RButton :disabled="replaceBusy" @click="cancelReplaceConfirm">取消</RButton>
      <RButton
        variant="primary"
        :disabled="replaceBusy || !pendingReplace"
        @click="confirmReplaceAction()"
      >
        {{ replaceBusy ? 'REPLACING...' : '确认替换' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.drawer-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.drawer-ident {
  color: var(--klein);
  font-size: 11.5px;
  font-weight: 600;
}

.drawer-code {
  font-size: 11px;
  color: var(--ink-2);
}

.archive-note {
  border: 1px solid var(--line);
  border-left: 4px solid var(--klein);
  background: var(--bg-2);
  padding: 8px 10px;
  font-size: 10.5px;
  color: var(--ink-2);
}

.stage-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.view-toggle {
  display: flex;
  gap: 4px;
}

.drawer-stage {
  min-height: 165px;
  border: 1px solid var(--line);
  background-color: var(--bg-2);
  background-image: linear-gradient(to right, var(--line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--line) 1px, transparent 1px);
  background-size: 28px 28px;
  position: relative;
  display: grid;
  place-items: center;
}

.stage-cross-h {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: color-mix(in srgb, var(--klein) 24%, transparent);
  pointer-events: none;
}

.stage-cross-v {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  background: color-mix(in srgb, var(--klein) 24%, transparent);
  pointer-events: none;
}

.drawer-glyph {
  width: 74px;
  height: 74px;
  position: relative;
  z-index: 1;
  color: var(--ink);
}

.stage-caption {
  font-size: 10.5px;
  color: var(--ink-3);
  margin-top: -8px;
}

.drawer-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

.section-title {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.05em;
}

.section-actions,
.transform-actions,
.code-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.code-head,
.transform-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.unsaved-note {
  font-size: 10px;
  color: var(--warn);
}

.transform-summary {
  font-size: 10.5px;
  color: var(--ink-2);
}

.transform-range {
  width: 100%;
  accent-color: var(--klein);
}

.ctrl-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.ctrl {
  height: 30px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  font-size: 11px;
  padding: 0 4px;
  transition: all 0.12s var(--ease);
}

.ctrl:hover:not(:disabled) {
  border-color: var(--ink);
  background: var(--ink);
  color: var(--bg);
}

.ctrl.active {
  border-color: var(--klein);
  color: var(--klein);
}

.ctrl:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.mono-compare,
.conflict-previews {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.mono-preview,
.conflict-preview,
.history-preview {
  width: 72px;
  height: 72px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  color: var(--ink);
  padding: 14px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.history-preview {
  width: 52px;
  height: 52px;
  padding: 10px;
  border-style: dashed;
}

.preview-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.preview-caption {
  font-size: 9.5px;
  color: var(--ink-3);
}

.mono-warn {
  font-size: 11.5px;
  color: var(--warn);
}

.mono-error {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
}

.mode-actions {
  gap: 8px;
}

.drawer-code-block {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
}

.source-box {
  gap: 4px;
}

.source-line {
  font-size: 10.5px;
  color: var(--ink-3);
}

.item-conflict {
  border: 1px solid var(--line);
  border-left: 4px solid var(--warn);
  background: var(--bg);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.history-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}

.check-line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
}

.check-line input {
  accent-color: var(--klein);
}

.replace-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-height: 34px;
}

.conflict-card {
  border-left: 4px solid var(--danger);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.conflict-title {
  font-size: 11px;
  color: var(--danger);
  letter-spacing: 0.04em;
}

.conflict-current {
  font-size: 10.5px;
  color: var(--ink-2);
}

.conflict-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.drawer-foot {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.drawer-foot-group {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.confirm-text {
  font-size: 13px;
  color: var(--ink-2);
  line-height: 1.6;
}

.delete-points {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-2);
  padding-left: 16px;
  list-style: disc;
}

.replace-confirm {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.item-note {
  border: 1px solid var(--line);
  border-left: 4px solid var(--warn);
  background: var(--bg);
  padding: 8px 10px;
  font-size: 11.5px;
  color: var(--ink-2);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.item-note.danger {
  border-left-color: var(--danger);
  color: var(--danger);
}

.item-note .mono {
  font-size: 10px;
  letter-spacing: 0.04em;
}

:deep(.drawer-head h3) {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

@media (max-width: 640px) {
  .ctrl-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
