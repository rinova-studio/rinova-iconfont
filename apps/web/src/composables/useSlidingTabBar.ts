import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

export function useSlidingTabBar(
  containerRef: Ref<HTMLElement | null>,
  activeKey: Ref<string>,
) {
  const indicatorStyle = ref<Record<string, string>>({
    transform: 'translateX(0px)',
    width: '0px',
    opacity: '0',
  });
  let hasMeasured = false;
  let resizeObserver: ResizeObserver | null = null;

  function sync(animate: boolean): void {
    const container = containerRef.value;
    if (!container) {
      return;
    }
    const activeEl = container.querySelector<HTMLElement>(
      '[role="tab"][aria-selected="true"], .subtab.active',
    );
    if (!activeEl) {
      indicatorStyle.value = {
        transform: 'translateX(0px)',
        width: '0px',
        opacity: '0',
      };
      return;
    }
    const left = activeEl.offsetLeft;
    const width = activeEl.offsetWidth;
    const isAi = activeEl.classList.contains('subtab-ai');
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    indicatorStyle.value = {
      transform: `translateX(${Math.round(left)}px)`,
      width: `${Math.round(width)}px`,
      opacity: '1',
      background: isAi ? 'var(--violet)' : 'var(--accent)',
      transition:
        animate && hasMeasured && !reduced
          ? 'transform 185ms cubic-bezier(0.2, 0.8, 0.2, 1), width 185ms cubic-bezier(0.2, 0.8, 0.2, 1), background-color 140ms ease'
          : 'none',
    };
    hasMeasured = true;
  }

  watch(activeKey, () => {
    void nextTick(() => sync(true));
  });

  const onResize = () => sync(false);

  watch(containerRef, (el) => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => sync(false));
      resizeObserver.observe(el);
    }
    if (el) {
      void nextTick(() => sync(false));
    }
  });

  onMounted(() => {
    void nextTick(() => sync(false));
    if (typeof ResizeObserver !== 'undefined' && containerRef.value) {
      resizeObserver = new ResizeObserver(() => sync(false));
      resizeObserver.observe(containerRef.value);
    }
    window.addEventListener('resize', onResize);
  });

  onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    window.removeEventListener('resize', onResize);
  });

  return { indicatorStyle, sync };
}
