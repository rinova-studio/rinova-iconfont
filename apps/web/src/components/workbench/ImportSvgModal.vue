<script setup lang="ts">
import {
  iconSlugSchema,
  importBatchItemSchema,
  type GroupItem,
  type IconItem,
  type ImportAnalysis,
  type ImportBatchAnalysisItem,
  type ImportBatchCommitResultItem,
  type ImportBatchItemInput,
  type SlugHistoryInfo,
} from '@rinova/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatUnicode } from '../../utils/format';
import { parseKeywordsInput } from '../../utils/svg';
import {
  collectFolderSvgFiles,
  extractDroppedEntries,
  formatFolderSelectionSummary,
  isSvgFileName,
  MAX_IMPORT_BATCH_ITEMS,
  type FolderFileInput,
  type FolderSelectionNotice,
} from '../../utils/svg-import-files';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    projectId: string;
    groups: GroupItem[];
    defaultGroupId?: string;
    replaceIcon?: IconItem | null;
  }>(),
  { defaultGroupId: '', replaceIcon: null },
);

const emit = defineEmits<{
  close: [];
  imported: [icons: IconItem[]];
  groupsChanged: [];
}>();

const groupOptions = computed<SelectOption[]>(() => [
  { value: '', label: '未分组' },
  ...props.groups.map((group) => ({ value: group.id, label: group.name })),
]);

const toast = useToastStore();

interface ImportItemDraft {
  key: string;
  source: 'file' | 'paste';
  fileName: string | null;
  relativePath: string | null;
  rawSvg: string;
  slug: string;
  displayName: string;
  keywordsInput: string;
  groupId: string;
  analysis: ImportAnalysis | null;
  itemError: { code: string; message: string } | null;
  analyzing: boolean;
  selected: boolean;
  slugTouched: boolean;
  displayNameTouched: boolean;
  replaceExisting: boolean;
  confirmHistoryReuse: boolean;
  allowDuplicateGraphic: boolean;
  convertToMonochrome: boolean;
  fieldErrors: Partial<Record<'slug' | 'displayName' | 'keywords' | 'general', string>>;
  commitMessage: string;
}

interface DuplicateSummary {
  existingIcons: IconItem[];
  batchIndices: number[];
}

let keyCounter = 0;
let analyzeSeq = 0;
let reanalyzeTimer: ReturnType<typeof setTimeout> | undefined;

const activeTab = ref<'file' | 'paste'>('file');
const fileInput = ref<HTMLInputElement | null>(null);
const folderInput = ref<HTMLInputElement | null>(null);
const folderNotice = ref<FolderSelectionNotice | null>(null);
const pasteRaw = ref('');
const pasteError = ref('');
const analyzeError = ref('');
const submitError = ref('');
const dragging = ref(false);
const committing = ref(false);
const items = ref<ImportItemDraft[]>([]);
const batchGroupId = ref(props.defaultGroupId);
const creatingGroup = ref(false);
const newGroupName = ref('');
const newGroupBusy = ref(false);
const newGroupError = ref('');
const isReplaceMode = computed(() => Boolean(props.replaceIcon));

const selectedCount = computed(
  () => items.value.filter((item) => item.selected && item.analysis && !item.analyzing).length,
);

const anyAnalyzing = computed(() => items.value.some((item) => item.analyzing));

const canCommit = computed(
  () =>
    !committing.value &&
    !anyAnalyzing.value &&
    items.value.some((item) => item.analysis && !item.analyzing),
);

function nextKey(): string {
  keyCounter += 1;
  return `import-item-${keyCounter}`;
}

function createItem(input: {
  source: 'file' | 'paste';
  fileName: string | null;
  relativePath?: string | null;
  rawSvg: string;
}): ImportItemDraft {
  return {
    key: nextKey(),
    source: input.source,
    fileName: input.fileName,
    relativePath: input.relativePath ?? null,
    rawSvg: input.rawSvg,
    slug: '',
    displayName: '',
    keywordsInput: '',
    groupId: batchGroupId.value || props.defaultGroupId,
    analysis: null,
    itemError: null,
    analyzing: input.rawSvg.trim().length > 0,
    selected: true,
    slugTouched: false,
    displayNameTouched: false,
    replaceExisting: false,
    confirmHistoryReuse: false,
    allowDuplicateGraphic: false,
    convertToMonochrome: false,
    fieldErrors: {},
    commitMessage: '',
  };
}

function applyBatchGroup(groupId: string): void {
  batchGroupId.value = groupId;
  for (const item of items.value) {
    item.groupId = groupId;
  }
}

async function createInlineGroup(): Promise<void> {
  const name = newGroupName.value.trim();
  if (!name || name === '未分组') {
    newGroupError.value = '请输入有效的新分组名称';
    return;
  }
  if (props.groups.some((g) => g.name === name)) {
    newGroupError.value = '分组名称已存在，请换一个名称';
    return;
  }
  newGroupBusy.value = true;
  newGroupError.value = '';
  try {
    const res = await projectsApi.createGroup(props.projectId, { name });
    emit('groupsChanged');
    applyBatchGroup(res.group.id);
    creatingGroup.value = false;
    newGroupName.value = '';
    toast.show(`已创建并选中分组「${res.group.name}」`);
  } catch (error) {
    newGroupError.value = formatErrorMessage(error, '创建分组失败');
  } finally {
    newGroupBusy.value = false;
  }
}

