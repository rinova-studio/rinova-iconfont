import type { AiModelOption } from '@rinova/shared';
import { computed, ref, shallowRef } from 'vue';

export function modelCombobox(form: { model: string }, readonly: () => boolean) {
  const options = shallowRef<AiModelOption[]>([]);
  const expanded = ref(false);
  // 不默认选中首项，保证手填任意 ID 后回车不会被替换。
  const active = ref(-1);
  const matches = computed(() => {
    const query = form.model.trim().toLowerCase();
    return options.value.filter(({ id, name }) =>
      id.toLowerCase().includes(query) || name?.toLowerCase().includes(query),
    );
  });

  function close() {
    expanded.value = false;
    active.value = -1;
  }
  function show() {
    active.value = -1;
    expanded.value = !readonly() && options.value.length > 0;
  }
  function replace(items: AiModelOption[]) {
    options.value = items;
    show();
  }
  function choose(index: number) {
    const item = matches.value[index];
    if (readonly() || !expanded.value || !item) return;
    form.model = item.id;
    close();
  }
  function keydown(event: Pick<KeyboardEvent, 'key' | 'isComposing' | 'preventDefault'>) {
    if (readonly() || event.isComposing || !options.value.length) return;
    const { key } = event;
    if (key === 'Tab') return close();
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      expanded.value = true;
      const size = matches.value.length;
      if (!size) return;
      if (key === 'ArrowDown') active.value = (active.value + 1) % size;
      else active.value = active.value <= 0 ? size - 1 : active.value - 1;
    } else if (expanded.value && key === 'Escape') {
      event.preventDefault();
      close();
    } else if (expanded.value && key === 'Enter' && active.value >= 0) {
      event.preventDefault();
      choose(active.value);
    }
  }
  return { expanded, active, matches, replace, show, close, choose, keydown };
}
