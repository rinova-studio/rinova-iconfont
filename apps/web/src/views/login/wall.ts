import { nextTick, onMounted, onBeforeUnmount, shallowRef, reactive, watch, type Ref } from 'vue';
import { layout } from './layout';
import { artwork } from './icons';

const limit = 3;

export function useWall(
  wall: Ref<HTMLElement | null>,
  card: Ref<HTMLElement | null>,
  button: Ref<HTMLButtonElement | null>,
  busy: Ref<boolean>,
) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const grid = shallowRef(layout(innerWidth, innerHeight));
  // -1 为白底线框，非负数为插图下标。
  const faces = reactive(new Map<number, number>());
  let color = Math.random() < 0.5,
    art = 0;
  let interval: number, resizeTimer: number;
  const timers = new Set<number>();
  const pulses = new Set<Animation>();
  // 从错峰排队到翻回落定都属于同一轮，包含中间静止的时间。
  const reserved = new Set<number>();
  const pending = new Set<number>();
  let generation = 0;
  function later(fn: () => void, ms: number) {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  }
  function reset() {
    generation++;
    timers.forEach(clearTimeout);
    timers.clear();
    pulses.forEach((a) => a.cancel());
    pulses.clear();
    reserved.clear();
    pending.clear();
    faces.clear();
    wall.value?.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  }
  function covered(i: number, b: DOMRect, margin = 0) {
    const { tiles, size } = grid.value;
    const { x, y } = tiles[i]!;
    const r = size / 2 + margin;
    return x + r > b.left && x - r < b.right && y + r > b.top && y - r < b.bottom;
  }
  function showFace(i: number) {
    faces.set(i, color ? art++ % artwork.length : -1);
    color = !color;
  }

  function release(i: number) {
    reserved.delete(i);
    if (document.hidden || busy.value) {
      pending.clear();
      return;
    }
    const next = pending.values().next();
    if (!next.done) {
      pending.delete(next.value);
      requestFlip(next.value);
    }
  }

  // 点击和自动翻牌共享名额。Set 保留点击顺序，同一张不重复排队。
  function requestFlip(i: number) {
    if (busy.value || document.hidden || reserved.has(i) || !wall.value?.children[i]) return;
    if (reserved.size >= limit) {
      pending.add(i);
      return;
    }
    reserved.add(i);
    if (!reduced.matches) {
      turn(i, true);
      return;
    }
    showFace(i);
    later(() => {
      faces.delete(i);
      release(i);
    }, 2100);
  }

  function turn(i: number, open: boolean) {
    const el = wall.value?.children[i];
    if (!el) {
      release(i);
      return;
    }
    const current = generation;
    el.animate(
      [
        { transform: 'none', filter: 'brightness(1)' },
        { transform: 'rotateX(90deg) scale(1.1)', filter: 'brightness(.55)' },
      ],
      { duration: 220, easing: 'cubic-bezier(.55,0,1,.6)' },
    );
    later(() => {
      if (open) showFace(i);
      else faces.delete(i);
      const icon = nextTick(() => {
        if (current !== generation) return;
        return el.firstElementChild?.animate([{ scale: '.55' }, { scale: '1' }], {
          duration: 520,
          easing: 'cubic-bezier(.2,1.9,.4,1)',
        }).finished;
      });
      const landing = el.animate(
        [
          { transform: 'rotateX(-90deg) scale(1.1)', filter: 'brightness(.55)' },
          { transform: 'rotateX(14deg) scale(1.02)', filter: 'brightness(1.08)', offset: 0.68 },
          { transform: 'rotateX(-4deg)', offset: 0.86 },
          { transform: 'none', filter: 'brightness(1)' },
        ],
        { duration: 400, easing: 'ease-out' },
      );
      // 后台节流时定时器与动画时间轴可能不同步。等实际动画结束再释放名额。
      if (!open) {
        void Promise.allSettled([landing.finished, icon]).then(() => {
          if (current === generation) release(i);
        });
        return;
      }
      void icon.catch(() => {}); // 重置时取消动画
      later(() => {
        const t = grid.value.tiles[i]!;
        grid.value.tiles.forEach(({ dx, dy }, j) => {
          if (Math.abs(dx - t.dx) + Math.abs(dy - t.dy) === 1)
            wall.value?.children[j]?.animate({ scale: ['1', '.93', '1'] }, 460);
        });
        later(() => turn(i, false), 2100);
      }, 400);
    }, 220);
  }
  function flip() {
    if (reserved.size || !card.value || busy.value || document.hidden || reduced.matches) return;
    const b = card.value.getBoundingClientRect();
    const { tiles } = grid.value;
    const count = 1 + Math.floor(Math.random() * limit);
    const available = tiles.map((_, i) => i).filter((i) => !covered(i, b));
    const chosen: number[] = [];
    while (available.length && chosen.length < count) {
      const i = available.splice(Math.floor(Math.random() * available.length), 1)[0]!;
      const t = tiles[i]!;
      if (chosen.some((j) => Math.hypot(tiles[j]!.dx - t.dx, tiles[j]!.dy - t.dy) <= 2.2)) continue;
      reserved.add(i);
      later(() => {
        if (document.hidden) release(i);
        else turn(i, true);
      }, chosen.length * 240);
      chosen.push(i);
    }
  }
  function pulse(failure = false) {
    if (!card.value || !button.value || reduced.matches) return;
    const b = card.value.getBoundingClientRect(),
      s = button.value.getBoundingClientRect();
    const { tiles, size } = grid.value;
    tiles.forEach(({ x, y, dx, dy }, i) => {
      const el = wall.value?.children[i];
      if (!el || covered(i, b)) return;
      const ring = covered(i, b, size);
      if (failure) {
        if (ring) el.animate({ filter: ['brightness(1)', 'brightness(.6)', 'brightness(1)'] }, 480);
        return;
      }
      const delay = Math.hypot(x - s.left - s.width / 2, y - s.top - s.height / 2) * 0.55;
      pulses.add(
        el.animate(
          { filter: ['brightness(1)', 'brightness(1.24)', 'brightness(1)'] },
          { duration: 420, delay },
        ),
      );
      if (ring)
        pulses.add(
          el.animate(
            [
              { filter: 'brightness(1)' },
              { filter: 'brightness(1.9)', offset: 0.18 },
              { filter: 'brightness(1)', offset: 0.5 },
              { filter: 'brightness(1)' },
            ],
            {
              duration: 1200,
              iterations: Infinity,
              delay: 420 + delay + (600 * Math.atan2(dy, dx)) / Math.PI,
            },
          ),
        );
    });
  }
  function resize() {
    if (grid.value.width === innerWidth && grid.value.height === innerHeight) {
      clearTimeout(resizeTimer);
      return;
    }
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      reset();
      grid.value = layout(innerWidth, innerHeight);
      if (busy.value) void nextTick(() => pulse());
    }, 150);
  }
  function motion() {
    reset();
    if (reduced.matches) card.value?.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  }
  watch(busy, (on) => {
    reset();
    if (on) pulse();
  });
  onMounted(() => {
    window.addEventListener('resize', resize);
    reduced.addEventListener('change', motion);
    interval = window.setInterval(flip, 1500);
    if (reduced.matches) return;
    const tiles = grid.value.tiles;
    tiles.forEach(({ dx, dy, distance }, i) => {
      const el = wall.value!.children[i]!;
      const delay = (tiles.at(-1)!.distance - distance) * 55;
      el.animate(
        [
          { transform: `translate(${dx * 42}px,${dy * 42}px) scale(.55)`, opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 520, delay, fill: 'backwards', easing: 'cubic-bezier(.2,1.2,.35,1)' },
      );
      el.firstElementChild?.animate(
        [
          { scale: '.3', opacity: 0 },
          { scale: '1', opacity: 1 },
        ],
        { duration: 460, delay: delay + 220, fill: 'backwards', easing: 'cubic-bezier(.2,1.7,.4,1)' },
      );
    });
  });
  onBeforeUnmount(() => {
    clearInterval(interval);
    clearTimeout(resizeTimer);
    reset();
    window.removeEventListener('resize', resize);
    reduced.removeEventListener('change', motion);
  });
  return { grid, faces, reduced, reset, pulse, requestFlip };
}