function resetAll(): void {
  analyzeSeq += 1;
  if (reanalyzeTimer) {
    clearTimeout(reanalyzeTimer);
    reanalyzeTimer = undefined;
  }
  activeTab.value = 'file';
  folderNotice.value = null;
  pasteRaw.value = '';
  pasteError.value = '';
  analyzeError.value = '';
  submitError.value = '';
  dragging.value = false;
  committing.value = false;
  items.value = [];
  batchGroupId.value = props.defaultGroupId;
  creatingGroup.value = false;
  newGroupName.value = '';
  newGroupError.value = '';
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      resetAll();
    } else {
      analyzeSeq += 1;
      if (reanalyzeTimer) {
        clearTimeout(reanalyzeTimer);
        reanalyzeTimer = undefined;
      }
    }
  },
);

watch(
  folderInput,
  (el) => {
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (reanalyzeTimer) {
    clearTimeout(reanalyzeTimer);
  }
});

function switchTab(tab: 'file' | 'paste'): void {
  activeTab.value = tab;
  folderNotice.value = null;
  pasteError.value = '';
  analyzeError.value = '';
  submitError.value = '';
}

function pickFile(): void {
  fileInput.value?.click();
}

function pickFolder(): void {
  folderInput.value?.click();
}

function activeValidItemCount(): number {
  return items.value.filter((item) => item.rawSvg.trim().length > 0).length;
}

function itemLabel(item: ImportItemDraft): string {
  return item.relativePath ?? item.fileName ?? '粘贴源码';
}

function parseSlugInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = iconSlugSchema.safeParse(trimmed);
  return parsed.success ? parsed.data : null;
}

async function analyzeActiveItems(): Promise<void> {
  const targets = items.value.filter((item) => item.rawSvg.trim().length > 0);
  if (targets.length === 0) {
    return;
  }
  const seq = analyzeSeq + 1;
  analyzeSeq = seq;
  for (const item of targets) {
    item.analyzing = true;
    item.itemError = null;
  }
  analyzeError.value = '';
  const payload = targets.map((item) => ({
    svg: item.rawSvg,
    fileName: item.fileName ? item.fileName.slice(0, 255) : undefined,
    slug: parseSlugInput(item.slug) ?? undefined,
  }));
  try {
    const response = await projectsApi.analyzeImportBatch(props.projectId, payload);
    if (seq !== analyzeSeq) {
      return;
    }
    response.items.forEach((result: ImportBatchAnalysisItem, index: number) => {
      const target = targets[index];
      if (!target) {
        return;
      }
      const current = items.value.find((item) => item.key === target.key);
      if (!current) {
        return;
      }
      current.analyzing = false;
      if (result.ok && result.analysis) {
        current.analysis = result.analysis;
        current.itemError = null;
        current.commitMessage = '';
        if (!current.slugTouched) {
          current.slug = result.analysis.suggestedSlug ?? '';
        }
        if (!current.displayNameTouched) {
          current.displayName = result.analysis.suggestedDisplayName ?? '';
        }
      } else {
        current.analysis = null;
        current.selected = false;
        current.itemError = result.error ?? { code: 'VALIDATION_ERROR', message: 'SVG 检查失败' };
      }
    });
  } catch (caught) {
    if (seq !== analyzeSeq) {
      return;
    }
    analyzeError.value = caught instanceof ApiError ? caught.message : 'SVG 检查失败，请稍后重试';
  } finally {
    if (seq === analyzeSeq) {
      for (const item of targets) {
        item.analyzing = false;
      }
    }
  }
}

function scheduleReanalyze(): void {
  if (reanalyzeTimer) {
    clearTimeout(reanalyzeTimer);
  }
  reanalyzeTimer = setTimeout(() => {
    reanalyzeTimer = undefined;
    void analyzeActiveItems();
  }, 280);
}

async function buildDraftFromFile(
  file: File,
  relativePath: string | null = null,
): Promise<ImportItemDraft> {
  const item = createItem({
    source: 'file',
    fileName: file.name,
    relativePath,
    rawSvg: '',
  });
  if (!isSvgFileName(file.name)) {
    item.itemError = { code: 'INVALID_SVG_FILE', message: '仅支持 .svg 文件' };
    item.analyzing = false;
    item.selected = false;
    return item;
  }
  if (file.size > 2_000_000) {
    item.itemError = { code: 'SVG_TOO_LARGE', message: 'SVG 文件过大，请精简后重试（上限 2 MB）' };
    item.analyzing = false;
    item.selected = false;
    return item;
  }
  try {
    const content = await file.text();
    if (!content.trim()) {
      item.itemError = { code: 'EMPTY_SVG', message: 'SVG 文件内容为空' };
      item.analyzing = false;
      item.selected = false;
      return item;
    }
    item.rawSvg = content;
    item.analyzing = true;
  } catch {
    item.itemError = { code: 'READ_FAILED', message: '读取文件失败，请重试' };
    item.analyzing = false;
    item.selected = false;
  }
  return item;
}

