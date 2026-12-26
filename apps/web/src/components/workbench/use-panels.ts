import { computed, nextTick, onMounted, onScopeDispose, ref } from 'vue';

type Side = 'left' | 'right';
const WIDE = '(min-width: 1121px)';
const NARROW = '(max-width: 820px)';

// 左右面板的开合。宽屏默认都展开，中屏先收起左侧，窄屏都收起并改为抽屉，同时只开一个。
export function usePanels() {
  const wide = window.matchMedia(WIDE);
  const small = window.matchMedia(NARROW);
  const narrow = ref(small.matches);
  const left = ref(wide.matches);
  const right = ref(!small.matches);
  const drawer = computed(() => narrow.value && (left.value || right.value));
  // 跨过断点时回到该宽度的默认状态。
  function reset() {
    narrow.value = small.matches;
    left.value = wide.matches;
    right.value = !small.matches;
  }

  let opener: Element | null = null;
  function show(side: Side) {
    if (narrow.value) {
      if (!drawer.value) opener = document.activeElement;
      (side === 'left' ? right : left).value = false;
    }
    (side === 'left' ? left : right).value = true;
  }
  function close(side: Side) {
    const covering = drawer.value;
    (side === 'left' ? left : right).value = false;
    if (!covering || drawer.value) return;
    // 抽屉收起后里面不能再有焦点，回到打开它的地方。
    const target = opener;
    opener = null;
    void nextTick(() => {
      if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
    });
  }
  function toggle(side: Side) {
    if ((side === 'left' ? left : right).value) close(side);
    else show(side);
  }
  function closeDrawer() {
    if (drawer.value) close(left.value ? 'left' : 'right');
  }

  onMounted(() => {
    wide.addEventListener('change', reset);
    small.addEventListener('change', reset);
  });
  onScopeDispose(() => {
    wide.removeEventListener('change', reset);
    small.removeEventListener('change', reset);
  });
  return { left, right, narrow, drawer, show, close, toggle, closeDrawer };
}
