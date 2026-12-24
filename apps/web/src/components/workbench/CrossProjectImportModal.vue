<script setup lang="ts">
import type {
  CopyAnalyzeItemResult,
  GroupItem,
  IconItem,
  ProjectSummary,
  ReleaseSummary,
} from '@rinova/shared';
import { computed, nextTick, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatVersionLabel } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import SvgGlyph from '../SvgGlyph.vue';
import {
  createCleanCrossSelectionState,
  pickSingleOrMulti,
} from './import-modals-state';
import { filterSource, readSource, type SourcePreview } from './project-source';

const props = withDefaults(
  defineProps<{
    open: boolean;
    project: ProjectSummary;
    groups: GroupItem[];
    existingIcons: IconItem[];
    defaultGroupId?: string;
  }>(),
  {
    defaultGroupId: '',
  },
);

const emit = defineEmits<{
  close: [];
  imported: [count: number];
  groupsChanged: [];
}>();

const toast = useToastStore();

const otherProjects = ref<ProjectSummary[]>([]);
const projectsLoading = ref(false);
const projectsError = ref('');

const sourceProjectId = ref('');
const sourceScope = ref('');
const sourceReleases = ref<ReleaseSummary[]>([]);
const sourceDraftGroups = ref<GroupItem[]>([]);
const draftDenied = ref(false);
const sourceLoading = ref(false);
const sourceIconsLoading = ref(false);
const sourceIcons = ref<SourcePreview[]>([]);
let sourceToken = 0;

// Selection & filter state (cleared immediately on project or version switch)
const multiSelect = ref(false);
const pickedIds = ref<string[]>([]);
const query = ref('');
const groupFilter = ref('__all__');
const copyAnalysis = ref<CopyAnalyzeItemResult[] | null>(null);
const copyActions = ref<Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }>>({});
const copyError = ref('');
const copyAnalyzing = ref(false);
const copyCommitting = ref(false);

// Target group & inline create
const targetGroupId = ref('');
const creatingGroup = ref(false);
const newGroupName = ref('');
const newGroupBusy = ref(false);
const newGroupError = ref('');

const busy = computed(() => copyAnalyzing.value || copyCommitting.value);

const sourceProjectOptions = computed<SelectOption[]>(() =>
  otherProjects.value.map((p) => ({
    value: p.id,
    label: `${p.name} (${p.iconCount})`,
  })),
);

const sourceScopeOptions = computed<SelectOption[]>(() => [
  ...sourceReleases.value.map((rel, index) => ({
    value: rel.id,
    label: `${formatVersionLabel(rel.version)}${index === 0 ? ' · 最新' : ''} (${rel.iconCount})`,
  })),
  ...(draftDenied.value ? [] : [{ value: 'draft', label: '当前草稿' }]),
]);

const sourceGroupOptions = computed<SelectOption[]>(() => {
  const opts: SelectOption[] = [{ value: '__all__', label: '全部分组' }];
  if (sourceScope.value === 'draft') {
    for (const g of sourceDraftGroups.value) {
      opts.push({ value: g.id, label: g.name });
    }
    if (sourceIcons.value.some((i) => !i.groupId)) {
      opts.push({ value: '__ungrouped__', label: '未分组' });
    }
  } else {
    const names = Array.from(
      new Set(
        sourceIcons.value
          .map((i) => i.groupName)
          .filter((name): name is string => Boolean(name)),
      ),
    );
    for (const name of names) {
      opts.push({ value: name, label: name });
    }
    if (sourceIcons.value.some((i) => !i.groupName)) {
      opts.push({ value: '__ungrouped__', label: '未分组' });
    }
  }
  return opts;
});

const targetGroupOptions = computed<SelectOption[]>(() => [
  { value: '', label: '未分组' },
  ...props.groups.map((g) => ({ value: g.id, label: g.name })),
]);

const filteredIcons = computed(() =>
  filterSource(sourceIcons.value, query.value, groupFilter.value),
);

const allVisibleSelected = computed(
  () =>
    filteredIcons.value.length > 0 &&
    filteredIcons.value.every((icon) => pickedIds.value.includes(icon.id)),
);

