<script setup lang="ts">
import {
  iconSlugSchema,
  importBatchItemSchema,
  type ImportAnalysis,
  type ImportBatchItemInput,
  type ProjectSummary,
  type SourceIconItem,
} from '@rinova/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { sourcesApi } from '../../api/sources';
import { useToastStore } from '../../stores/toast';
import { formatUnicode } from '../../utils/format';
import {
  buildSourceMeta,
  chunkArray,
  defaultDisplayNameForIcon,
  describeCommitResult,
  groupIconsBySource,
  iconResultKey,
  mapSourceError,
  parseImportValidationIssues,
  suggestKeywordsForIcon,
  suggestSlugFromIconKey,
} from '../../utils/sources';
import { parseKeywordsInput as parseKeywords } from '../../utils/svg';
import RButton from '../base/RButton.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import RTag from '../base/RTag.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = defineProps<{
  open: boolean;
  project: ProjectSummary | null;
  cartItems: SourceIconItem[];
}>();

const emit = defineEmits<{
  close: [];
  imported: [keys: string[]];
}>();

type DraftStatus = 'created' | 'replaced' | 'skipped' | null;
type DraftField = 'slug' | 'displayName' | 'keywords' | 'general';

interface DraftItem {
  key: string;
  icon: SourceIconItem;
  slug: string;
  displayName: string;
  keywordsInput: string;
  selected: boolean;
  analysis: ImportAnalysis | null;
  itemError: string;
  analyzing: boolean;
  replaceExisting: boolean;
  confirmHistoryReuse: boolean;
  allowDuplicateGraphic: boolean;
  fieldErrors: Partial<Record<DraftField, string>>;
  commitMessage: string;
  commitStatus: DraftStatus;
}

interface FetchFailureRow {
  key: string;
  sourceId: string;
  sourceName: string;
  iconKey: string;
  code: string;
  message: string;
}

const router = useRouter();
const toast = useToastStore();

const drafts = ref<DraftItem[]>([]);
const failures = ref<FetchFailureRow[]>([]);
const fetching = ref(false);
const fetchError = ref('');
const analyzing = ref(false);
const analyzeError = ref('');
const committing = ref(false);
const submitError = ref('');
const retryingFailures = ref(false);

let sessionSeq = 0;
let analyzeSeq = 0;
let reanalyzeTimer: ReturnType<typeof setTimeout> | undefined;

const modalTitle = computed(() =>
  props.project ? `导入到「${props.project.name}」` : '导入到目标项目',
);

const createdCount = computed(
  () => drafts.value.filter((draft) => draft.commitStatus === 'created').length,
);
const replacedCount = computed(
  () => drafts.value.filter((draft) => draft.commitStatus === 'replaced').length,
);
const importedCount = computed(() => createdCount.value + replacedCount.value);
const skippedCount = computed(
  () => drafts.value.filter((draft) => draft.commitStatus === 'skipped').length,
);
const unimportedDrafts = computed(() =>
  drafts.value.filter(
    (draft) => draft.commitStatus !== 'created' && draft.commitStatus !== 'replaced',
  ),
);
const pendingCount = computed(
  () => drafts.value.filter((draft) => draft.commitStatus === null).length,
);
const selectedPendingCount = computed(
  () =>
    drafts.value.filter(
      (draft) =>
        draft.selected &&
        !draft.analyzing &&
        draft.commitStatus !== 'created' &&
        draft.commitStatus !== 'replaced',
    ).length,
);
const allComplete = computed(
  () =>
    importedCount.value > 0 &&
    unimportedDrafts.value.length === 0 &&
    failures.value.length === 0,
);
const canCommit = computed(
  () =>
    !committing.value &&
    !analyzing.value &&
    !fetching.value &&
    Boolean(props.project) &&
    selectedPendingCount.value > 0,
);
const retryMode = computed(() => importedCount.value > 0 && skippedCount.value > 0);

function isImported(draft: DraftItem): boolean {
  return draft.commitStatus === 'created' || draft.commitStatus === 'replaced';
}

function clearReanalyzeTimer(): void {
  if (reanalyzeTimer) {
    clearTimeout(reanalyzeTimer);
    reanalyzeTimer = undefined;
  }
}

