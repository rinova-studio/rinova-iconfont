import { nextTick } from 'vue';
import type { layout } from './layout';

type Grid = ReturnType<typeof layout>;

// 过渡层仅复制装饰砖，登录表单和凭据随路由卸载。
function land(wall: HTMLElement, grid: Grid, animations: Animation[]) {
  const slots: HTMLElement[] = [];
  const delays: number[] = [];
  let row = 0;
  for (const strip of document.querySelectorAll<HTMLElement>('.library-wall .card-proof')) {
    let columns = 0;
    for (const slot of strip.querySelectorAll<HTMLElement>('.proof-btn')) {
      const b = slot.getBoundingClientRect();
      if (!b.width || b.top < 0 || b.bottom > innerHeight || b.left < 0 || b.right > innerWidth)
        continue;
      slots.push(slot);
      delays.push(240 + row * 70 + columns++ * 16);
    }
    if (columns) {
      animations.push(
        strip.animate([{ backgroundColor: 'var(--well)' }, { backgroundColor: 'transparent' }], {
          duration: 240,
          delay: delays.at(-1)! + 640,
        }),
      );
      row++;
    }
  }
  const ink = getComputedStyle(document.body).color;
  grid.tiles.forEach(({ x, y, distance }, i) => {
    const tile = wall.children[i]!;
    const slot = slots[i];
    if (!slot) {
      animations.push(
        tile.animate(
          { scale: ['1', '0'] },
          { duration: 300, delay: 140 + Math.min(330, distance * 55), fill: 'forwards' },
        ),
      );
      return;
    }
    const b = slot.getBoundingClientRect();
    const dx = b.left + b.width / 2 - x,
      dy = b.top + b.height / 2 - y;
    const scale = 26 / ((grid.size - 2) * 0.36);
    const delay = delays[i]!;
    animations.push(
      tile.animate(
        [
          { transform: 'none' },
          {
            transform: `translate(${dx / 2}px,${dy / 2 - 48}px) scale(${(1 + scale) / 2})`,
            backgroundColor: 'transparent',
            color: ink,
          },
          {
            transform: `translate(${dx}px,${dy}px) scale(${scale})`,
            backgroundColor: 'transparent',
            color: ink,
            opacity: 0,
          },
        ],
        { duration: 640, delay, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' },
      ),
    );
    animations.push(
      slot.animate({ opacity: [0, 1] }, { duration: 100, delay: delay + 540, fill: 'backwards' }),
    );
  });
  return Math.max(920, (delays.at(-1) ?? 0) + 880);
}

export async function exitLogin(
  wall: HTMLElement,
  card: HTMLElement,
  button: HTMLElement,
  grid: Grid,
  reduced: MediaQueryList,
  navigate: () => Promise<unknown>,
) {
  const controller = new AbortController();
  const { signal } = controller;
  const skip = () => controller.abort();
  const animations: Animation[] = [];
  const overlay = wall.parentElement!.cloneNode(false) as HTMLElement;
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:hidden;background:transparent';
  const flood = document.createElement('div');
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      if (signal.aborted) return resolve();
      const timer = setTimeout(resolve, ms);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  const resized = () => {
    if (grid.width !== innerWidth || grid.height !== innerHeight) skip();
  };
  window.addEventListener('resize', resized, { signal });
  reduced.addEventListener('change', skip, { signal });
  if (reduced.matches || document.hidden || !wall.animate) skip();
  resized();
  let navigated = false;
  try {
    if (!signal.aborted) {
      await wait(320);
      if (!signal.aborted && card.isConnected) {
        const c = card.getBoundingClientRect(),
          b = button.getBoundingClientRect();
        const r = grid.size / 2;
        const covered = grid.tiles.filter((t) => t.y + r > c.top + 1 && t.y - r < c.bottom - 1);
        const top = Math.min(c.top, ...covered.map((t) => t.y - r)),
          bottom = Math.max(c.bottom, ...covered.map((t) => t.y + r));
        flood.style.cssText = `position:fixed;z-index:2;left:${c.left}px;top:${top}px;width:${c.width}px;height:${bottom - top}px;background:var(--tile)`;
        overlay.append(flood);
        document.body.append(overlay);
        flood.animate(
          [
            {
              clipPath: `inset(${b.top - top}px 0px ${bottom - b.bottom}px 0px)`,
              backgroundColor: 'var(--deep)',
            },
            { clipPath: 'inset(0px)', backgroundColor: 'var(--tile)' },
          ],
          { duration: 380, easing: 'cubic-bezier(.7,0,.2,1)' },
        );
        await wait(380);
      }
    }
    if (!card.isConnected) return;
    const ground = document.createElement('div');
    const copy = signal.aborted ? null : (wall.cloneNode(true) as HTMLElement);
    if (copy) {
      // 阴影覆盖圆外区域，中心随圆直径扩大而露出真实首页。
      ground.style.cssText =
        'position:absolute;left:50%;top:50%;translate:-50% -50%;width:0;height:0;border-radius:50%;box-shadow:0 0 0 150vmax var(--ground)';
      overlay.prepend(ground, copy);
      flood.animate({ opacity: [1, 0] }, { duration: 260, fill: 'forwards' });
      overlay.addEventListener('click', skip, { signal });
      window.addEventListener('wheel', skip, { signal, passive: true });
      window.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Escape' || e.key === 'Tab') skip();
        },
        { signal },
      );
      signal.addEventListener('abort', () => overlay.remove(), { once: true });
      // 导航或数据加载慢时不遮住真实页面。
      const timeout = setTimeout(skip, 2600);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    } else overlay.remove();
    navigated = true;
    await navigate();
    await nextTick();
    const title = document.querySelector<HTMLElement>('.hero-h1');
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    for (
      let i = 0;
      i < 10 &&
      !signal.aborted &&
      !document.querySelector('.library-wall,.home-state-box strong,.home-state-box .form-error');
      i++
    )
      await wait(40);
    if (signal.aborted || !copy) return;
    ground.animate(
      { width: ['0px', '150vmax'], height: ['0px', '150vmax'] },
      { duration: 620, delay: 300, easing: 'cubic-bezier(.65,0,.25,1)', fill: 'forwards' },
    );
    await wait(land(copy, grid, animations));
  } finally {
    skip();
    overlay.remove();
    animations.forEach((a) => a.cancel());
    if (!navigated && card.isConnected) await navigate();
  }
}