async function addFiles(
  files: File[],
  options: { preserveNotice?: boolean; skipAnalyze?: boolean } = {},
): Promise<void> {
  if (files.length === 0) {
    return;
  }
  analyzeError.value = '';
  submitError.value = '';
  if (!options.preserveNotice) {
    folderNotice.value = null;
  }
  const added: ImportItemDraft[] = [];
  let sourceFiles = isReplaceMode.value ? files.slice(0, 1) : files;
  if (!isReplaceMode.value) {
    const remaining = Math.max(0, MAX_IMPORT_BATCH_ITEMS - activeValidItemCount());
    if (remaining === 0) {
      folderNotice.value = {
        tone: 'warn',
        message: `已达到单次导入上限（${MAX_IMPORT_BATCH_ITEMS} 项），请先导入或移除部分待导入项`,
      };
      return;
    }
    if (sourceFiles.length > remaining) {
      const overflow = sourceFiles.length - remaining;
      sourceFiles = sourceFiles.slice(0, remaining);
      folderNotice.value = {
        tone: 'warn',
        message: `超出单次 ${MAX_IMPORT_BATCH_ITEMS} 项上限，已载入前 ${sourceFiles.length} 个文件，未载入其余 ${overflow} 个`,
      };
    }
  }
  for (const file of sourceFiles) {
    added.push(await buildDraftFromFile(file));
  }
  items.value = isReplaceMode.value ? added : [...items.value, ...added];
  if (!options.skipAnalyze && added.some((item) => item.rawSvg.trim().length > 0)) {
    await analyzeActiveItems();
  }
}

async function addFolderFiles(
  files: readonly (File | FolderFileInput)[],
  options: { skipAnalyze?: boolean } = {},
): Promise<void> {
  if (isReplaceMode.value) {
    folderNotice.value = {
      tone: 'warn',
      message: '替换单枚图标仅支持单个 .svg 文件，不支持选择文件夹',
    };
    return;
  }
  analyzeError.value = '';
  submitError.value = '';
  const collected = collectFolderSvgFiles(files, {
    existingCount: activeValidItemCount(),
    maxBatch: MAX_IMPORT_BATCH_ITEMS,
  });
  folderNotice.value = formatFolderSelectionSummary(collected, MAX_IMPORT_BATCH_ITEMS);
  if (collected.entries.length === 0) {
    return;
  }
  const added: ImportItemDraft[] = [];
  for (const entry of collected.entries) {
    added.push(await buildDraftFromFile(entry.file, entry.relativePath));
  }
  items.value = [...items.value, ...added];
  if (!options.skipAnalyze && added.some((item) => item.rawSvg.trim().length > 0)) {
    await analyzeActiveItems();
  }
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  await addFiles(files);
}

async function onFolderChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  if (files.length === 0) {
    return;
  }
  await addFolderFiles(files);
}

async function onDrop(event: DragEvent): Promise<void> {
  dragging.value = false;
  if (activeTab.value !== 'file') {
    return;
  }
  const dropped = await extractDroppedEntries(event.dataTransfer);
  if (isReplaceMode.value) {
    if (dropped.directFiles.length > 0) {
      await addFiles(dropped.directFiles);
    } else if (dropped.hasDirectories) {
      folderNotice.value = {
        tone: 'warn',
        message: '替换单枚图标仅支持单个 .svg 文件，不支持拖入文件夹',
      };
    }
    return;
  }
  if (dropped.hasDirectories) {
    const beforeValid = activeValidItemCount();
    await addFolderFiles(dropped.folderFiles, { skipAnalyze: true });
    if (dropped.directFiles.length > 0) {
      await addFiles(dropped.directFiles, { preserveNotice: true, skipAnalyze: true });
    }
    if (activeValidItemCount() > beforeValid) {
      await analyzeActiveItems();
    }
    return;
  }
  await addFiles(dropped.directFiles);
}

async function checkPaste(): Promise<void> {
  pasteError.value = '';
  analyzeError.value = '';
  submitError.value = '';
  if (!pasteRaw.value.trim()) {
    pasteError.value = '请粘贴 SVG 源码';
    return;
  }
  items.value = items.value.filter((item) => item.source !== 'paste');
  const item = createItem({ source: 'paste', fileName: null, rawSvg: pasteRaw.value });
  items.value = [item, ...items.value];
  await analyzeActiveItems();
}

function removeItem(key: string): void {
  const hadBatchLink = items.value.some(
    (item) =>
      Boolean(item.analysis?.batchSlugConflict) ||
      Boolean(item.analysis?.duplicateGraphic?.batchIndices.length),
  );
  items.value = items.value.filter((item) => item.key !== key);
  submitError.value = '';
  if (items.value.length === 0) {
    analyzeError.value = '';
    folderNotice.value = null;
  } else if (hadBatchLink && activeValidItemCount() > 0) {
    scheduleReanalyze();
  }
}