function resetState(): void {
  sessionSeq += 1;
  analyzeSeq += 1;
  clearReanalyzeTimer();
  drafts.value = [];
  failures.value = [];
  fetching.value = false;
  fetchError.value = '';
  analyzing.value = false;
  analyzeError.value = '';
  committing.value = false;
  submitError.value = '';
  retryingFailures.value = false;
}

function createDraft(icon: SourceIconItem): DraftItem {
  return {
    key: iconResultKey(icon),
    icon,
    slug: suggestSlugFromIconKey(icon.iconKey),
    displayName: defaultDisplayNameForIcon(icon),
    keywordsInput: suggestKeywordsForIcon(icon).join(', '),
    selected: true,
    analysis: null,
    itemError: '',
    analyzing: false,
    replaceExisting: false,
    confirmHistoryReuse: false,
    allowDuplicateGraphic: false,
    fieldErrors: {},
    commitMessage: '',
    commitStatus: null,
  };
}

function parseSlugInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = iconSlugSchema.safeParse(trimmed);
  return parsed.success ? parsed.data : null;
}

async function fetchIconsForItems(
  items: SourceIconItem[],
): Promise<{ icons: SourceIconItem[]; failureRows: FetchFailureRow[] }> {
  const groups = groupIconsBySource(items);
  const icons: SourceIconItem[] = [];
  const failureRows: FetchFailureRow[] = [];
  for (const group of groups) {
    for (const chunk of chunkArray(group.icons, 100)) {
      try {
        const response = await sourcesApi.fetchIcons({
          sourceId: group.sourceId,
          iconKeys: chunk.map((icon) => icon.iconKey),
        });
        icons.push(...response.icons);
        const delivered = new Set(response.icons.map((icon) => iconResultKey(icon)));
        const failureMap = new Map(response.failures.map((failure) => [failure.iconKey, failure]));
        for (const icon of chunk) {
          if (delivered.has(iconResultKey(icon))) {
            continue;
          }
          const failure = failureMap.get(icon.iconKey);
          failureRows.push({
            key: iconResultKey(icon),
            sourceId: group.sourceId,
            sourceName: group.sourceName,
            iconKey: icon.iconKey,
            code: failure?.code ?? 'SOURCE_ICON_NOT_FOUND',
            message: failure?.message ?? '未能获取该图标',
          });
        }
      } catch (error) {
        const mapped = mapSourceError(error, '获取图标失败');
        for (const icon of chunk) {
          failureRows.push({
            key: iconResultKey(icon),
            sourceId: group.sourceId,
            sourceName: group.sourceName,
            iconKey: icon.iconKey,
            code: mapped.code,
            message: mapped.message,
          });
        }
      }
    }
  }
  return { icons, failureRows };
}

async function refetchFailures(
  rows: FetchFailureRow[],
): Promise<{ icons: SourceIconItem[]; remaining: FetchFailureRow[] }> {
  const icons: SourceIconItem[] = [];
  const remaining: FetchFailureRow[] = [];
  const bySource = new Map<string, FetchFailureRow[]>();
  for (const row of rows) {
    const list = bySource.get(row.sourceId) ?? [];
    list.push(row);
    bySource.set(row.sourceId, list);
  }
  for (const [sourceId, sourceRows] of bySource) {
    for (const chunk of chunkArray(sourceRows, 100)) {
      try {
        const response = await sourcesApi.fetchIcons({
          sourceId,
          iconKeys: chunk.map((row) => row.iconKey),
        });
        icons.push(...response.icons);
        const delivered = new Set(response.icons.map((icon) => iconResultKey(icon)));
        const failureMap = new Map(response.failures.map((failure) => [failure.iconKey, failure]));
        for (const row of chunk) {
          if (delivered.has(row.key)) {
            continue;
          }
          const failure = failureMap.get(row.iconKey);
          remaining.push({
            ...row,
            code: failure?.code ?? row.code,
            message: failure?.message ?? row.message,
          });
        }
      } catch (error) {
        const mapped = mapSourceError(error, '获取图标失败');
        for (const row of chunk) {
          remaining.push({
            ...row,
            code: mapped.code,
            message: mapped.message,
          });
        }
      }
    }
  }
  return { icons, remaining };
}

