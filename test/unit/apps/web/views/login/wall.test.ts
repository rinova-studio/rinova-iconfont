import { ref, shallowRef } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import { layout } from '@src/web/views/login/layout';
import { useWall } from '@src/web/views/login/wall';

const lifecycle = vi.hoisted(() => ({ dispose: () => {} }));
vi.mock('vue', async (original) => ({
  ...(await original<typeof import('vue')>()),
  onMounted: (fn: () => void) => fn(),
  onBeforeUnmount: (fn: () => void) => (lifecycle.dispose = fn),
}));

afterEach(() => {
  lifecycle.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function start(width = 1440, landingDelay = 0) {
  vi.useFakeTimers();
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', 900);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, setInterval }));
  vi.stubGlobal('document', { hidden: false });
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => media);
  const children = layout(width, 900).tiles.map(() => ({
    firstElementChild: {
      animate: (_: unknown, options: KeyframeAnimationOptions) => ({
        finished: new Promise<void>((resolve) => setTimeout(resolve, Number(options.duration))),
      }),
    },
    animate: (_: unknown, options: KeyframeAnimationOptions) => ({
      finished: new Promise<void>((resolve) => {
        setTimeout(resolve, Number(options.duration || 0) + (options.duration === 400 ? landingDelay : 0));
      }),
    }),
  }));
  const wall = shallowRef({ children, getAnimations: () => [] } as unknown as HTMLElement);
  const card = shallowRef({
    getAnimations: () => [],
    getBoundingClientRect: () => ({ left: width / 2 - 210, right: width / 2 + 210, top: 215, bottom: 685 }),
  } as unknown as HTMLElement);
  const busy = ref(false);
  const { faces, requestFlip } = useWall(wall, card, ref(null), busy);
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  return { faces, busy, random, requestFlip, media };
}

it.each([1440, 375])('%i 宽度每轮可选 1、2、3 张，翻回前没有新一轮', async (width) => {
  const { faces, random } = start(width);
  await vi.advanceTimersByTimeAsync(1499);
  for (const count of [1, 2, 3, 1]) {
    random.mockReturnValueOnce((count - 0.5) / 3);
    await vi.advanceTimersByTimeAsync(800);
    expect(faces.size).toBe(count);
    const draws = random.mock.calls.length;
    await vi.advanceTimersByTimeAsync(2100);
    expect(faces.size).toBe(count);
    await vi.advanceTimersByTimeAsync(1600);
    expect(faces.size).toBe(0);
    expect(random).toHaveBeenCalledTimes(draws);
  }
});

it('翻回动画延迟结束时不叠加，即便牌面已复原', async () => {
  const { random, faces } = start(1440, 2000);
  random.mockReturnValueOnce(0.99);
  await vi.advanceTimersByTimeAsync(2500);
  expect(faces.size).toBe(3);
  const draws = random.mock.calls.length;
  await vi.advanceTimersByTimeAsync(4000);
  expect(faces.size).toBe(0);
  expect(random).toHaveBeenCalledTimes(draws);
  await vi.advanceTimersByTimeAsync(1500);
  expect(faces.size).toBe(1);
});

it('提交中清空错峰队列，恢复后可重新翻牌', async () => {
  const { busy, faces, random } = start();
  random.mockReturnValueOnce(0.99);
  await vi.advanceTimersByTimeAsync(1730);
  expect(faces.size).toBe(1);
  busy.value = true;
  await vi.advanceTimersByTimeAsync(3000);
  expect(faces.size).toBe(0);
  busy.value = false;
  await vi.advanceTimersByTimeAsync(1600);
  expect(faces.size).toBe(1);
});

it('自动错峰期间已占满三张，点击按顺序在翻回后补位，重复点击只排一次', async () => {
  const { faces, requestFlip, random } = start();
  random.mockReturnValueOnce(0.99);
  await vi.advanceTimersByTimeAsync(1510);
  requestFlip(1);
  requestFlip(1);
  requestFlip(2);
  await vi.advanceTimersByTimeAsync(2000);
  expect(faces.size).toBe(3);
  expect(faces.has(1)).toBe(false);
  expect(faces.has(2)).toBe(false);
  // 第一张在 1501ms 起翻，翻回图标落定后还需 220ms 才切到点击的牌面。
  await vi.advanceTimersByTimeAsync(1670);
  expect(faces.size).toBe(0);
  await vi.advanceTimersByTimeAsync(1);
  expect([...faces.keys()]).toEqual([1]);
  await vi.advanceTimersByTimeAsync(240);
  expect([...faces.keys()]).toEqual([1, 2]);
});

it('单张自动翻牌时点击指定两张立即补满，提交会清除待翻队列', async () => {
  const { faces, requestFlip, busy } = start();
  await vi.advanceTimersByTimeAsync(1800);
  requestFlip(4);
  requestFlip(5);
  requestFlip(6);
  await vi.advanceTimersByTimeAsync(220);
  expect(faces.size).toBe(3);
  expect(faces.has(4) && faces.has(5)).toBe(true);
  expect(faces.has(6)).toBe(false);
  busy.value = true;
  requestFlip(7);
  await vi.advanceTimersByTimeAsync(4000);
  expect(faces.size).toBe(0);
  busy.value = false;
  await vi.advanceTimersByTimeAsync(2000);
  expect(faces.size).toBe(1);
  expect(faces.has(6)).toBe(false);
});

it('减少动态效果时点击直接换面且不自动翻牌', async () => {
  const { faces, requestFlip, media, random } = start(375);
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  requestFlip(7);
  expect([...faces.keys()]).toEqual([7]);
  await vi.advanceTimersByTimeAsync(3000);
  expect(faces.size).toBe(0);
  expect(random).not.toHaveBeenCalled();
});