function onSlugInput(item: ImportItemDraft, value: string): void {
  item.slug = value;
  item.slugTouched = true;
  item.replaceExisting = false;
  item.confirmHistoryReuse = false;
  item.allowDuplicateGraphic = false;
  item.commitMessage = '';
  delete item.fieldErrors.slug;
  const trimmed = value.trim();
  if (trimmed) {
    const parsed = iconSlugSchema.safeParse(trimmed);
    if (!parsed.success) {
      item.fieldErrors.slug = parsed.error.issues[0]?.message ?? '英文标识格式不合法';
    }
  }
  scheduleReanalyze();
}

function onDisplayNameInput(item: ImportItemDraft, value: string): void {
  item.displayName = value;
  item.displayNameTouched = true;
}

function onKeywordsInput(item: ImportItemDraft, event: Event): void {
  item.keywordsInput = (event.target as HTMLInputElement).value;
}

function onReplaceToggle(item: ImportItemDraft, checked: boolean | 'indeterminate'): void {
  item.replaceExisting = checked === true;
  if (item.replaceExisting) {
    item.selected = true;
  }
}

function onHistoryToggle(item: ImportItemDraft, checked: boolean | 'indeterminate'): void {
  item.confirmHistoryReuse = checked === true;
  if (item.confirmHistoryReuse) {
    item.selected = true;
  }
}

function onDuplicateToggle(item: ImportItemDraft, checked: boolean | 'indeterminate'): void {
  item.allowDuplicateGraphic = checked === true;
  if (item.allowDuplicateGraphic) {
    item.selected = true;
  }
}

function duplicateInfo(item: ImportItemDraft): DuplicateSummary | null {
  const duplicate = item.analysis?.duplicateGraphic;
  if (!duplicate) {
    return null;
  }
  if (item.replaceExisting && item.analysis?.slugConflict) {
    const ignoredId = item.analysis.slugConflict.existingIcon.id;
    const existingIcons = duplicate.existingIcons.filter((icon) => icon.id !== ignoredId);
    if (existingIcons.length === 0 && duplicate.batchIndices.length === 0) {
      return null;
    }
    return { existingIcons, batchIndices: duplicate.batchIndices };
  }
  return duplicate;
}

function slugError(item: ImportItemDraft): string {
  if (item.fieldErrors.slug) {
    return item.fieldErrors.slug;
  }
  if (item.analysis?.batchSlugConflict) {
    return '同批次英文标识重复';
  }
  if (item.analysis?.slugConflict && !item.replaceExisting) {
    return '英文标识已存在';
  }
  return '';
}

function historyLabel(history: SlugHistoryInfo): string {
  const code = history.lastUnicode === null ? '无编码' : formatUnicode(history.lastUnicode);
  const fate = history.fate === 'deleted' ? '曾被删除' : `曾被改名（→ ${history.renamedToSlug ?? '—'}）`;
  const oldClass = `${history.slug}`;
  return `旧标识 ${oldClass} ${fate}，旧编码 ${code} 不会转移；确认复用后旧 Class 可能指向新图形。`;
}

function clearItemErrors(item: ImportItemDraft): void {
  item.fieldErrors = {};
  item.commitMessage = '';
}

function applySkippedResult(item: ImportItemDraft, result: ImportBatchCommitResultItem): void {
  if (result.reason === 'SLUG_CONFLICT') {
    item.fieldErrors.slug = result.message ?? '英文标识已存在';
    return;
  }
  item.commitMessage = result.message ?? '未导入';
  if (result.reason === 'HISTORY_REUSE_UNCONFIRMED') {
    item.confirmHistoryReuse = false;
  } else if (result.reason === 'DUPLICATE_GRAPHIC') {
    item.allowDuplicateGraphic = false;
  } else if (result.reason === 'USER_SKIPPED') {
    item.commitMessage = result.message ?? '已跳过';
  }
}