async function analyzeDrafts(targets: DraftItem[], seq: number): Promise<void> {
  const projectId = props.project?.id;
  if (!projectId || targets.length === 0) {
    return;
  }
  const requestSeq = ++analyzeSeq;
  for (const draft of targets) {
    draft.analyzing = true;
    draft.itemError = '';
  }
  analyzing.value = true;
  analyzeError.value = '';
  try {
    const payload = targets.map((draft) => ({
      svg: draft.icon.svg,
      fileName: draft.icon.iconKey,
      slug: parseSlugInput(draft.slug) ?? undefined,
    }));
    const response = await projectsApi.analyzeImportBatch(projectId, payload);
    if (seq !== sessionSeq || requestSeq !== analyzeSeq) {
      return;
    }
    response.items.forEach((item, index) => {
      const target = targets[index];
      if (!target) {
        return;
      }
      target.analyzing = false;
      if (item.ok && item.analysis) {
        target.analysis = item.analysis;
        target.itemError = '';
      } else {
        target.analysis = null;
        target.itemError = item.error?.message ?? '导入分析失败';
      }
    });
    for (const draft of targets) {
      draft.analyzing = false;
    }
  } catch (error) {
    if (seq !== sessionSeq || requestSeq !== analyzeSeq) {
      return;
    }
    for (const draft of targets) {
      draft.analyzing = false;
    }
    analyzeError.value = mapSourceError(error, '导入分析失败，请稍后重试').message;
  } finally {
    if (seq === sessionSeq && requestSeq === analyzeSeq) {
      analyzing.value = drafts.value.some((draft) => draft.analyzing);
    }
  }
}

async function startSession(): Promise<void> {
  resetState();
  const seq = sessionSeq;
  if (!props.project) {
    fetchError.value = '请先选择目标项目';
    return;
  }
  const items = [...props.cartItems];
  if (items.length === 0) {
    fetchError.value = '购物车为空，请先选择图标';
    return;
  }
  fetching.value = true;
  const result = await fetchIconsForItems(items);
  if (seq !== sessionSeq) {
    return;
  }
  fetching.value = false;
  failures.value = result.failureRows;
  drafts.value = result.icons.map(createDraft);
  if (result.icons.length === 0) {
    fetchError.value = failures.value.some((row) => row.code === 'SOURCE_DISABLED')
      ? '所选来源已停用，未能获取图标；可移除后选择其他来源的图标'
      : '未能获取所选图标，请查看失败原因后重试';
    return;
  }
  await analyzeDrafts(drafts.value, seq);
}

function markDirty(draft: DraftItem): void {
  draft.commitMessage = '';
  if (draft.commitStatus === 'skipped') {
    draft.commitStatus = null;
  }
}

function scheduleReanalyze(): void {
  clearReanalyzeTimer();
  reanalyzeTimer = setTimeout(() => {
    reanalyzeTimer = undefined;
    const pending = drafts.value.filter((draft) => !isImported(draft));
    void analyzeDrafts(pending, sessionSeq);
  }, 350);
}

function onSelectToggle(draft: DraftItem, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  draft.selected = checked;
  if (checked && draft.commitStatus === 'skipped') {
    markDirty(draft);
  }
}

function onSlugInput(draft: DraftItem, value: string): void {
  draft.slug = value;
  draft.replaceExisting = false;
  draft.confirmHistoryReuse = false;
  draft.allowDuplicateGraphic = false;
  delete draft.fieldErrors.slug;
  delete draft.fieldErrors.general;
  markDirty(draft);
  const trimmed = value.trim();
  if (trimmed) {
    const parsed = iconSlugSchema.safeParse(trimmed);
    if (!parsed.success) {
      draft.fieldErrors.slug = parsed.error.issues[0]?.message ?? '英文标识格式不合法';
    }
  }
  scheduleReanalyze();
}

function onDisplayNameInput(draft: DraftItem, value: string): void {
  draft.displayName = value;
  delete draft.fieldErrors.displayName;
  delete draft.fieldErrors.general;
  markDirty(draft);
}

function onKeywordsInput(draft: DraftItem, value: string): void {
  draft.keywordsInput = value;
  delete draft.fieldErrors.keywords;
  delete draft.fieldErrors.general;
  markDirty(draft);
}

function onReplaceToggle(draft: DraftItem, event: Event): void {
  draft.replaceExisting = (event.target as HTMLInputElement).checked;
  if (draft.replaceExisting) {
    draft.selected = true;
    delete draft.fieldErrors.slug;
  }
  markDirty(draft);
}

