<script setup lang="ts">
import type { AiCommitInput, AiCommitResultItem, AiConversationIcon, IconItem, ProjectSummary } from '@rinova/shared';
import { computed, nextTick, onMounted, ref } from 'vue';
import { projectsApi } from '../../api/projects';
import { formatVersionLabel } from '../../utils/format';
import RButton from '../base/RButton.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RModal from '../base/RModal.vue';
import AiGlyph from './AiGlyph.vue';
import { variantLabel } from './ai-timeline';
import { ICON_DISPLAY_NAME_MAX_LENGTH, ICON_SLUG_MAX_LENGTH } from './icon-rename';
import { READONLY_TEXT, REUSE_TEXT, UNKNOWN_TEXT, useBatchCommit, type CommitRow } from './use-batch-commit';

// 写入草稿前唯一的确认。单个和多选共用，打开时才创建。
const props = defineProps<{
  project: ProjectSummary;
  selected: readonly AiConversationIcon[];
  icons: readonly AiConversationIcon[];
  existing: readonly IconItem[];
  locked: boolean;
  commit: (items: AiCommitInput['items']) => Promise<AiCommitResultItem[]>;
  reload: () => void;
}>();
const emit = defineEmits<{ close: []; written: [count: number]; review: [] }>();

const {
  rows, busy, tried, notice, done, failed, unknown, retrying, issues, open, rename, reslug, drop, submit,
} = useBatchCommit(props.selected, {
  icons: () => props.icons,
  taken: () => props.existing.map(icon => icon.slug),
  analyze: async items => props.locked ? [] : (await projectsApi.analyzeImportBatch(props.project.id, items)).items,
  commit: items => props.commit(items),
  reload: () => props.reload(),
});
const denied = computed(() => props.locked ? (props.project.status === 'archived' ? '项目已归档，' : '') + READONLY_TEXT : notice.value);
const title = computed(() => '加入草稿' + (rows.value.length > 1 ? `（${rows.value.length} 个）` : ''));
const release = computed(() => props.project.latestReleaseVersion);
const pending = computed(() => rows.value.filter(open).length);
const summary = computed(() => [
  done.value && `已加入 ${done.value} 个`, failed.value && `校验失败 ${failed.value} 个`, unknown.value && `结果未知 ${unknown.value} 个`,
].filter(Boolean).join('，'));

const list = ref<HTMLElement>();
function focus(row?: CommitRow) {
  void nextTick(() => {
    const target = row && list.value?.querySelector<HTMLElement>(`[data-commit-row="${CSS.escape(row.icon.id)}"]`);
    target?.scrollIntoView({ block: 'nearest' });
    (target ?? list.value)?.querySelector<HTMLElement>('[aria-invalid="true"], input:not(:disabled)')?.focus({ preventScroll: !!target });
  });
}
onMounted(() => focus(rows.value[0]));
async function confirm() {
  if (props.locked) return;
  const written = done.value;
  const next = await submit();
  if (done.value > written) emit('written', done.value - written);
  if (next) focus(next);
  else if (rows.value.length && done.value === rows.value.length) emit('close');
}
function enter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || event.repeat) return;
  event.preventDefault();
  void confirm();
}
</script>
<template>
  <RModal open :title="title" size="md" body-scroll="none" :closable="!busy" @close="emit('close')">
    <p class="lead">写入 <b>{{ project.name }}</b> 草稿，<template v-if="release">不影响线上版本 <code>{{ formatVersionLabel(release) }}</code>。</template><template v-else>不会自动发布。</template></p>
    <p v-if="denied" class="denied" role="alert">{{ denied }}</p>
    <p v-if="retrying" class="summary" role="status">{{ summary }}</p>
    <ul ref="list" class="rows" data-testid="ai-commit-rows">
      <li v-for="(row, at) in rows" :key="row.icon.id" :class="row.status" :data-commit-row="row.icon.id">
        <div class="box"><AiGlyph :svg="row.icon.svg" :size="32" /></div>
        <div class="fields">
          <div class="meta">
            <span><code>#{{ row.icon.code }}</code>{{ variantLabel(row.icon) }}</span>
            <b v-if="row.status === 'done'" class="state">已加入</b>
            <b v-else-if="row.status === 'unknown'" class="state">结果未知</b>
            <template v-else>
              <b v-if="row.status === 'failed'" class="state">校验失败</b>
              <button v-if="rows.length > 1" type="button" class="btn btn-xs" :disabled="busy" :aria-label="'移除 #' + row.icon.code" @click="drop(row)">移除</button>
            </template>
          </div>
          <div class="pair">
            <label>显示名称
              <input class="input" type="text" :value="row.name" :maxlength="ICON_DISPLAY_NAME_MAX_LENGTH" autocomplete="off"
                :disabled="busy || !open(row)" :aria-invalid="!!issues[at]?.name" :class="{ 'has-error': issues[at]?.name }"
                @input="rename(row, ($event.target as HTMLInputElement).value)" @keydown.enter="enter" />
            </label>
            <label>英文标识
              <input class="input mono" type="text" :value="row.slug" :maxlength="ICON_SLUG_MAX_LENGTH" autocomplete="off" :spellcheck="false"
                :disabled="busy || !open(row)" :aria-invalid="!!issues[at]?.slug" :class="{ 'has-error': issues[at]?.slug }"
                @input="reslug(row, ($event.target as HTMLInputElement).value)" @keydown.enter="enter" />
            </label>
          </div>
          <template v-if="open(row)">
            <p v-if="issues[at]?.name" class="error" role="alert">{{ issues[at]?.name }}</p>
            <p v-if="issues[at]?.slug" class="error" role="alert">{{ issues[at]?.slug }}</p>
            <p v-if="issues[at]?.duplicate" class="error" role="alert">{{ issues[at]?.duplicate }}</p>
            <p v-else-if="row.message && !row.history" class="error" role="alert">{{ row.message }}</p>
            <div v-if="row.history" class="reuse" :class="{ missing: tried && issues[at]?.reuse }">
              <RCheckbox v-model="row.reuse" :invalid="tried && issues[at]?.reuse" :disabled="busy">{{ REUSE_TEXT }}</RCheckbox>
            </div>
          </template>
          <p v-else-if="row.status === 'unknown'" class="unsure">{{ UNKNOWN_TEXT }}</p>
        </div>
      </li>
    </ul>
    <template #footer>
      <RButton v-if="unknown" :disabled="busy" @click="emit('review')">返回项目核对草稿</RButton>
      <RButton :disabled="busy" @click="emit('close')">{{ retrying ? '关闭' : '取消' }}</RButton>
      <RButton v-if="pending" variant="primary" :disabled="busy || locked" data-testid="ai-commit-confirm" @click="confirm">
        {{ busy ? '加入中…' : retrying ? `仅重试失败项 (${pending})` : rows.length > 1 ? `确认加入（${rows.length}）` : '确认加入' }}
      </RButton>
    </template>
  </RModal>