async function commit(): Promise<void> {
  submitError.value = '';
  if (reanalyzeTimer) {
    clearTimeout(reanalyzeTimer);
    reanalyzeTimer = undefined;
  }
  const selected = items.value.filter(
    (item) => item.selected && item.analysis && !item.analyzing,
  );
  if (selected.length === 0) {
    submitError.value = '请至少勾选一项已通过检查的 SVG';
    return;
  }

  if (isReplaceMode.value && props.replaceIcon) {
    const first = selected[0]!;
    committing.value = true;
    try {
      const res = await projectsApi.replaceIcon(props.projectId, props.replaceIcon.id, {
        svg: first.rawSvg,
        expectedVersion: props.replaceIcon.version,
      });
      toast.show(`已替换图标「${res.icon.displayName || res.icon.slug}」的 SVG`);
      emit('imported', [res.icon]);
      emit('close');
    } catch (caught) {
      submitError.value = formatErrorMessage(caught, '替换 SVG 失败，请重试');
    } finally {
      committing.value = false;
    }
    return;
  }

  const prepared: Array<{ item: ImportItemDraft; payload: ImportBatchItemInput }> = [];
  let firstError = '';
  for (const item of selected) {
    clearItemErrors(item);
    if (item.analysis?.batchSlugConflict) {
      item.fieldErrors.slug = '同批次英文标识重复';
      firstError ||= '同一批次存在重复的英文标识，请修改标识或移除其中一项';
      continue;
    }
    const keywords = parseKeywordsInput(item.keywordsInput);
    const parsed = importBatchItemSchema.safeParse({
      svg: item.rawSvg,
      slug: item.slug.trim(),
      displayName: item.displayName.trim() || undefined,
      keywords: keywords.length > 0 ? keywords : undefined,
      groupId: item.groupId || undefined,
      fileName: item.fileName ? item.fileName.slice(0, 255) : undefined,
      replaceExisting: item.replaceExisting || undefined,
      confirmHistoryReuse: item.confirmHistoryReuse || undefined,
      allowDuplicateGraphic: item.allowDuplicateGraphic || undefined,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key === 'slug' || key === 'displayName' || key === 'keywords') {
          if (!item.fieldErrors[key]) {
            item.fieldErrors[key] = issue.message;
          }
        } else if (!item.fieldErrors.general) {
          item.fieldErrors.general = issue.message;
        }
      }
      firstError ||= '请修正标红的图标字段后再导入';
      continue;
    }
    prepared.push({ item, payload: parsed.data });
  }
  if (firstError || prepared.length !== selected.length) {
    submitError.value = firstError || '请修正输入后再导入';
    return;
  }

  committing.value = true;
  try {
    const response = await projectsApi.commitImportBatch(
      props.projectId,
      prepared.map((entry) => entry.payload),
    );
    const imported: IconItem[] = [];
    const importedKeys = new Set<string>();
    const monoTargetIds: string[] = [];
    let skippedCount = 0;
    response.results.forEach((result, index) => {
      const entry = prepared[index];
      if (!entry) {
        return;
      }
      if (result.status === 'created' || result.status === 'replaced') {
        importedKeys.add(entry.item.key);
        if (result.icon) {
          imported.push(result.icon);
          if (entry.item.convertToMonochrome && result.icon.isMulticolor) {
            monoTargetIds.push(result.icon.id);
          }
        }
      } else {
        skippedCount += 1;
        applySkippedResult(entry.item, result);
      }
    });

    if (monoTargetIds.length > 0) {
      try {
        await projectsApi.monochromeConfirm(props.projectId, {
          mode: 'ids',
          ids: monoTargetIds,
        });
      } catch {
        toast.show('SVG 已入库，但部分多色转单色未完成，可在草稿内继续转换', 'warn');
      }
    }

    if (imported.length > 0) {
      if (skippedCount === 0) {
        toast.show(
          imported.length === 1 ? `已导入图标 ${imported[0]!.slug}` : `已导入 ${imported.length} 枚图标`,
        );
        emit('imported', imported);
        emit('close');
        return;
      }
      items.value = items.value.filter((item) => !importedKeys.has(item.key));
      emit('imported', imported);
      toast.show(`已导入 ${imported.length} 枚图标，${skippedCount} 项未导入`, 'danger');
      submitError.value = '部分图标未导入，请根据提示修改或确认后重试';
      if (items.value.length === 0) {
        emit('close');
      } else {
        await analyzeActiveItems();
      }
      return;
    }

    submitError.value = '没有图标被导入，请根据冲突提示修改标识或勾选确认项后重试';
    toast.show('导入未完成，请检查冲突或确认项', 'danger');
  } catch (caught) {
    if (caught instanceof ApiError) {
      if (caught.code === 'VALIDATION_ERROR') {
        const details = caught.details;
        if (Array.isArray(details)) {
          for (const issue of details) {
            const path = String((issue as { path?: unknown }).path ?? '');
            const match = /^items\.(\d+)\.(\w+)$/.exec(path);
            if (match) {
              const entry = prepared[Number(match[1])];
              const field = match[2] as 'slug' | 'displayName' | 'keywords';
              const message = String((issue as { message?: unknown }).message ?? '参数不合法');
              if (entry && ['slug', 'displayName', 'keywords'].includes(field)) {
                entry.item.fieldErrors[field] = message;
              }
            }
          }
        }
      }
      submitError.value = caught.message;
    } else {
      submitError.value = '导入失败，请稍后重试';
    }
  } finally {
    committing.value = false;
  }
}
</script>

