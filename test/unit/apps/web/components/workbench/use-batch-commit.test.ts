import type { AiConversationIcon, ImportAnalysis, ImportAnalyzeInput, ImportBatchAnalysisItem, SlugHistoryInfo } from '@rinova/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { ApiError } from '@src/web/api/client';
import { READONLY_TEXT, isSettled, useBatchCommit } from '@src/web/components/workbench/use-batch-commit';

const icon = (id: string, extra: Partial<AiConversationIcon> = {}): AiConversationIcon => ({
  id, messageId: 'a1', code: id.toUpperCase(), kind: 'original', parentId: null, name: '图标' + id, slug: 'icon-' + id, note: '', topic: '',
  svg: '<svg data-id="' + id + '"/>', tune: null, locked: false, turn: 1, committedIconId: null, createdAt: 1, ...extra,
});
const past: SlugHistoryInfo = {
  slug: 'icon-a', lastUnicode: 59001, lastMode: 'font', lastSvg: '<svg/>', fate: 'deleted', renamedToSlug: null, recordedByName: 'Rina', recordedAt: 1,
};
const analysis = (index: number, extra: Partial<ImportAnalysis>): ImportBatchAnalysisItem => ({
  index, fileName: null, ok: true, analysis: { historyReuse: null, duplicateGraphic: null, ...extra } as ImportAnalysis,
});

let scope: ReturnType<typeof effectScope>;
beforeEach(() => {
  vi.useFakeTimers();
  scope = effectScope();
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
});

function setup(selected: AiConversationIcon[], taken: string[] = []) {
  const icons = ref(selected);
  const draft = ref(taken);
  const analyze = vi.fn(async (_items: ImportAnalyzeInput[]): Promise<ImportBatchAnalysisItem[]> => []);
  const commit = vi.fn();
  const reload = vi.fn();
  const open = () => scope.run(() => useBatchCommit(selected, { icons: () => icons.value, taken: () => draft.value, analyze, commit, reload }))!;
  return { icons, draft, analyze, commit, reload, open };
}
const settle = () => vi.advanceTimersByTimeAsync(400);
const created = (...ids: string[]) => ids.map(iconId => ({ iconId, status: 'created' as const }));

it('自动避开草稿和同批的标识，已入稿的不再列出', () => {
  const { open } = setup([icon('a', { slug: 'sun' }), icon('b', { slug: 'sun' }), icon('c', { slug: 'moon' }), icon('d', { committedIconId: 'x' })], ['sun']);
  expect(open().rows.value.map(row => row.slug)).toEqual(['sun-v2', 'sun-v3', 'moon']);
});

it('提交前拦下空名称、不合规与重复的标识，指出第一处并不发送请求', async () => {
  const { open, commit, draft } = setup([icon('a'), icon('b')], ['used']);
  const batch = open();
  batch.rename(batch.rows.value[0]!, '  ');
  batch.reslug(batch.rows.value[1]!, 'icon-a');
  expect(batch.issues.value).toMatchObject([{ name: '请填写显示名称', slug: expect.stringContaining('重复') }, { slug: expect.stringContaining('重复') }]);
  expect(await batch.submit()).toBe(batch.rows.value[0]);
  batch.rename(batch.rows.value[0]!, '太阳');
  for (const slug of ['Bad Slug', 'used']) {
    batch.reslug(batch.rows.value[1]!, slug);
    expect(await batch.submit()).toBe(batch.rows.value[1]);
  }
  expect(commit).not.toHaveBeenCalled();
  expect(batch.tried.value).toBe(true);
  // 草稿里的标识被释放后不再报错。
  draft.value = [];
  expect(batch.issues.value[1]).toEqual({});
});

it('历史标识要确认后才能沿用，换了标识后确认作废', async () => {
  const { open, analyze, commit } = setup([icon('a')]);
  analyze.mockImplementation(async items => items.map((item, i) => analysis(i, { historyReuse: item.slug === 'icon-a' ? past : null })));
  commit.mockResolvedValue(created('a'));
  const batch = open();
  await settle();
  const row = batch.rows.value[0]!;
  expect(row.history).toEqual(past);
  expect(await batch.submit()).toBe(row);
  row.reuse = true;
  batch.reslug(row, 'icon-new');
  expect([row.reuse, row.history]).toEqual([false, null]);
  batch.reslug(row, 'icon-a');
  await settle();
  expect(await batch.submit()).toBe(row);
  row.reuse = true;
  expect(await batch.submit()).toBeUndefined();
  expect(commit).toHaveBeenCalledExactlyOnceWith([{ iconId: 'a', displayName: '图标a', slug: 'icon-a', confirmHistoryReuse: true }]);
});

it('草稿已有或同批相同的图形逐项指出，移除其中一个后另一个可以提交', async () => {
  const { open, analyze, commit } = setup([icon('a'), icon('b'), icon('c')]);
  analyze.mockImplementation(async items => items.map((item, i) => {
    const twins = items.flatMap((other, at) => (at !== i && ['icon-a', 'icon-b'].includes(other.slug!) && ['icon-a', 'icon-b'].includes(item.slug!) ? [at] : []));
    if (item.slug === 'icon-c') return analysis(i, { duplicateGraphic: { existingIcons: [{ displayName: '月亮', slug: 'moon' }], batchIndices: [], count: 1 } as unknown as ImportAnalysis['duplicateGraphic'] });
    return analysis(i, twins.length ? { duplicateGraphic: { existingIcons: [], batchIndices: twins, count: 1 } as unknown as ImportAnalysis['duplicateGraphic'] } : {});
  }));
  commit.mockResolvedValue(created('b'));
  const batch = open();
  await settle();
  expect(batch.issues.value.map(issue => issue.duplicate)).toEqual([
    '和本次的 #B 图形相同，请移除其中一个', '和本次的 #A 图形相同，请移除其中一个', '草稿中已有相同图形「月亮」，请移除这一项']);
  batch.drop(batch.rows.value[2]!);
  batch.drop(batch.rows.value[0]!);
  await settle();
  expect(await batch.submit()).toBeUndefined();
  expect(commit).toHaveBeenCalledExactlyOnceWith([{ iconId: 'b', displayName: '图标b', slug: 'icon-b' }]);
});