function onHistoryToggle(draft: DraftItem, event: Event): void {
  draft.confirmHistoryReuse = (event.target as HTMLInputElement).checked;
  if (draft.confirmHistoryReuse) {
    draft.selected = true;
  }
  markDirty(draft);
}

function onDuplicateToggle(draft: DraftItem, event: Event): void {
  draft.allowDuplicateGraphic = (event.target as HTMLInputElement).checked;
  if (draft.allowDuplicateGraphic) {
    draft.selected = true;
  }
  markDirty(draft);
}

function slugError(draft: DraftItem): string {
  if (draft.fieldErrors.slug) {
    return draft.fieldErrors.slug;
  }
  if (draft.analysis?.batchSlugConflict) {
    return '同批次英文标识重复';
  }
  return '';
}

function duplicateInfo(draft: DraftItem): ImportAnalysis['duplicateGraphic'] {
  const duplicate = draft.analysis?.duplicateGraphic;
  if (!duplicate) {
    return null;
  }
  if (draft.replaceExisting && draft.analysis?.slugConflict) {
    const ignoredId = draft.analysis.slugConflict.existingIcon.id;
    const existingIcons = duplicate.existingIcons.filter((icon) => icon.id !== ignoredId);
    if (existingIcons.length === 0 && duplicate.batchIndices.length === 0) {
      return null;
    }
    return { existingIcons, batchIndices: duplicate.batchIndices };
  }
  return duplicate;
}

function duplicateSummary(draft: DraftItem): string {
  const info = duplicateInfo(draft);
  if (!info) {
    return '';
  }
  const parts: string[] = [];
  if (info.existingIcons.length > 0) {
    parts.push(
      `项目已有相同图形：${info.existingIcons.map((icon) => icon.slug).join('、')}`,
    );
  }
  if (info.batchIndices.length > 0) {
    parts.push(`同批次第 ${info.batchIndices.map((index) => index + 1).join('、')} 项图形相同`);
  }
  return parts.join('；');
}

function historyLabel(history: NonNullable<ImportAnalysis['historyReuse']>): string {
  const code = history.lastUnicode === null ? '无编码' : formatUnicode(history.lastUnicode);
  const fate =
    history.fate === 'deleted'
      ? '曾被删除'
      : `曾被改名（→ ${history.renamedToSlug ?? '—'}）`;
  return `旧标识 ${history.slug} ${fate}，旧编码 ${code} 不转移；确认复用后旧 Class 可能指向新图形。`;
}

async function retryFetchFailures(): Promise<void> {
  if (retryingFailures.value || failures.value.length === 0) {
    return;
  }
  const seq = sessionSeq;
  retryingFailures.value = true;
  const result = await refetchFailures([...failures.value]);
  if (seq !== sessionSeq) {
    return;
  }
  failures.value = result.remaining;
  retryingFailures.value = false;
  const existingKeys = new Set(drafts.value.map((draft) => draft.key));
  const newDrafts = result.icons
    .map(createDraft)
    .filter((draft) => !existingKeys.has(draft.key));
  if (newDrafts.length > 0) {
    drafts.value.push(...newDrafts);
    fetchError.value = '';
    await analyzeDrafts(newDrafts, seq);
  }
  if (result.remaining.length === 0 && newDrafts.length === 0) {
    fetchError.value = '';
  }
}

