import { TUNE_FILL_STROKE, TUNE_STROKE_MIN, baseTune, dominantStroke, sameTune, tuneSvg, type AiConversationIcon, type IconTune } from '@rinova/shared';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { formatErrorMessage } from '../../utils/error-messages';

interface TuneHistory { undo: IconTune[]; redo: IconTune[] }
interface TuneOptions {
  icon: () => AiConversationIcon | undefined;
  icons: () => readonly AiConversationIcon[];
  // 返回保存到的图标。首次调整原图，或副本已被使用时，会得到一份新副本。
  save: (iconId: string, tune: IconTune) => Promise<string>;
  moved: (from: string, to: string) => void;
}

const SAVE_DELAY = 450;

// 拖动时先在本地预览，停下后再保存。每份副本各有一组撤销和重做记录，只在当前页面有效。
export function useIconTune({ icon: current, icons, save, moved }: TuneOptions) {
  const histories = ref(new Map<string, TuneHistory>());
  const local = shallowRef<{ id: string; tune: IconTune }>();
  const saving = ref(false);
  const error = ref('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  // 保存逐个进行，后一次总是接着前一次得到的副本。
  let queue = Promise.resolve();

  const find = (id: string | null) => icons().find(icon => icon.id === id);
  // 参数都相对最近一张不是手调的图，与服务端一致。
  function baseSvg(icon: AiConversationIcon): string {
    let base = icon;
    while (base.kind === 'tuned') {
      const parent = find(base.parentId);
      if (!parent) break;
      base = parent;
    }
    return base.svg;
  }
  const savedTune = (icon: AiConversationIcon) => icon.tune ?? baseTune(baseSvg(icon));

  const draft = computed(() => (local.value?.id === current()?.id ? local.value : undefined));
  const tune = computed(() => {
    const icon = current();
    return draft.value?.tune ?? (icon && savedTune(icon));
  });
  const svg = computed(() => {
    const icon = current();
    if (!icon) return '';
    return draft.value ? tuneSvg(baseSvg(icon), draft.value.tune) : icon.svg;
  });
  // 填充图形没有线宽，只能在原有基础上加粗。
  const minStroke = computed(() => {
    const icon = current();
    return icon && dominantStroke(baseSvg(icon)) === undefined ? TUNE_FILL_STROKE : TUNE_STROKE_MIN;
  });
  // 已被引用、衍生或入稿的副本不再改动，也就没有可撤销的步骤。
  const history = computed(() => {
    const icon = current();
    return icon && !icon.locked ? histories.value.get(icon.id) : undefined;
  });

  async function store(id: string, next: IconTune, record: (history: TuneHistory, before: IconTune) => void) {
    const icon = find(id);
    if (!icon) return;
    const before = savedTune(icon);
    saving.value = true;
    error.value = '';
    try {
      const target = await save(id, next);
      const rows = histories.value.get(target) ?? { undo: [], redo: [] };
      record(rows, before);
      histories.value.set(target, rows);
      if (target !== id) moved(id, target);
      return target;
    } catch (cause) {
      error.value = formatErrorMessage(cause, '微调没有保存，已保留上一步');
    } finally {
      saving.value = false;
    }
  }
  function enqueue(job: () => Promise<void>) {
    queue = queue.then(job);
    return queue;
  }
  async function persist() {
    const pending = local.value;
    if (!pending) return;
    const icon = find(pending.id);
    const target = icon && !sameTune(savedTune(icon), pending.tune)
      ? await store(pending.id, pending.tune, (rows, before) => {
          rows.undo.push(before);
          rows.redo = [];
        }) : undefined;
    const latest = local.value;
    if (latest === pending) local.value = undefined;
    // 保存期间又有调整，接着存到同一份副本。
    else if (latest && target && latest.id === pending.id) local.value = { ...latest, id: target };
  }
  function flush() {
    clearTimeout(timer);
    return enqueue(persist);
  }
  function adjust(change: Partial<IconTune>) {
    const icon = current();
    if (!icon || !tune.value) return;
    error.value = '';
    local.value = { id: icon.id, tune: { ...tune.value, ...change } };
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), SAVE_DELAY);
  }
  function step(back: boolean) {
    void flush();
    return enqueue(async () => {
      const icon = current();
      const next = (back ? history.value?.undo : history.value?.redo)?.at(-1);
      if (!icon || !next) return;
      await store(icon.id, next, (rows, before) => {
        (back ? rows.undo : rows.redo).pop();
        (back ? rows.redo : rows.undo).push(before);
      });
    });
  }
  function reset() {
    clearTimeout(timer);
    local.value = undefined;
    histories.value.clear();
    error.value = '';
  }

  watch(() => current()?.id, () => {
    if (!saving.value) error.value = '';
    void flush();
  }, { flush: 'sync' });
  onScopeDispose(() => void flush());

  return {
    tune, svg, minStroke, saving, error, adjust, flush, reset,
    undo: () => step(true),
    redo: () => step(false),
    undoCount: computed(() => history.value?.undo.length ?? 0),
    redoCount: computed(() => history.value?.redo.length ?? 0),
  };
}