it('核对失败不影响提交，较早的核对结果不会盖掉新标识的状态', async () => {
  const { open, analyze, commit } = setup([icon('a')]);
  let late!: (items: ImportBatchAnalysisItem[]) => void;
  analyze.mockImplementationOnce(() => new Promise(resolve => { late = resolve; })).mockRejectedValueOnce(new Error('offline'));
  commit.mockResolvedValue(created('a'));
  const batch = open();
  batch.reslug(batch.rows.value[0]!, 'fresh');
  await settle();
  late([analysis(0, { historyReuse: past })]);
  await settle();
  expect(batch.rows.value[0]!.history).toBeNull();
  expect(await batch.submit()).toBeUndefined();
  expect(batch.done.value).toBe(1);
});

it('部分成功后只重试失败项，成功项不再修改或重复写入', async () => {
  const { open, commit } = setup([icon('a'), icon('b'), icon('c')]);
  commit.mockResolvedValueOnce([
    { iconId: 'a', status: 'created' }, { iconId: 'b', status: 'failed', reason: 'SLUG_CONFLICT', message: '该英文标识已被使用' }, { iconId: 'c', status: 'existing' },
  ]).mockResolvedValueOnce(created('b'));
  const batch = open();
  expect(batch.retrying.value).toBe(false);
  expect(await batch.submit()).toBe(batch.rows.value[1]);
  expect([batch.done.value, batch.failed.value, batch.retrying.value]).toEqual([2, 1, true]);
  expect(batch.rows.value[1]!.message).toBe('该英文标识已被使用');
  expect(batch.rows.value.map(batch.open)).toEqual([false, true, false]);
  batch.reslug(batch.rows.value[1]!, 'icon-b2');
  expect(batch.rows.value[1]!.message).toBe('');
  await batch.submit();
  expect(commit.mock.calls[1]![0]).toEqual([{ iconId: 'b', displayName: '图标b', slug: 'icon-b2' }]);
  expect(batch.done.value).toBe(3);
  await batch.submit();
  expect(commit).toHaveBeenCalledTimes(2);
});

it('写入时才发现要确认历史标识，显示来源并要求重新勾选', async () => {
  const { open, commit } = setup([icon('a')]);
  commit.mockResolvedValueOnce([{ iconId: 'a', status: 'failed', reason: 'HISTORY_REUSE_UNCONFIRMED', message: '需要确认', history: past }]);
  const batch = open();
  await batch.submit();
  expect(batch.rows.value[0]).toMatchObject({ status: 'failed', history: past, reuse: false });
  expect(batch.issues.value[0]).toEqual({ reuse: true });
});

it.each([
  ['超时', new ApiError(408, 'REQUEST_TIMEOUT', '超时')], ['网关错误', new ApiError(502, 'BAD_GATEWAY', '网关错误')], ['断网', new TypeError('Failed to fetch')],
])('%s后不确定是否写入，不自动重发，重新读取对话确认', async (_name, error) => {
  const { open, commit, reload, icons } = setup([icon('a'), icon('b')]);
  commit.mockRejectedValueOnce(error);
  const batch = open();
  expect(await batch.submit()).toBeUndefined();
  expect(batch.unknown.value).toBe(2);
  expect(reload).toHaveBeenCalledOnce();
  await batch.submit();
  expect(commit).toHaveBeenCalledOnce();
  icons.value = icons.value.map(item => item.id === 'a' ? { ...item, committedIconId: 'draft-1' } : item);
  await vi.advanceTimersByTimeAsync(0);
  expect(batch.rows.value.map(row => row.status)).toEqual(['done', 'unknown']);
});

it('服务端明确拒绝时整批未写入，可以改好后重试，权限不足单独说明', async () => {
  const { open, commit, reload } = setup([icon('a')]);
  commit.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'FORBIDDEN')).mockRejectedValueOnce(new ApiError(409, 'AI_CONVERSATION_ARCHIVED', '这段对话已归档，恢复后才能继续'))
    .mockResolvedValueOnce(created('a'));
  const batch = open();
  await batch.submit();
  expect(batch.notice.value).toBe(READONLY_TEXT);
  await batch.submit();
  expect(batch.notice.value).toContain('已归档');
  expect([batch.unknown.value, reload.mock.calls.length]).toEqual([0, 0]);
  await batch.submit();
  expect([batch.notice.value, batch.done.value]).toEqual(['', 1]);
});

it('只有 4xx 且不是超时才算明确没有写入', () => {
  expect([400, 403, 409, 422].every(status => isSettled(new ApiError(status, 'X', 'x')))).toBe(true);
  expect([0, 408, 500, 502, 504].some(status => isSettled(new ApiError(status, 'X', 'x')))).toBe(false);
  expect(isSettled(new Error('x'))).toBe(false);
});

it('提交过程中重复点击不会再次发送', async () => {
  const { open, commit } = setup([icon('a')]);
  let finish!: (value: unknown) => void;
  commit.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const batch = open();
  const first = batch.submit();
  await batch.submit();
  expect(commit).toHaveBeenCalledOnce();
  finish(created('a'));
  await first;
  expect(batch.busy.value).toBe(false);
});