async function commitSelected(): Promise<void> {
  submitError.value = '';
  const projectId = props.project?.id;
  if (!projectId) {
    submitError.value = '请先选择目标项目';
    return;
  }
  clearReanalyzeTimer();
  const targets = drafts.value.filter(
    (draft) => draft.selected && !isImported(draft) && !draft.analyzing,
  );
  if (targets.length === 0) {
    submitError.value = '请至少勾选一枚待导入图标';
    return;
  }
  const prepared: Array<{ draft: DraftItem; payload: ImportBatchItemInput }> = [];
  let firstError = '';
  for (const draft of targets) {
    draft.fieldErrors = {};
    draft.itemError = '';
    if (draft.analysis?.batchSlugConflict) {
      draft.fieldErrors.slug = '同批次英文标识重复';
      firstError ||= '同一批次存在重复的英文标识，请修改标识或取消勾选重复项';
      continue;
    }
    const keywords = parseKeywords(draft.keywordsInput);
    const parsed = importBatchItemSchema.safeParse({
      svg: draft.icon.svg,
      slug: draft.slug.trim(),
      displayName: draft.displayName.trim() || undefined,
      keywords: keywords.length > 0 ? keywords : undefined,
      sourceMeta: buildSourceMeta(draft.icon),
      replaceExisting: draft.replaceExisting || undefined,
      confirmHistoryReuse: draft.confirmHistoryReuse || undefined,
      allowDuplicateGraphic: draft.allowDuplicateGraphic || undefined,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? '');
        if (field === 'slug' || field === 'displayName' || field === 'keywords') {
          if (!draft.fieldErrors[field]) {
            draft.fieldErrors[field] = issue.message;
          }
        } else if (!draft.fieldErrors.general) {
          draft.fieldErrors.general = issue.message;
        }
      }
      firstError ||= '请修正标红的图标字段后再导入';
      continue;
    }
    prepared.push({ draft, payload: parsed.data });
  }
  if (firstError || prepared.length !== targets.length) {
    submitError.value = firstError || '请修正输入后再导入';
    return;
  }

  committing.value = true;
  try {
    const response = await projectsApi.commitImportBatch(
      projectId,
      prepared.map((entry) => entry.payload),
    );
    const importedKeys: string[] = [];
    response.results.forEach((result, index) => {
      const entry = prepared[index];
      if (!entry) {
        return;
      }
      const draft = entry.draft;
      draft.commitStatus = result.status;
      draft.commitMessage = describeCommitResult(result);
      if (result.status === 'created' || result.status === 'replaced') {
        draft.selected = false;
        importedKeys.push(draft.key);
      } else {
        if (result.reason === 'SLUG_CONFLICT') {
          draft.fieldErrors.slug = result.message ?? '英文标识已存在';
        }
        if (result.reason === 'HISTORY_REUSE_UNCONFIRMED') {
          draft.confirmHistoryReuse = false;
        }
        if (result.reason === 'DUPLICATE_GRAPHIC') {
          draft.allowDuplicateGraphic = false;
        }
      }
    });
    if (importedKeys.length > 0) {
      emit('imported', importedKeys);
    }
    const remaining = drafts.value.filter((draft) => !isImported(draft));
    if (remaining.length > 0) {
      await analyzeDrafts(remaining, sessionSeq);
    }
    if (importedKeys.length > 0) {
      const skipped = response.results.length - importedKeys.length;
      toast.show(
        skipped === 0
          ? `已导入 ${importedKeys.length} 枚图标`
          : `已导入 ${importedKeys.length} 枚图标，${skipped} 项未导入`,
        skipped === 0 ? 'default' : 'danger',
      );
    } else {
      toast.show('没有图标被导入，请查看未导入原因', 'danger');
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
      for (const issue of parseImportValidationIssues(error.details)) {
        const entry = prepared[issue.index];
        if (!entry) {
          continue;
        }
        if (issue.field === 'slug' || issue.field === 'displayName' || issue.field === 'keywords') {
          if (!entry.draft.fieldErrors[issue.field]) {
            entry.draft.fieldErrors[issue.field] = issue.message;
          }
        } else if (!entry.draft.fieldErrors.general) {
          entry.draft.fieldErrors.general = issue.message;
        }
      }
    }
    submitError.value = mapSourceError(error, '导入失败，请稍后重试').message;
    toast.show(submitError.value, 'danger');
  } finally {
    committing.value = false;
  }
}

async function retrySkipped(): Promise<void> {
  for (const draft of drafts.value) {
    if (draft.commitStatus === 'skipped') {
      draft.selected = true;
    }
  }
  const pending = drafts.value.filter((draft) => !isImported(draft));
  if (pending.length > 0) {
    await analyzeDrafts(pending, sessionSeq);
  }
  await commitSelected();
}

function goProject(): void {
  if (!props.project) {
    return;
  }
  emit('close');
  void router.push(`/projects/${props.project.id}`);
}

function onPrimaryAction(): void {
  if (retryMode.value) {
    void retrySkipped();
  } else {
    void commitSelected();
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      void startSession();
    } else {
      resetState();
    }
  },
);

onBeforeUnmount(() => {
  clearReanalyzeTimer();
  sessionSeq += 1;
});
</script>

