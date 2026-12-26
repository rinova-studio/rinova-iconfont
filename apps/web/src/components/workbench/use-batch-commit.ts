import type {
  AiCommitInput, AiCommitResultItem, AiConversationIcon, ImportAnalyzeInput, ImportBatchAnalysisItem, SlugHistoryInfo,
} from '@rinova/shared';
import { computed, onScopeDispose, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { formatErrorMessage } from '../../utils/error-messages';
import { availableSlug } from './ai-selection';
import { ICON_DISPLAY_NAME_MAX_LENGTH, normalizeIconSlug, validateIconSlugEdit } from './icon-rename';

export interface CommitRow {
  icon: AiConversationIcon;
  name: string;
  slug: string;
  // 项目里曾经用过这个标识，用户确认后才能再用。
  history: SlugHistoryInfo | null;
  reuse: boolean;
  // 草稿或本次其他图标里已有相同图形。
  duplicate: string;
  // unknown 表示没有收到明确结果，不会再随重试提交。
  status: 'ready' | 'done' | 'failed' | 'unknown';
  message: string;
}
interface CommitOptions {
  icons: () => readonly AiConversationIcon[];
  // 草稿里已有的英文标识。
  taken: () => readonly string[];
  analyze: (items: ImportAnalyzeInput[]) => Promise<ImportBatchAnalysisItem[]>;
  commit: (items: AiCommitInput['items']) => Promise<AiCommitResultItem[]>;
  // 结果不明时重新读取对话，已经写入的会标上草稿图标。
  reload: () => void;
}

const CHECK_DELAY = 350;
export const READONLY_TEXT = '你当前仅有只读权限，无法写入该项目草稿。';
export const REUSE_TEXT = '该标识曾被历史图标使用，勾选确认复用';
export const UNKNOWN_TEXT = '网络超时，无法确认服务端是否已写入，请先返回项目核对草稿';

// 服务端明确拒绝时整批都没有写入。超时、断网和网关错误都无法确认。
export function isSettled(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408;
}

export function useBatchCommit(selected: readonly AiConversationIcon[], options: CommitOptions) {
  const names = new Set(options.taken());
  const rows = ref<CommitRow[]>(selected.filter(icon => !icon.committedIconId).map(icon => ({
    icon, name: icon.name.slice(0, ICON_DISPLAY_NAME_MAX_LENGTH), slug: availableSlug(icon.slug, names),
    history: null, reuse: false, duplicate: '', status: 'ready', message: '',
  })));
  const busy = ref(false);
  const tried = ref(false);
  const notice = ref('');

  const open = (row: CommitRow) => row.status === 'ready' || row.status === 'failed';
  const count = (status: CommitRow['status']) => rows.value.filter(row => row.status === status).length;
  const done = computed(() => count('done'));
  const failed = computed(() => count('failed'));
  const unknown = computed(() => count('unknown'));
  const retrying = computed(() => done.value + failed.value + unknown.value > 0);

  // 已写入和结果未知的项不再检查，也不能修改。
  function issue(row: CommitRow): { name?: string; slug?: string; reuse?: boolean; duplicate?: string } {
    if (!open(row)) return {};
    const own = normalizeIconSlug(row.slug);
    const checked = validateIconSlugEdit(row.slug, { existingSlugs: options.taken() });
    const repeated = rows.value.some(other => other !== row && other.status !== 'done' && normalizeIconSlug(other.slug) === own);
    return {
      ...(row.name.trim() ? {} : { name: '请填写显示名称' }),
      ...(!checked.ok ? { slug: checked.error } : repeated ? { slug: '与本次其他图标的标识重复，请更换' } : {}),
      ...(row.history && !row.reuse ? { reuse: true } : {}),
      ...(row.duplicate ? { duplicate: row.duplicate } : {}),
    };
  }
  const issues = computed(() => rows.value.map(issue));

  // 提前核对历史标识和重复图形。核对失败不影响提交，写入时服务端还会再查一次。
  let token = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function check() {
    const current = ++token;
    const batch = rows.value.filter(row => open(row) && validateIconSlugEdit(row.slug, { existingSlugs: [] }).ok);
    if (!batch.length) return;
    try {
      const items = await options.analyze(batch.map(row => ({ svg: row.icon.svg, slug: normalizeIconSlug(row.slug) })));
      if (current !== token) return;
      for (const { index, analysis } of items) {
        const row = batch[index];
        if (!row || !analysis) continue;
        row.history = analysis.historyReuse;
        const same = analysis.duplicateGraphic;
        const existing = same?.existingIcons[0];
        const twin = same && batch[same.batchIndices[0] ?? -1];
        row.duplicate = existing ? `草稿中已有相同图形「${existing.displayName || existing.slug}」，请移除这一项`
          : twin ? `和本次的 #${twin.icon.code} 图形相同，请移除其中一个` : '';
      }
    } catch {
      // 保留现有状态。
    }
  }
  function schedule() {
    token++;
    clearTimeout(timer);
    timer = setTimeout(() => void check(), CHECK_DELAY);
  }
  function rename(row: CommitRow, name: string) {
    row.name = name;
    row.message = '';
  }
  // 换了标识，之前的确认随之作废。
  function reslug(row: CommitRow, slug: string) {
    Object.assign(row, { slug, history: null, reuse: false, message: '' });
    schedule();
  }
  function drop(row: CommitRow) {
    rows.value = rows.value.filter(item => item !== row);
    schedule();
  }

  function apply(results: readonly AiCommitResultItem[], batch: readonly CommitRow[]) {
    for (const row of batch) {
      const result = results.find(item => item.iconId === row.icon.id);
      if (!result) Object.assign(row, { status: 'unknown', message: '' });
      else if (result.status !== 'failed') Object.assign(row, { status: 'done', message: '' });
      else Object.assign(row, {
        status: 'failed', message: result.message ?? '没有加入，请检查后重试', history: result.history ?? row.history,
        reuse: result.reason === 'HISTORY_REUSE_UNCONFIRMED' ? false : row.reuse,
      });
    }
  }
  // 返回需要先处理的那一项。已写入和结果未知的项不会再次提交。
  async function submit(): Promise<CommitRow | undefined> {
    const batch = rows.value.filter(open);
    if (busy.value || !batch.length) return;
    tried.value = true;
    notice.value = '';
    const invalid = batch.find(row => Object.keys(issue(row)).length);
    if (invalid) return invalid;
    clearTimeout(timer);
    token++;
    busy.value = true;
    try {
      apply(await options.commit(batch.map(row => ({
        iconId: row.icon.id, displayName: row.name.trim(), slug: normalizeIconSlug(row.slug),
        ...(row.reuse ? { confirmHistoryReuse: true } : {}),
      }))), batch);
      return batch.find(row => row.status === 'failed');
    } catch (error) {
      if (isSettled(error)) {
        notice.value = error instanceof ApiError && error.code === 'FORBIDDEN' ? READONLY_TEXT : formatErrorMessage(error, '没有写入草稿，请稍后重试');
        return;
      }
      for (const row of batch) Object.assign(row, { status: 'unknown', message: '' });
      options.reload();
    } finally {
      busy.value = false;
    }
  }
  watch(options.icons, icons => {
    for (const row of rows.value) {
      if (row.status === 'unknown' && icons.find(icon => icon.id === row.icon.id)?.committedIconId) row.status = 'done';
    }
  });

  void check();
  onScopeDispose(() => {
    token++;
    clearTimeout(timer);
  });
  return { rows, busy, tried, notice, done, failed, unknown, retrying, issues, open, rename, reslug, drop, submit };
}