<template>
  <RModal
    :open="open"
    :title="isReplaceMode && replaceIcon ? `替换 SVG · ${replaceIcon.displayName || replaceIcon.slug}` : '导入 SVG'"
    size="lg"
    @close="emit('close')"
  >
    <div class="import-top-bar">
      <div class="import-tabs" role="tablist" aria-label="SVG 导入方式">
        <button
          type="button"
          role="tab"
          class="btn btn-sm"
          :class="{ 'btn-blue': activeTab === 'file' }"
          :aria-selected="activeTab === 'file'"
          @click="switchTab('file')"
        >
          {{ isReplaceMode ? '选择 SVG 文件' : '上传文件 / 文件夹' }}
        </button>
        <button
          type="button"
          role="tab"
          class="btn btn-sm"
          :class="{ 'btn-blue': activeTab === 'paste' }"
          :aria-selected="activeTab === 'paste'"
          @click="switchTab('paste')"
        >
          粘贴 SVG 源码
        </button>
      </div>

      <div v-if="!isReplaceMode" class="import-group-bar">
        <template v-if="creatingGroup">
          <input
            v-model="newGroupName"
            type="text"
            class="input import-group-input"
            maxlength="32"
            placeholder="新分组名称"
            aria-label="新分组名称"
            @keydown.enter.prevent="createInlineGroup"
          />
          <RButton size="sm" :disabled="newGroupBusy" @click="creatingGroup = false; newGroupError = ''">
            取消
          </RButton>
          <RButton size="sm" variant="primary" :disabled="newGroupBusy" @click="createInlineGroup">
            {{ newGroupBusy ? '创建中…' : '创建并选中' }}
          </RButton>
        </template>
        <template v-else>
          <span class="field-hint">目标分组</span>
          <RSelect
            :model-value="batchGroupId"
            :options="groupOptions"
            aria-label="默认目标分组"
            class="import-group-select"
            @update:model-value="applyBatchGroup(String($event))"
          />
          <button
            type="button"
            class="btn btn-sm"
            title="新建分组"
            @click="creatingGroup = true; newGroupError = ''"
          >
            <AppIcon name="plus" :size="13" />
            <span>新建分组</span>
          </button>
        </template>
      </div>
    </div>
    <div v-if="newGroupError" class="form-error" role="alert">{{ newGroupError }}</div>

    <template v-if="activeTab === 'file'">
      <input
        ref="fileInput"
        class="visually-hidden"
        type="file"
        accept=".svg,image/svg+xml"
        :multiple="!isReplaceMode"
        data-testid="import-svg-file-input"
        @change="onFileChange"
      />
      <input
        v-if="!isReplaceMode"
        ref="folderInput"
        class="visually-hidden"
        type="file"
        webkitdirectory
        multiple
        data-testid="import-svg-folder-input"
        @change="onFolderChange"
      />
      <div
        class="dropzone"
        :class="{ dragging }"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
      >
        <div class="mono dropzone-kicker">
          {{ isReplaceMode ? 'DROP SVG FILE HERE' : 'DROP SVG FILES OR FOLDER HERE' }}
        </div>
        <p class="field-hint">
          {{
            isReplaceMode
              ? '拖拽单个 .svg 文件到此处替换当前图形。'
              : '拖拽 .svg 文件或整个文件夹到此处，或直接选择文件夹批量筛选 .svg；断网环境下仍可离线生成英文标识。'
          }}
        </p>
        <div class="dropzone-actions">
          <RButton
            size="sm"
            :disabled="anyAnalyzing"
            data-testid="import-svg-file-btn"
            @click="pickFile"
          >
            {{ anyAnalyzing ? '校验中…' : '选择 SVG 文件' }}
          </RButton>
          <RButton
            v-if="!isReplaceMode"
            size="sm"
            :disabled="anyAnalyzing"
            data-testid="import-svg-folder-btn"
            @click="pickFolder"
          >
            <AppIcon name="folder" :size="14" />
            <span>上传文件夹</span>
          </RButton>
        </div>
      </div>
      <div
        v-if="folderNotice"
        class="import-folder-notice"
        :class="{ 'is-warn': folderNotice.tone === 'warn' }"
        :role="folderNotice.tone === 'warn' ? 'alert' : 'status'"
        data-testid="import-folder-notice"
      >
        {{ folderNotice.message }}
      </div>
    </template>

    <template v-else>
      <div class="field">
        <label class="field-label" for="import-svg-source">SVG 源码</label>
        <textarea
          id="import-svg-source"
          v-model="pasteRaw"
          class="textarea"
          placeholder="<svg viewBox=&quot;0 0 24 24&quot;>...</svg>"
        ></textarea>
      </div>
      <div class="paste-actions">
        <RButton :disabled="anyAnalyzing || !pasteRaw.trim()" @click="checkPaste">
          {{ anyAnalyzing ? '校验中…' : '校验并预览' }}
        </RButton>
        <span class="field-hint">每次仅接受一枚完整的 SVG，粘贴多枚时请分次导入。</span>
      </div>
    </template>

    <div v-if="pasteError" class="form-error" role="alert">{{ pasteError }}</div>
    <div v-if="analyzeError" class="form-error" role="alert">
      {{ analyzeError }}
      <span class="analyze-hint">请修改内容后重新检查。</span>
    </div>

    <div v-if="items.length > 0" class="import-list">
      <article
        v-for="item in items"
        :key="item.key"
        class="card-box import-item import-preview-card"
      >
        <div class="import-item-head">
          <div class="import-select">
            <RCheckbox
              v-model="item.selected"
              :disabled="!item.analysis || item.analyzing"
              :aria-label="`选择导入 ${itemLabel(item)}`"
            >
              <span class="mono item-file" :title="itemLabel(item)">{{ itemLabel(item) }}</span>
            </RCheckbox>
          </div>
          <div class="item-tags">
            <span v-if="item.analysis?.isMulticolor" class="tag tag-warn">多色 · 仅 SVG</span>
            <span v-else-if="item.analysis" class="tag tag-blue">字体图标</span>
            <span v-if="item.analysis?.slugConflict && !item.replaceExisting" class="tag tag-warn">
              标识冲突
            </span>
            <span v-if="item.analysis?.historyReuse" class="tag tag-warn">历史标识</span>
            <span v-if="duplicateInfo(item)" class="tag tag-warn">相同图形</span>
            <button class="btn btn-sm" type="button" @click="removeItem(item.key)">移除</button>
          </div>
        </div>

        <div v-if="item.itemError" class="form-error" role="alert">
          {{ item.itemError.message }}
        </div>

        <div v-if="item.analyzing && !item.analysis" class="field-hint mono">校验 SVG 中…</div>

        <template v-if="item.analysis">
          <div class="import-item-body">
            <div class="import-previews">
              <div class="preview-stack">
                <div class="import-preview">
                  <SvgGlyph
                    :svg="item.analysis.sanitizedSvg"
                    :preserve-color="item.analysis.isMulticolor"
                  />
                </div>
                <span class="mono preview-caption">当前图形</span>
              </div>
              <div v-if="item.analysis.slugConflict" class="preview-stack">
                <div class="import-preview preview-old">
                  <SvgGlyph
                    :svg="item.analysis.slugConflict.existingIcon.originalSvg"
                    :preserve-color="item.analysis.slugConflict.existingIcon.isMulticolor"
                  />
                </div>
                <span class="mono preview-caption">
                  已有 {{ item.analysis.slugConflict.existingIcon.slug }}
                </span>
              </div>
              <div v-if="item.analysis.historyReuse" class="preview-stack">
                <div class="import-preview preview-old">
                  <SvgGlyph :svg="item.analysis.historyReuse.lastSvg" preserve-color />
                </div>
                <span class="mono preview-caption">历史旧图</span>
              </div>
            </div>

            <div class="import-fields">
              <div class="mono analyze-note">
                校验通过 · VIEWBOX {{ item.analysis.viewBox }}
                <template v-if="item.analysis.suggestedSlug">
                  · 已根据文件名建议标识 {{ item.analysis.suggestedSlug }}
                </template>
                <template v-if="item.analysis.isMulticolor"> · 多色默认仅 SVG 导入</template>
                <template v-if="item.analyzing"> · 重新检查中…</template>
              </div>

              <div class="grid-2">
                <RInput
                  :model-value="item.slug"
                  label="英文标识（必填，唯一）"
                  placeholder="例如：home"
                  mono
                  autocomplete="off"
                  :error="slugError(item)"
                  @update:model-value="onSlugInput(item, $event)"
                />
                <RInput
                  :model-value="item.displayName"
                  label="显示名称（选填）"
                  placeholder="例如：首页"
                  :error="item.fieldErrors.displayName"
                  @update:model-value="onDisplayNameInput(item, $event)"
                />
              </div>
              <div class="grid-2">
                <div class="field">
                  <label class="field-label" :for="`import-keywords-${item.key}`">
                    搜索关键词（选填，逗号分隔）
                  </label>
                  <input
                    :id="`import-keywords-${item.key}`"
                    :value="item.keywordsInput"
                    class="input"
                    :class="{ 'has-error': Boolean(item.fieldErrors.keywords) }"
                    placeholder="例如：主页, 房子, house"
                    @input="onKeywordsInput(item, $event)"
                  />
                  <span v-if="item.fieldErrors.keywords" class="field-error" role="alert">
                    {{ item.fieldErrors.keywords }}
                  </span>
                </div>
                <div class="field">
                  <label class="field-label" :for="`import-group-${item.key}`">所属分组</label>
                  <RSelect
                    :id="`import-group-${item.key}`"
                    v-model="item.groupId"
                    :options="groupOptions"
                    aria-label="所属分组"
                  />
                </div>
              </div>

              <div v-if="item.analysis.isMulticolor && !isReplaceMode" class="item-conflict">
                <p class="field-hint">
                  检测到多色 SVG：默认保留多色原图并以「仅 SVG」方式导入；如需编译进字体，可勾选下方自动转为单色。
                </p>
                <div class="check-line">
                  <RCheckbox
                    :model-value="item.convertToMonochrome"
                    @update:model-value="(val) => (item.convertToMonochrome = val === true)"
                  >
                    导入后自动转为单色字体图标
                  </RCheckbox>
                </div>
              </div>

              <div v-if="item.analysis.batchSlugConflict" class="item-note danger">
                <span class="mono">BATCH CONFLICT</span>
                同一批次内存在重复的英文标识（另涉第
                {{ item.analysis.batchSlugConflict.indices.map((i) => i + 1).join('、') }}
                项），请修改标识或移除其中一项。
              </div>

              <div v-if="item.analysis.slugConflict" class="item-conflict">
                <p class="field-hint">
                  英文标识与项目已有图标
                  <strong>{{ item.analysis.slugConflict.existingIcon.slug }}</strong>
                  重复：可修改标识，或明确替换已有图标（保留其 id、已有编码与历史）。
                </p>
                <div class="check-line">
                  <RCheckbox
                    :model-value="item.replaceExisting"
                    @update:model-value="onReplaceToggle(item, $event)"
                  >
                    明确替换已有图标（保留 id、Unicode 与创建时间，重置微调）
                  </RCheckbox>
                </div>
              </div>

              <div v-if="item.analysis.historyReuse" class="item-conflict">
                <p class="field-hint">{{ historyLabel(item.analysis.historyReuse) }}</p>
                <div class="check-line">
                  <RCheckbox
                    :model-value="item.confirmHistoryReuse"
                    @update:model-value="onHistoryToggle(item, $event)"
                  >
                    确认复用旧标识（不继承旧编码，保留历史记录）
                  </RCheckbox>
                </div>
              </div>

              <div v-if="duplicateInfo(item)" class="item-conflict">
                <p class="field-hint">
                  检测到相同图形：
                  <template v-if="duplicateInfo(item)!.existingIcons.length > 0">
                    项目内 {{ duplicateInfo(item)!.existingIcons.map((icon) => icon.slug).join('、') }}
                  </template>
                  <template v-if="duplicateInfo(item)!.batchIndices.length > 0">
                    · 同批次第
                    {{ duplicateInfo(item)!.batchIndices.map((index) => index + 1).join('、') }}
                    项
                  </template>
                  。可跳过，或继续导入为独立图标。
                </p>
                <div class="check-line">
                  <RCheckbox
                    :model-value="item.allowDuplicateGraphic"
                    @update:model-value="onDuplicateToggle(item, $event)"
                  >
                    仍继续导入为独立图标（原图标引用不变）
                  </RCheckbox>
                </div>
              </div>

              <div v-if="item.commitMessage" class="field-error" role="alert">
                {{ item.commitMessage }}
              </div>
              <div v-if="item.fieldErrors.general" class="field-error" role="alert">
                {{ item.fieldErrors.general }}
              </div>
              <div v-if="!item.slugTouched && item.analysis.suggestedSlug" class="field-hint">
                已根据文件名预填建议标识，可在确认导入前修改。
              </div>
            </div>
          </div>
        </template>
      </article>
    </div>

    <div v-if="submitError" class="form-error" role="alert">{{ submitError }}</div>

    <template #footer>
      <span v-if="!isReplaceMode" class="mono footer-rule">规则：^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$</span>
      <span v-if="!isReplaceMode" class="mono import-count">已选 {{ selectedCount }} / {{ items.length }} 项</span>
      <span v-else class="footer-rule field-hint">替换后保留原编码与标识，历史已发布版本不受影响</span>
      <RButton :disabled="committing" @click="emit('close')">取消</RButton>
      <RButton variant="primary" :disabled="!canCommit" @click="commit">
        {{ committing ? '处理中…' : isReplaceMode ? '确认替换 SVG' : '确认导入草稿' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.import-top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.import-tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.import-group-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.import-group-select {
  width: 152px;
  flex-shrink: 0;
}

.import-group-input {
  width: 152px;
}

@media (max-width: 680px) {
  .import-group-bar {
    width: 100%;
  }

  .import-group-select,
  .import-group-input {
    flex: 1;
    min-width: 120px;
  }
}

.dropzone {
  border: 1px dashed var(--line-strong);
  background: var(--bg-subtle);
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  transition: background 0.12s var(--ease), border-color 0.12s var(--ease);
}

.dropzone.dragging {
  border-color: var(--accent);
  background: var(--soft);
}

.dropzone-kicker {
  font-size: 10.5px;
  color: var(--accent);
  letter-spacing: 0.06em;
}

.dropzone-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}

.import-folder-notice {
  border: 1px solid rgba(var(--accent-rgb), 0.28);
  border-left: 4px solid var(--accent);
  background: var(--accent-soft);
  padding: 9px 12px;
  font-size: 12px;
  color: var(--ink);
  line-height: 1.5;
}

.import-folder-notice.is-warn {
  border-color: rgba(183, 118, 29, 0.32);
  border-left-color: var(--warn);
  background: var(--warn-soft);
}

.paste-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.analyze-hint {
  display: block;
  margin-top: 4px;
  font-family: var(--sans);
  font-size: 11px;
  opacity: 0.85;
}

.import-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.import-item {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.import-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line);
}

.import-select {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  min-width: 0;
  max-width: 100%;
}

.import-select input,
.check-line input {
  accent-color: var(--accent);
}

.item-file {
  font-size: 11.5px;
  color: var(--ink);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.item-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.import-item-body {
  display: flex;
  gap: 16px;
  align-items: flex-start;
  flex-wrap: wrap;
}

.import-previews {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.preview-stack {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: center;
}

.import-preview {
  width: 68px;
  height: 68px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  display: grid;
  place-items: center;
  padding: 14px;
  flex-shrink: 0;
}

.preview-old {
  border-style: dashed;
}

.preview-caption {
  font-size: 9.5px;
  color: var(--ink-3);
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import-fields {
  flex: 1;
  min-width: 260px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.analyze-note {
  font-size: 11px;
  color: var(--accent);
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

.check-line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
}

.footer-rule {
  margin-right: auto;
  font-size: 11px;
  color: var(--ink-3);
}

.import-count {
  font-size: 11px;
  color: var(--ink-2);
}
</style>
