import { baseTune, tuneSvg, type AiConversationIcon, type IconTune } from '@rinova/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { useIconTune } from '@src/web/components/workbench/use-icon-tune';

const stroke = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M4 4L20 4"/></svg>';
const solid = '<svg viewBox="0 0 24 24"><path d="M4 4L20 4L20 20Z" fill="currentColor"/></svg>';
const icon = (id: string, extra: Partial<AiConversationIcon> = {}): AiConversationIcon => ({
  id, messageId: 'a1', code: id.toUpperCase(), kind: 'original', parentId: null, name: id, slug: id, note: '', topic: '',
  svg: stroke, tune: null, locked: false, turn: 1, committedIconId: null, createdAt: 1, ...extra,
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

// 与服务端同样的规则：原图或已被使用的副本另存一份，未使用的副本直接更新。
function setup(initial: AiConversationIcon[], focus: string) {
  const icons = ref(initial);
  const focusId = ref(focus);
  let copies = 0;
  const save = vi.fn(async (id: string, tune: IconTune) => {
    const from = icons.value.find(item => item.id === id)!;
    let base = from;
    while (base.kind === 'tuned') base = icons.value.find(item => item.id === base.parentId)!;
    if (from.kind === 'tuned' && !from.locked) {
      icons.value = icons.value.map(item => item.id === id ? { ...item, tune, svg: tuneSvg(base.svg, tune) } : item);
      return id;
    }
    const target = 't' + ++copies;
    icons.value = [...icons.value, icon(target, { kind: 'tuned', parentId: id, tune, svg: tuneSvg(base.svg, tune) })];
    return target;
  });
  const moved = vi.fn((from: string, to: string) => { if (focusId.value === from) focusId.value = to; });
  const tuning = scope.run(() => useIconTune({
    icon: () => icons.value.find(item => item.id === focusId.value), icons: () => icons.value, save, moved,
  }))!;
  return { icons, focusId, save, moved, tuning };
}
const settle = () => vi.advanceTimersByTimeAsync(500);

it('拖动时先本地预览，停下后只保存一次，原图不变并把焦点带到新副本', async () => {
  const { icons, focusId, save, moved, tuning } = setup([icon('a')], 'a');
  for (const value of [1.8, 1.9, 2]) tuning.adjust({ stroke: value });
  expect(tuning.tune.value?.stroke).toBe(2);
  expect(tuning.svg.value).toContain('stroke-width="2"');
  expect(save).not.toHaveBeenCalled();
  await settle();
  expect(save).toHaveBeenCalledExactlyOnceWith('a', { ...baseTune(stroke), stroke: 2 });
  expect(moved).toHaveBeenCalledExactlyOnceWith('a', 't1');
  expect(focusId.value).toBe('t1');
  expect(icons.value[0]!.svg).toBe(stroke);
  expect(tuning.svg.value).toBe(icons.value[1]!.svg);
  expect([tuning.undoCount.value, tuning.redoCount.value]).toEqual([1, 0]);
});

it('继续调整更新同一份副本，撤销和重做逐步进行，新的调整清空重做', async () => {
  const { icons, save, tuning } = setup([icon('a')], 'a');
  tuning.adjust({ stroke: 2 });
  await settle();
  tuning.adjust({ scale: 110 });
  await settle();
  expect(icons.value).toHaveLength(2);
  expect([tuning.undoCount.value, tuning.redoCount.value]).toEqual([2, 0]);
  await tuning.undo();
  expect(tuning.tune.value).toMatchObject({ stroke: 2, scale: 100 });
  await tuning.undo();
  expect(tuning.tune.value).toEqual(baseTune(stroke));
  expect(icons.value).toHaveLength(2);
  expect([tuning.undoCount.value, tuning.redoCount.value]).toEqual([0, 2]);
  await tuning.redo();
  expect(tuning.tune.value).toMatchObject({ stroke: 2, scale: 100 });
  tuning.adjust({ radius: 1 });
  await settle();
  expect([tuning.undoCount.value, tuning.redoCount.value]).toEqual([2, 0]);
  const calls = save.mock.calls.length;
  await tuning.redo();
  expect(save).toHaveBeenCalledTimes(calls);
});

it('拖动后马上撤销，先保存这次调整再退回，不丢步骤', async () => {
  const { tuning } = setup([icon('a')], 'a');
  tuning.adjust({ stroke: 2.4 });
  await tuning.undo();
  expect(tuning.tune.value).toEqual(baseTune(stroke));
  expect([tuning.undoCount.value, tuning.redoCount.value]).toEqual([0, 1]);
});

it('调回原样不产生空副本', async () => {
  const { save, tuning } = setup([icon('a')], 'a');
  tuning.adjust({ stroke: 2 });
  tuning.adjust({ stroke: 1.75 });
  await settle();
  expect(save).not.toHaveBeenCalled();
  expect(tuning.undoCount.value).toBe(0);
});

it('保存期间又有调整，接着存到同一份副本，不会另起一份', async () => {
  const { icons, save, tuning } = setup([icon('a')], 'a');
  const original = save.getMockImplementation()!;
  let release!: () => void;
  save.mockImplementationOnce(async (id, tune) => {
    await new Promise<void>(resolve => { release = resolve; });
    return original(id, tune);
  });
  tuning.adjust({ stroke: 2 });
  await settle();
  tuning.adjust({ scale: 105 });
  expect(tuning.saving.value).toBe(true);
  release();
  await settle();
  await settle();
  expect(save.mock.calls.map(([id]) => id)).toEqual(['a', 't1']);
  expect(icons.value).toHaveLength(2);
  expect(tuning.tune.value).toMatchObject({ stroke: 2, scale: 105 });
  expect(tuning.undoCount.value).toBe(2);
});

it('切换图标时先存好上一张的调整，两份副本的撤销互不影响', async () => {
  const { icons, focusId, save, moved, tuning } = setup([icon('a'), icon('b')], 'a');
  tuning.adjust({ stroke: 2 });
  focusId.value = 'b';
  await nextTick();
  await settle();
  expect(save).toHaveBeenCalledOnce();
  expect(moved).toHaveBeenCalledWith('a', 't1');
  expect(focusId.value).toBe('b');
  expect(tuning.tune.value).toEqual(baseTune(stroke));
  expect(tuning.undoCount.value).toBe(0);
  focusId.value = 't1';
  expect(tuning.undoCount.value).toBe(1);
  expect(icons.value.map(item => item.id)).toEqual(['a', 'b', 't1']);
});

it('已被引用或入稿的副本不再改动，也没有可撤销的步骤，再调整会另存一份', async () => {
  const { icons, focusId, tuning } = setup([icon('a')], 'a');
  tuning.adjust({ stroke: 2 });
  await settle();
  icons.value = icons.value.map(item => item.id === 't1' ? { ...item, locked: true } : item);
  expect(tuning.undoCount.value).toBe(0);
  tuning.adjust({ stroke: 2.2 });
  await settle();
  expect(focusId.value).toBe('t2');
  expect(icons.value.find(item => item.id === 't1')!.tune?.stroke).toBe(2);
  // 参数始终相对最早的图，多次调整不会叠加失真。
  expect(tuning.svg.value).toBe(tuneSvg(stroke, { ...baseTune(stroke), stroke: 2.2 }));
  expect(tuning.undoCount.value).toBe(1);
});

it('保存失败回到上一步并说明原因，切换对话后清空记录', async () => {
  const { save, tuning } = setup([icon('a')], 'a');
  save.mockRejectedValueOnce(new Error('network'));
  tuning.adjust({ stroke: 2 });
  await settle();
  expect(tuning.error.value).toBeTruthy();
  expect(tuning.svg.value).toBe(stroke);
  expect(tuning.undoCount.value).toBe(0);
  tuning.adjust({ stroke: 2 });
  expect(tuning.error.value).toBe('');
  await settle();
  expect(tuning.undoCount.value).toBe(1);
  tuning.reset();
  expect(tuning.undoCount.value).toBe(0);
});

it('填充图形从推荐粗细起步，只能加粗', () => {
  expect(setup([icon('a')], 'a').tuning.minStroke.value).toBe(1.1);
  const filled = setup([icon('b', { svg: solid })], 'b').tuning;
  expect(filled.minStroke.value).toBe(1.75);
  expect(filled.tune.value?.stroke).toBe(1.75);
});

it('离开页面时把还没存的调整存完', async () => {
  const { save, tuning } = setup([icon('a')], 'a');
  tuning.adjust({ scale: 95 });
  scope.stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(save).toHaveBeenCalledExactlyOnceWith('a', { ...baseTune(stroke), scale: 95 });
});