<template>
  <RModal :open="open" :title="modalTitle" size="lg" @close="emit('close')">
    <div v-if="fetching" class="empty-box mono">FETCHING ICON SVG &amp; SOURCE METADATA...</div>

    <div v-if="fetchError" class="form-error" role="alert">{{ fetchError }}</div>

    <div v-if="importedCount > 0 || skippedCount > 0" class="card-box result-card">
      <div class="result-line">
        <strong>导入结果</strong>
        <span class="mono">
          成功 {{ importedCount }}（新建 {{ createdCount }} / 覆盖 {{ replacedCount }}） · 跳过
          {{ skippedCount }} · 待导入 {{ pendingCount }} · 拉取失败 {{ failures.length }}
        </span>
      </div>
      <p v-if="allComplete" class="field-hint">
        全部所选图标已写入项目草稿，来源与许可信息随图标保存。
      </p>
      <p v-else class="field-hint">
        成功项已从购物车移除；未导入项可修正标识或勾选冲突确认后重试。
      </p>
      <div class="result-actions">
        <RButton size="sm" variant="primary" @click="goProject">前往项目工作台 →</RButton>
      </div>
    </div>

    <div v-if="failures.length > 0" class="failure-block">
      <div class="section-head">
        <span class="mono">拉取失败 {{ failures.length }} 项</span>
        <RButton size="sm" :disabled="retryingFailures" @click="retryFetchFailures">
          {{ retryingFailures ? 'RETRYING...' : '重试拉取失败项' }}
        </RButton>
      </div>
      <ul class="failure-list">
        <li v-for="failure in failures" :key="failure.key" class="failure-row">
          <span class="failure-name">
            {{ failure.sourceName }} · <span class="mono">{{ failure.iconKey }}</span>
          </span>
          <span class="failure-message">{{ failure.message }}</span>
        </li>
      </ul>
    </div>

    <div v-if="analyzing" class="mono mast-index">正在检查英文标识与图形冲突...</div>
    <div v-if="analyzeError" class="form-error" role="alert">{{ analyzeError }}</div>

    <ul v-if="drafts.length > 0" class="draft-list">
      <li
        v-for="draft in drafts"
        :key="draft.key"
        class="draft-row"
        :class="{
          'draft-imported': isImported(draft),
          'draft-skipped': draft.commitStatus === 'skipped',
        }"
      >
        <div class="draft-head">
          <label class="draft-select">
            <input
              type="checkbox"
              :checked="draft.selected"
              :disabled="isImported(draft) || committing"
              @change="onSelectToggle(draft, $event)"
            />
            <span class="draft-thumb">
              <SvgGlyph :svg="draft.icon.svg" preserve-color />
            </span>
          </label>
          <div class="draft-identity">
            <div class="draft-title-line">
              <strong class="draft-name">
                {{ draft.icon.displayName || draft.icon.iconName || draft.icon.iconKey }}
              </strong>
              <span class="mono mast-index">{{ draft.icon.iconKey }}</span>
              <RTag variant="default">{{ draft.icon.sourceName }}</RTag>
              <RTag v-if="draft.commitStatus === 'created'" variant="mint">已导入</RTag>
              <RTag v-else-if="draft.commitStatus === 'replaced'" variant="blue">已覆盖</RTag>
              <RTag v-else-if="draft.commitStatus === 'skipped'" variant="warn">未导入</RTag>
            </div>
            <div class="draft-meta mono mast-index">
              {{ draft.icon.originalId }} · 许可 {{ draft.icon.license || '未声明' }}
              <template v-if="draft.icon.collectionName">
                · {{ draft.icon.collectionName }}
              </template>
            </div>
          </div>
        </div>

        <div v-if="isImported(draft) || draft.commitStatus === 'skipped'" class="draft-message">
          {{ draft.commitMessage }}
        </div>

        <template v-if="!isImported(draft)">
          <div class="draft-fields">
            <RInput
              :model-value="draft.slug"
              label="英文标识"
              mono
              :disabled="committing"
              :error="slugError(draft)"
              @update:model-value="onSlugInput(draft, $event)"
            />
            <RInput
              :model-value="draft.displayName"
              label="显示名称"
              :disabled="committing"
              :error="draft.fieldErrors.displayName"
              @update:model-value="onDisplayNameInput(draft, $event)"
            />
            <RInput
              :model-value="draft.keywordsInput"
              label="搜索关键词（逗号分隔）"
              :disabled="committing"
              :error="draft.fieldErrors.keywords"
              @update:model-value="onKeywordsInput(draft, $event)"
            />
          </div>

          <div v-if="draft.itemError" class="form-error" role="alert">{{ draft.itemError }}</div>
          <div v-if="draft.fieldErrors.general" class="form-error" role="alert">
            {{ draft.fieldErrors.general }}
          </div>

          <div v-if="draft.analysis?.slugConflict" class="conflict-box">
            <div class="conflict-text">
              项目已存在英文标识
              <span class="mono">{{ draft.analysis.slugConflict.existingIcon.slug }}</span>
              （{{ draft.analysis.slugConflict.existingIcon.displayName }}）。不覆盖将跳过该项。
            </div>
            <label class="check-line">
              <input
                type="checkbox"
                :checked="draft.replaceExisting"
                :disabled="committing"
                @change="onReplaceToggle(draft, $event)"
              />
              <span>覆盖已有图标（替换图形、名称与来源许可信息）</span>
            </label>
          </div>

          <div v-if="draft.analysis?.historyReuse" class="conflict-box warn-box">
            <div class="conflict-text">{{ historyLabel(draft.analysis.historyReuse) }}</div>
            <label class="check-line">
              <input
                type="checkbox"
                :checked="draft.confirmHistoryReuse"
                :disabled="committing"
                @change="onHistoryToggle(draft, $event)"
              />
              <span>确认复用历史标识</span>
            </label>
          </div>

          <div v-if="duplicateSummary(draft)" class="conflict-box warn-box">
            <div class="conflict-text">{{ duplicateSummary(draft) }}</div>
            <label class="check-line">
              <input
                type="checkbox"
                :checked="draft.allowDuplicateGraphic"
                :disabled="committing"
                @change="onDuplicateToggle(draft, $event)"
              />
              <span>允许导入相同图形</span>
            </label>
          </div>
        </template>
      </li>
    </ul>

    <div v-if="submitError" class="form-error" role="alert">{{ submitError }}</div>

    <template #footer>
      <RButton :disabled="committing" @click="emit('close')">关闭</RButton>
      <RButton
        v-if="allComplete"
        variant="primary"
        :disabled="committing"
        @click="goProject"
      >
        前往项目工作台
      </RButton>
      <RButton
        v-else
        variant="primary"
        :disabled="!canCommit"
        @click="onPrimaryAction"
      >
        {{
          committing
            ? 'IMPORTING...'
            : retryMode
              ? '重试未导入项'
              : `确认导入（${selectedPendingCount} 枚）`
        }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.empty-box {
  border: 1px dashed var(--line);
  padding: 28px 16px;
  text-align: center;
  color: var(--ink-2);
  font-size: 11px;
}

.result-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-left: 4px solid var(--mint);
}

