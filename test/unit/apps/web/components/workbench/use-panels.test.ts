import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { usePanels } from '@src/web/components/workbench/use-panels';

// Node 环境没有布局和焦点，用最小替身核对开合规则与焦点归还。
class Target {
  isConnected = true;
  focus = vi.fn();
}
let width = 1440;
let listeners: Map<string, () => void>;
let scope: ReturnType<typeof effectScope>;
vi.mock('vue', async load => ({ ...await load<typeof import('vue')>(), onMounted: (run: () => void) => run() }));

beforeEach(() => {
  listeners = new Map();
  scope = effectScope();
  vi.stubGlobal('HTMLElement', Target);
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('window', { matchMedia: (query: string) => ({
    get matches() {
      const [, side, value] = /(min|max)-width: (\d+)px/.exec(query)!;
      return side === 'min' ? width >= Number(value) : width <= Number(value);
    },
    addEventListener: (_: string, run: () => void) => listeners.set(query, run),
    removeEventListener: (_: string, run: () => void) => { if (listeners.get(query) === run) listeners.delete(query); },
  }) });
});
afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});
const open = (size: number) => {
  width = size;
  return scope.run(() => usePanels())!;
};
const shown = (panels: ReturnType<typeof usePanels>) => [panels.left.value, panels.right.value, panels.drawer.value];

it.each([
  [1440, [true, true, false]], [1121, [true, true, false]], [1120, [false, true, false]], [821, [false, true, false]],
  [820, [false, false, false]], [390, [false, false, false]],
])('宽度 %i 的默认开合', (size, expected) => {
  expect(shown(open(size as number))).toEqual(expected);
});

it('宽屏左右各自开合，互不影响，也不算抽屉', () => {
  const panels = open(1440);
  panels.toggle('left');
  expect(shown(panels)).toEqual([false, true, false]);
  panels.toggle('right');
  expect(shown(panels)).toEqual([false, false, false]);
  panels.show('left');
  panels.show('right');
  expect(shown(panels)).toEqual([true, true, false]);
  panels.closeDrawer();
  expect(shown(panels)).toEqual([true, true, false]);
});

it('窄屏同时只开一个抽屉，关闭后焦点回到打开它的按钮', async () => {
  const panels = open(390);
  const button = new Target();
  vi.stubGlobal('document', { activeElement: button });
  panels.toggle('left');
  expect(shown(panels)).toEqual([true, false, true]);
  // 直接换到另一侧时，仍记着最初的按钮。
  vi.stubGlobal('document', { activeElement: new Target() });
  panels.show('right');
  expect(shown(panels)).toEqual([false, true, true]);
  panels.closeDrawer();
  expect(shown(panels)).toEqual([false, false, false]);
  await nextTick();
  expect(button.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
});

it('打开它的元素已经不在页面上时不强行聚焦', async () => {
  const panels = open(390);
  const gone = new Target();
  vi.stubGlobal('document', { activeElement: gone });
  panels.show('right');
  gone.isConnected = false;
  panels.close('right');
  await nextTick();
  expect(gone.focus).not.toHaveBeenCalled();
});

it('跨过断点回到该宽度的默认状态，离开页面后不再响应', () => {
  const panels = open(1440);
  width = 700;
  for (const run of listeners.values()) run();
  expect([...shown(panels), panels.narrow.value]).toEqual([false, false, false, true]);
  width = 1300;
  for (const run of listeners.values()) run();
  expect([...shown(panels), panels.narrow.value]).toEqual([true, true, false, false]);
  scope.stop();
  expect(listeners.size).toBe(0);
});