const conflictRows = computed(
  () => (copyAnalysis.value ?? []).filter((row) => row.status !== 'ready'),
);

function applyCleanSelection(): void {
  const clean = createCleanCrossSelectionState();
  pickedIds.value = clean.pickedIds;
  query.value = clean.query;
  groupFilter.value = clean.groupFilter;
  copyAnalysis.value = clean.analysis;
  copyActions.value = clean.actions;
  copyError.value = clean.error;
}

function resetModal(): void {
  sourceToken += 1;
  otherProjects.value = [];
  projectsError.value = '';
  sourceProjectId.value = '';
  sourceScope.value = '';
  sourceReleases.value = [];
  sourceDraftGroups.value = [];
  sourceIcons.value = [];
  draftDenied.value = false;
  multiSelect.value = false;
  applyCleanSelection();
  targetGroupId.value =
    props.defaultGroupId && props.groups.some((g) => g.id === props.defaultGroupId)
      ? props.defaultGroupId
      : '';
  creatingGroup.value = false;
  newGroupName.value = '';
  newGroupError.value = '';
}

async function loadProjects(): Promise<void> {
  projectsLoading.value = true;
  projectsError.value = '';
  try {
    const res = await projectsApi.list('');
    const candidates = res.projects.filter((p) => p.id !== props.project.id);
    otherProjects.value = candidates;
    if (candidates[0]) {
      await onSourceProjectChange(candidates[0].id);
    }
  } catch (error) {
    projectsError.value = formatErrorMessage(error, '加载其他可读项目失败');
  } finally {
    projectsLoading.value = false;
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      resetModal();
      void loadProjects();
    } else {
      sourceToken += 1;
    }
  },
);

async function onSourceProjectChange(nextProjectId: string): Promise<void> {
  if (!nextProjectId || busy.value) {
    return;
  }
  const token = ++sourceToken;
  sourceProjectId.value = nextProjectId;
  sourceReleases.value = [];
  sourceDraftGroups.value = [];
  sourceIcons.value = [];
  draftDenied.value = false;
  sourceScope.value = '';
  // 切换来源项目立即清空失效选择
  applyCleanSelection();
  sourceLoading.value = true;
  try {
    const { releases } = await projectsApi.listReleases(nextProjectId);
    if (token !== sourceToken) {
      return;
    }
    sourceReleases.value = releases;
    const defaultScope = releases[0]?.id ?? 'draft';
    await onSourceScopeChange(defaultScope, token);
  } catch (error) {
    if (token === sourceToken) {
      copyError.value = formatErrorMessage(error, '读取来源项目版本失败');
    }
  } finally {
    if (token === sourceToken) {
      sourceLoading.value = false;
    }
  }
}

async function onSourceScopeChange(
  nextScope: string,
  inheritedToken?: number,
): Promise<void> {
  const pid = sourceProjectId.value;
  if (!pid || !nextScope || busy.value) {
    return;
  }
  const token = inheritedToken ?? ++sourceToken;
  sourceScope.value = nextScope;
  sourceIcons.value = [];
  sourceDraftGroups.value = [];
  // 切换版本或草稿立即清空失效选择，避免误导入其他版本
  applyCleanSelection();
  sourceIconsLoading.value = true;
  try {
    if (nextScope === 'draft') {
      try {
        const groupsRes = await projectsApi.listGroups(pid);
        if (token === sourceToken) {
          sourceDraftGroups.value = groupsRes.groups;
        }
      } catch {
        // 忽略分组列表读取失败
      }
    }
    await readSource(
      pid,
      nextScope,
      () => token === sourceToken,
      (rows) => sourceIcons.value.push(...rows),
    );
  } catch (error) {
    if (token !== sourceToken) {
      return;
    }
    sourceIcons.value = [];
    if (nextScope === 'draft' && error instanceof ApiError && error.status === 403) {
      draftDenied.value = true;
      sourceScope.value = sourceReleases.value[0]?.id ?? '';
      if (sourceScope.value) {
        await onSourceScopeChange(sourceScope.value, token);
        return;
      }
    }
    copyError.value = formatErrorMessage(error, '读取来源图标失败');
  } finally {
    if (token === sourceToken) {
      sourceIconsLoading.value = false;
    }
  }
}