.result-line {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.result-line strong {
  font-size: 14px;
}

.result-line .mono {
  font-size: 11px;
  color: var(--ink-2);
}

.result-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.failure-block {
  border: 1px solid var(--warn);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: var(--warn);
  font-size: 11px;
}

.failure-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 140px;
  overflow-y: auto;
}

.failure-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-size: 12px;
  padding: 4px 0;
  border-top: 1px solid var(--line);
}

.failure-name {
  color: var(--ink);
}

.failure-message {
  color: var(--warn);
}

.draft-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.draft-row {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.draft-imported {
  border-color: var(--mint);
  background: var(--bg);
}

.draft-skipped {
  border-color: var(--warn);
}

.draft-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.draft-select {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.draft-thumb {
  width: 40px;
  height: 40px;
  padding: 7px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  display: block;
}

.draft-identity {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.draft-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.draft-name {
  font-size: 15px;
  letter-spacing: -0.01em;
}

.draft-meta {
  line-height: 1.5;
  word-break: break-word;
}

.draft-message {
  font-size: 12px;
  color: var(--ink-2);
}

.draft-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.draft-fields > :last-child {
  grid-column: 1 / -1;
}

.conflict-box {
  border: 1px solid var(--line);
  border-left: 4px solid var(--klein);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: var(--bg);
}

.warn-box {
  border-left-color: var(--warn);
}

.conflict-text {
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-2);
}

.check-line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  cursor: pointer;
}

@media (max-width: 620px) {
  .draft-fields {
    grid-template-columns: 1fr;
  }
}
</style>
