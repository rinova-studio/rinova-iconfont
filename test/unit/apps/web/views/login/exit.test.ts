import { afterEach, expect, it, vi } from 'vitest';
import { layout } from '@src/web/views/login/layout';
import { exitLogin } from '@src/web/views/login/exit';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start(reduce = false) {
  vi.useFakeTimers();
  const viewport = new EventTarget();
  vi.stubGlobal('window', viewport);
  vi.stubGlobal('innerWidth', 375);
  vi.stubGlobal('innerHeight', 812);
  const layer = Object.assign(new EventTarget(), {
    style: {},
    setAttribute: vi.fn(),
    append: vi.fn(),
    prepend: vi.fn(),
    remove: vi.fn(),
    animate: vi.fn(),
  });
  vi.stubGlobal('document', { createElement: () => layer, body: layer, querySelector: () => null });
  const element = {
    parentElement: { cloneNode: () => layer },
    cloneNode: () => layer,
    isConnected: true,
    animate: vi.fn(),
    getBoundingClientRect: () => ({ top: 100, bottom: 600, left: 1, width: 373 }),
  } as unknown as HTMLElement;
  const media = Object.assign(new EventTarget(), { matches: reduce }) as MediaQueryList;
  const navigate = vi.fn(async () => undefined);
  const done = exitLogin(element, element, element, layout(375, 812), media, navigate);
  return { viewport, navigate, done, layer };
}

it('漫色期间忽略相同尺寸，真实变化立即结束且只导航一次', async () => {
  const { viewport, navigate, done, layer } = start();
  await vi.advanceTimersByTimeAsync(400);
  expect(layer.animate).toHaveBeenCalledOnce();
  viewport.dispatchEvent(new Event('resize'));
  await vi.advanceTimersByTimeAsync(1);
  expect(navigate).not.toHaveBeenCalled();
  vi.stubGlobal('innerWidth', 390);
  viewport.dispatchEvent(new Event('resize'));
  await done;
  expect(navigate).toHaveBeenCalledOnce();
  expect(layer.remove).toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
it('减少动态效果直接导航', async () => {
  const { navigate, done, layer } = start(true);
  await done;
  expect(navigate).toHaveBeenCalledOnce();
  expect(layer.animate).not.toHaveBeenCalled();
});
it('非首页目标不等待缩略图', async () => {
  const { navigate, done } = start();
  await vi.advanceTimersByTimeAsync(700);
  await done;
  expect(navigate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