function toggleMultiMode(): void {
  multiSelect.value = !multiSelect.value;
  pickedIds.value = [];
  copyAnalysis.value = null;
  copyActions.value = {};
}

function handlePickIcon(id: string): void {
  if (busy.value) {
    return;
  }
  copyError.value = '';
  copyAnalysis.value = null;
  const { next, limitReached } = pickSingleOrMulti(
    pickedIds.value,
    id,
    multiSelect.value,
    200,
  );
  if (limitReached) {
    copyError.value = '单次最多导入 200 枚图标';
    return;
  }
  pickedIds.value = next;
}

function toggleSelectAllVisible(): void {
  if (!multiSelect.value || busy.value) {
    return;
  }
  copyError.value = '';
  copyAnalysis.value = null;
  const visible = filteredIcons.value.map((i) => i.id);
  if (visible.length === 0) {
    return;
  }
  const clear = visible.every((id) => pickedIds.value.includes(id));
  if (clear) {
    const removeSet = new Set(visible);
    pickedIds.value = pickedIds.value.filter((id) => !removeSet.has(id));
    return;
  }
  const next = [...pickedIds.value];
  for (const id of visible) {
    if (next.length >= 200) {
      copyError.value = '已达到单次 200 枚上限';
      break;
    }
    if (!next.includes(id)) {
      next.push(id);
    }
  }
  pickedIds.value = next;
}

function isResolvableConflict(status: CopyAnalyzeItemResult['status']): boolean {
  return (
    status === 'slug_conflict' ||
    status === 'batch_slug_conflict' ||
    status === 'history_slug' ||
    status === 'duplicate_graphic'
  );
}

function conflictOptions(status: CopyAnalyzeItemResult['status']): SelectOption[] {
  const opts: SelectOption[] = [];
  if (status === 'duplicate_graphic' || status === 'history_slug') {
    opts.push({ value: 'copy', label: '确认导入' });
  }
  opts.push({ value: 'rename', label: '改名导入' });
  opts.push({ value: 'skip', label: '跳过此项' });
  return opts;
}

function rowKey(row: CopyAnalyzeItemResult): string {
  return row.clientKey ?? `${row.sourceIconId}::${row.index}`;
}