</template>
<style scoped>
p { margin: 0; }
.lead { font-size: 12.5px; line-height: 1.6; color: var(--ink-2); }
.lead b { color: var(--ink); font-weight: 600; overflow-wrap: anywhere; }
code { font: 11.5px var(--mono); font-variant-numeric: tabular-nums; }
.denied { padding: 7px 10px; border: 1px solid var(--danger); background: var(--danger-soft); color: var(--danger); font-size: 12.5px; }
.summary { font-size: 12.5px; font-weight: 600; }
.rows { flex: 0 1 auto; min-height: 0; max-height: 64vh; overflow-y: auto; overscroll-behavior: contain; display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: 52px minmax(0, 1fr); gap: 12px; padding: 10px 12px; border: 1px solid var(--line); background: var(--bg); }
li.done { border-color: color-mix(in srgb, var(--mint) 45%, var(--line)); background: color-mix(in srgb, var(--mint) 4%, var(--bg)); }
li.failed { border-color: color-mix(in srgb, var(--danger) 50%, var(--line)); }
li.unknown { border-color: color-mix(in srgb, var(--warn) 55%, var(--line)); }
.box { display: grid; place-items: center; width: 52px; height: 52px; border: 1px solid var(--line); background: var(--bg-subtle); }
.fields { min-width: 0; display: grid; gap: 6px; }
.meta { display: flex; align-items: center; gap: 8px; min-height: 26px; }
.meta > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; color: var(--ink-2); }
.meta code { margin-right: 8px; font-size: 12px; font-weight: 600; color: var(--accent); }
.state { flex: none; padding: 2px 7px; background: var(--mint); color: var(--button); font-size: 11px; font-weight: 600; }
.failed .state { background: var(--danger); }
.unknown .state { background: var(--warn); }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
label { min-width: 0; display: grid; gap: 3px; font-size: 11px; color: var(--ink-2); }
.input { height: 30px; min-height: 30px; padding: 0 8px; font-size: 12px; }
.error { font-size: 11.5px; line-height: 1.5; color: var(--danger); }
.reuse, .unsure { padding: 5px 8px; border: 1px solid var(--warn); background: var(--warn-soft); font-size: 11.5px; line-height: 1.5; color: var(--ink); }
.reuse :deep(.r-checkbox-wrap) { font-size: 11.5px; }
.reuse.missing { border-color: var(--danger); box-shadow: 0 0 0 1px var(--danger); }
@media (max-width: 560px) {
  .pair { grid-template-columns: minmax(0, 1fr); }
  .input { font-size: 16px; height: 34px; }
}
</style>