function buildAutoUniqueSlug(baseSlug: string, used: Set<string>): string {
  let candidate = baseSlug;
  let n = 2;
  while (used.has(candidate)) {
    const suffix = `-${n}`;
    candidate = `${baseSlug.slice(0, 64 - suffix.length).replace(/-+$/, '')}${suffix}`;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

async function analyzeAndMaybeCommit(): Promise<void> {
  if (
    busy.value ||
    sourceIconsLoading.value ||
    !sourceProjectId.value ||
    !sourceScope.value ||
    pickedIds.value.length === 0
  ) {
    return;
  }
  if (props.project.status !== 'active') {
    copyError.value = '当前目标项目已归档，无法导入图标';
    return;
  }

  copyAnalyzing.value = true;
  copyError.value = '';
  try {
    const selectedSet = new Set(pickedIds.value);
    const picked = sourceIcons.value.filter((i) => selectedSet.has(i.id));
    const isDraft = sourceScope.value === 'draft';
    const analyzed = await projectsApi.analyzeCopy(props.project.id, {
      items: picked.map((icon) => ({
        clientKey: icon.id,
        sourceType: isDraft ? 'draft' : 'release',
        sourceProjectId: sourceProjectId.value,
        sourceReleaseId: isDraft ? undefined : sourceScope.value,
        sourceIconId: icon.id,
        expectedSourceUpdatedAt: icon.updatedAt,
      })),
    });

    const usedSlugs = new Set(props.existingIcons.map((i) => i.slug));
    const map: Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }> = {};
    for (const row of analyzed.items) {
      const key = rowKey(row);
      const baseSlug = row.targetSlug || row.sourceSlug || 'icon';
      if (row.status === 'ready') {
        usedSlugs.add(baseSlug);
        map[key] = { action: 'copy', slug: baseSlug };
      } else if (
        row.status === 'slug_conflict' ||
        row.status === 'batch_slug_conflict'
      ) {
        map[key] = {
          action: 'rename',
          slug: buildAutoUniqueSlug(baseSlug, usedSlugs),
        };
      } else if (
        row.status === 'duplicate_graphic' ||
        row.status === 'history_slug'
      ) {
        usedSlugs.add(baseSlug);
        map[key] = { action: 'copy', slug: baseSlug };
      } else {
        map[key] = { action: 'skip', slug: '' };
      }
    }

    copyAnalysis.value = analyzed.items;
    copyActions.value = map;

    if (!analyzed.items.some((r) => r.status !== 'ready')) {
      await commitCopyNow();
    }
  } catch (error) {
    copyError.value = formatErrorMessage(error, '跨项目导入预检失败');
  } finally {
    copyAnalyzing.value = false;
  }
}

async function commitCopyNow(): Promise<void> {
  if (!copyAnalysis.value || !sourceProjectId.value || copyCommitting.value) {
    return;
  }
  copyCommitting.value = true;
  copyError.value = '';
  try {
    const isDraft = sourceScope.value === 'draft';
    const iconById = new Map(sourceIcons.value.map((i) => [i.id, i]));
    const items = copyAnalysis.value
      .map((row) => {
        const key = rowKey(row);
        const src = iconById.get(key);
        const dec = copyActions.value[key];
        if (!src || !dec) {
          return null;
        }
        const blocked = row.status !== 'ready' && !isResolvableConflict(row.status);
        const shouldSkip = blocked || dec.action === 'skip';
        return {
          clientKey: src.id,
          sourceType: (isDraft ? 'draft' : 'release') as 'draft' | 'release',
          sourceProjectId: sourceProjectId.value,
          sourceReleaseId: isDraft ? undefined : sourceScope.value,
          sourceIconId: src.id,
          expectedSourceUpdatedAt: src.updatedAt,
          slug: dec.slug.trim() || undefined,
          skip: shouldSkip || undefined,
          allowDuplicateGraphic:
            row.status === 'duplicate_graphic' && !shouldSkip ? true : undefined,
          confirmHistoryReuse:
            row.status === 'history_slug' && !shouldSkip ? true : undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const res = await projectsApi.commitCopy(props.project.id, { items });
    const createdIds = res.results
      .filter((r) => r.status === 'created' && r.icon)
      .map((r) => r.icon!.id);

    if (createdIds.length > 0 && targetGroupId.value) {
      await projectsApi.moveGroupBatch(props.project.id, {
        selection: { mode: 'ids', ids: createdIds },
        groupId: targetGroupId.value,
      });
    }

    if (res.createdCount > 0) {
      const groupName =
        props.groups.find((g) => g.id === targetGroupId.value)?.name ?? '未分组';
      emit('imported', res.createdCount);
      if (res.failedCount === 0) {
        toast.show(
          `已导入 ${res.createdCount} 枚图标到「${props.project.name} · ${groupName}」${
            res.skippedCount > 0 ? `（跳过 ${res.skippedCount} 项）` : ''
          }`,
          'ok',
        );
        emit('close');
        return;
      }
      toast.show(`已导入 ${res.createdCount} 枚，${res.failedCount} 项失败`, 'warn');
    }

    if (res.failedCount > 0) {
      pickedIds.value = res.results
        .filter((r) => r.status === 'failed')
        .map((r) => r.sourceIconId);
      copyAnalysis.value = null;
      copyError.value =
        res.results.find((r) => r.status === 'failed')?.message ||
        `有 ${res.failedCount} 项未能导入，请核对标识后重试`;
    } else if (res.createdCount === 0) {
      copyError.value = '全部勾选项均被跳过，未写入新图标';
      copyAnalysis.value = null;
    }
  } catch (error) {
    copyAnalysis.value = null;
    copyError.value = formatErrorMessage(error, '跨项目导入失败');
  } finally {
    copyCommitting.value = false;
  }
}

async function createInlineGroup(): Promise<void> {
  const name = newGroupName.value.trim();
  if (!name || name === '未分组') {
    newGroupError.value = '请输入有效的新分组名称';
    return;
  }
  if (props.groups.some((g) => g.name === name)) {
    newGroupError.value = '分组名称已存在，已保留当前选图，请更换名称';
    return;
  }
  newGroupBusy.value = true;
  newGroupError.value = '';
  try {
    const res = await projectsApi.createGroup(props.project.id, { name });
    emit('groupsChanged');
    targetGroupId.value = res.group.id;
    creatingGroup.value = false;
    newGroupName.value = '';
    toast.show(`已创建并选中分组「${res.group.name}」`);
  } catch (error) {
    newGroupError.value = formatErrorMessage(error, '创建分组失败，已保留当前选图');
  } finally {
    newGroupBusy.value = false;
  }
}

async function openNewGroupInput(): Promise<void> {
  creatingGroup.value = true;
  newGroupError.value = '';
  await nextTick();
  document.querySelector<HTMLInputElement>('[data-testid="cross-new-group-input"]')?.focus();
}
</script>

<template>
  <RModal :open="open" title="从其他项目导入" size="lg" @close="!busy && emit('close')">
    <div class="cross-shell" :inert="busy">
      <div v-if="projectsLoading && otherProjects.length === 0" class="cross-empty">
        正在读取其他可读项目…
      </div>

      <div v-else-if="projectsError" class="form-error" role="alert">
        <span>{{ projectsError }}</span>
        <button type="button" class="btn btn-xs" @click="loadProjects">重试</button>
      </div>

      <div v-else-if="otherProjects.length === 0" class="cross-empty">
        <strong>暂无其他可导入的项目</strong>
        <p class="field-hint">当前空间内没有除「{{ project.name }}」以外的其他可读图标项目。</p>
      </div>

      <template v-else>
        <!-- Top 3 fields: Source Project / Source Version / Target Group -->
        <div class="cross-fields">
          <div class="field">
            <label class="field-label">来源项目</label>
            <RSelect
              :model-value="sourceProjectId"
              :options="sourceProjectOptions"
              aria-label="来源项目"
              @update:model-value="onSourceProjectChange(String($event))"
            />
          </div>

          <div class="field">
            <label class="field-label">版本</label>
            <RSelect
              :model-value="sourceScope"
              :options="sourceScopeOptions"
              aria-label="版本"
              :disabled="sourceLoading || sourceScopeOptions.length === 0"
              @update:model-value="onSourceScopeChange(String($event))"
            />
          </div>

          <div class="field">
            <label class="field-label">目标分组（{{ project.name }}）</label>
            <div v-if="creatingGroup" class="cross-inline-group">
              <input
                v-model="newGroupName"
                type="text"
                class="input"
                maxlength="32"
                placeholder="新分组名称"
                aria-label="新分组名称"
                data-testid="cross-new-group-input"
                @keydown.enter.prevent="createInlineGroup"
              />
              <RButton
                size="sm"
                :disabled="newGroupBusy"
                @click="creatingGroup = false; newGroupError = ''"
              >
                取消
              </RButton>
              <RButton
                size="sm"
                variant="primary"
                :disabled="newGroupBusy"
                @click="createInlineGroup"
              >
                创建
              </RButton>
            </div>
            <div v-else class="cross-inline-group">
              <RSelect
                v-model="targetGroupId"
                :options="targetGroupOptions"
                aria-label="目标分组"
                style="flex: 1; min-width: 0"
              />
              <button
                type="button"
                class="btn btn-icon"
                title="新建分组"
                aria-label="新建分组"
                @click="openNewGroupInput"
              >
                <AppIcon name="plus" :size="15" />
              </button>
            </div>
          </div>
        </div>

        <!-- Inline Conflict & Rename Preflight Panel (when conflicts detected) -->
        <section
          v-if="copyAnalysis && conflictRows.length > 0"
          class="cross-conflicts"
          aria-label="冲突与改名确认"
        >
          <div class="conflict-head">
            <strong>检测到 {{ conflictRows.length }} 项重名、重复图形或历史标识，请确认处理方式</strong>
            <button type="button" class="btn btn-xs" @click="copyAnalysis = null">
              返回选图
            </button>
          </div>

          <div class="conflict-list">
            <div v-for="row in conflictRows" :key="rowKey(row)" class="conflict-row">
              <SvgGlyph :svg="row.previewSvg" :size="20" :preserve-color="row.preserveColor" />
              <span class="mono conflict-slug">{{ row.sourceSlug }}</span>
              <span
                class="tag"
                :class="isResolvableConflict(row.status) ? 'tag-warn' : 'tag-danger'"
              >
                {{ row.message || row.status }}
              </span>

              <template v-if="isResolvableConflict(row.status) && copyActions[rowKey(row)]">
                <RSelect
                  size="sm"
                  :model-value="copyActions[rowKey(row)]!.action"
                  :options="conflictOptions(row.status)"
                  aria-label="冲突处理方式"
                  class="conflict-select"
                  @update:model-value="
                    (val) =>
                      (copyActions[rowKey(row)]!.action = val as 'copy' | 'rename' | 'skip')
                  "
                />
                <input
                  v-if="copyActions[rowKey(row)]!.action === 'rename'"
                  v-model="copyActions[rowKey(row)]!.slug"
                  type="text"
                  class="input mono conflict-input"
                  aria-label="新英文标识"
                />
              </template>
            </div>
          </div>
        </section>

        <!-- Search + Source Group Filter + Explicit Multi-Select -->
        <div class="cross-tools">
          <RSelect
            v-if="sourceGroupOptions.length > 1"
            v-model="groupFilter"
            :options="sourceGroupOptions"
            aria-label="按来源分组筛选"
            class="cross-group-filter"
          />

          <div class="search-box cross-search">
            <span class="search-box-icon"><AppIcon name="search" :size="14" /></span>
            <input
              v-model="query"
              type="search"
              class="input"
              aria-label="搜索来源图标"
              placeholder="搜索图标名称、英文标识或关键词"
              data-testid="cross-icon-search"
            />
            <button
              v-if="query"
              type="button"
              class="search-box-clear"
              aria-label="清空搜索"
              @click="query = ''"
            >
              <AppIcon name="close" :size="12" />
            </button>
          </div>

          <button
            type="button"
            class="btn"
            :class="{ 'btn-selected': multiSelect }"
            :aria-pressed="multiSelect"
            data-testid="cross-multiselect-btn"
            @click="toggleMultiMode"
          >
            <AppIcon name="layers" :size="14" />
            <span>{{ multiSelect ? '退出多选' : '多选' }}</span>
          </button>

          <button
            v-if="multiSelect"
            type="button"
            class="btn"
            :disabled="filteredIcons.length === 0"
            @click="toggleSelectAllVisible"
          >
            {{ allVisibleSelected ? '取消全选' : '全选' }}
          </button>
        </div>

        <!-- Source Icons Grid -->
        <div class="cross-grid-scroll">
          <div v-if="sourceLoading || sourceIconsLoading" class="cross-empty" role="status">
            正在读取来源图标…
          </div>
          <div v-else-if="filteredIcons.length === 0" class="cross-empty">
            <span>
              {{
                query || groupFilter !== '__all__'
                  ? '没有匹配的来源图标'
                  : '该来源版本暂无可导入图标'
              }}
            </span>
            <button
              v-if="query || groupFilter !== '__all__'"
              type="button"
              class="btn btn-sm"
              @click="query = ''; groupFilter = '__all__'"
            >
              清除筛选
            </button>
          </div>
          <div v-else class="cross-grid">
            <button
              v-for="icon in filteredIcons"
              :key="icon.id"
              type="button"
              class="cross-tile"
              :class="{ picked: pickedIds.includes(icon.id) }"
              :aria-pressed="pickedIds.includes(icon.id)"
              :title="`${icon.displayName} · ${icon.slug}`"
              @click="handlePickIcon(icon.id)"
            >
              <span v-if="multiSelect" class="cross-check" aria-hidden="true">
                <AppIcon v-if="pickedIds.includes(icon.id)" name="check" :size="11" />
              </span>
              <SvgGlyph :svg="icon.svg" :size="28" />
              <span class="cross-name">{{ icon.displayName || icon.slug }}</span>
              <small class="mono cross-slug">{{ icon.slug }}</small>
            </button>
          </div>
        </div>
      </template>
    </div>

    <div v-if="newGroupError || copyError" class="form-error" role="alert">
      {{ newGroupError || copyError }}
    </div>

    <template #footer>
      <div class="cross-footer">
        <span class="cross-count">
          目标：<strong>{{ project.name }}</strong> · 已选
          <strong class="mono">{{ pickedIds.length }}</strong> 枚
        </span>

        <div class="cross-foot-btns">
          <RButton :disabled="busy" @click="emit('close')">取消</RButton>
          <RButton
            v-if="copyAnalysis && conflictRows.length > 0"
            variant="primary"
            :disabled="busy || project.status !== 'active'"
            data-testid="cross-commit-btn"
            @click="commitCopyNow"
          >
            {{ copyCommitting ? '写入中…' : '确认写入草稿' }}
          </RButton>
          <RButton
            v-else
            variant="primary"
            :disabled="
              busy ||
              sourceIconsLoading ||
              pickedIds.length === 0 ||
              project.status !== 'active'
            "
            data-testid="cross-commit-btn"
            @click="analyzeAndMaybeCommit"
          >
            {{
              copyAnalyzing
                ? '预检中…'
                : copyCommitting
                  ? '导入中…'
                  : pickedIds.length > 0
                    ? `确认导入 · ${pickedIds.length}`
                    : '确认导入'
            }}
          </RButton>
        </div>
      </div>
    </template>
  </RModal>
</template>

<style scoped>
.cross-shell {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cross-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  align-items: end;
}

.cross-inline-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.cross-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cross-group-filter {
  width: 148px;
  flex-shrink: 0;
}

.cross-search {
  flex: 1;
  min-width: 180px;
}

.btn-selected {
  background: var(--soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.cross-conflicts {
  border: 1px solid var(--warn);
  background: var(--amber-soft);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.conflict-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12.5px;
}

.conflict-list {
  max-height: 164px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.conflict-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 8px;
  background: var(--bg);
  border: 1px solid var(--line);
}

.conflict-slug {
  font-size: 12px;
}

.conflict-select {
  width: 118px;
  margin-left: auto;
}

.conflict-input {
  width: 156px;
}

.cross-grid-scroll {
  min-height: 260px;
  max-height: min(46dvh, 420px);
  overflow-y: auto;
  border: 1px solid var(--line);
  background: var(--bg);
  overscroll-behavior: contain;
}

.cross-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(108px, 1fr));
}

.cross-tile {
  position: relative;
  min-height: 96px;
  padding: 14px 8px 10px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  color: var(--ink);
  background: var(--bg);
}

.cross-tile:hover {
  background: var(--soft);
  color: var(--accent);
}

.cross-tile.picked {
  background: var(--soft);
  color: var(--accent);
  box-shadow: inset 0 0 0 2px var(--accent);
}

.cross-check {
  position: absolute;
  top: 6px;
  left: 6px;
  width: 18px;
  height: 18px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  display: grid;
  place-items: center;
}

.cross-tile.picked .cross-check {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--button);
}

.cross-name {
  font-size: 11.5px;
  max-width: 94%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cross-slug {
  font-size: 10.5px;
  color: var(--ink-3);
  max-width: 94%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cross-empty {
  min-height: 220px;
  padding: 32px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  color: var(--ink-2);
}

.cross-footer {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.cross-count {
  font-size: 12.5px;
  color: var(--ink-2);
}

.cross-foot-btns {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

@media (max-width: 760px) {
  .cross-fields {
    grid-template-columns: 1fr;
  }

  .cross-group-filter {
    width: 100%;
  }
}
</style>
