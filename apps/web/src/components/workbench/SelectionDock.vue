<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import SvgGlyph from '../SvgGlyph.vue';
import { shouldCloseOverlayOnEscape } from '../base/escape-guard';

const props = defineProps<{
  items: { id: string; name: string; svg: string }[];
  busy?: boolean;
  step?: boolean;
}>();
const emit = defineEmits<{ remove: [id: string]; clear: []; back: [] }>();
const expanded = ref(false);
const dock = ref<HTMLElement>();
function escape(event: KeyboardEvent) {
  if (!dock.value?.getClientRects().length || props.busy || !shouldCloseOverlayOnEscape(event, 'drawer')) return;
  if (document.querySelector('.drawer-mask') && !dock.value.closest('.drawer-mask')) return;
  if (expanded.value) expanded.value = false;
  else if (props.step) emit('back');
  else emit('clear');
  event.preventDefault();
}
watch(() => props.items.length, n => { if (!n) expanded.value = false; });
watch(() => props.step, () => { expanded.value = false; });
onMounted(() => window.addEventListener('keydown', escape));
onUnmounted(() => window.removeEventListener('keydown', escape));
</script>

<template>
  <section v-if="items.length" ref="dock" aria-label="已选图标操作" class="selection-dock">
    <div class="dock-row">
      <b aria-live="polite">已选 {{ items.length }} 个</b>
      <button class="dock-link" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? '收起已选' : '查看已选' }}
      </button>
      <button class="dock-link" :disabled="busy" @click="emit('clear')">取消选择</button>
      <slot name="actions" />
    </div>
    <div v-if="expanded" class="picked-list">
      <button v-for="item in items" :key="item.id" :disabled="busy" :title="item.name"
        :aria-label="'取消选择 ' + item.name" @click="emit('remove', item.id)">
        <SvgGlyph :svg="item.svg" :size="18" /> <span>{{ item.name }}</span> ×
      </button>
    </div>
    <slot />
  </section>
</template>

<style scoped>
.selection-dock {
  position: sticky; bottom: calc(16px + env(safe-area-inset-bottom)); z-index: 12;
  margin: 10px auto calc(16px + env(safe-area-inset-bottom));
  flex: none; width: fit-content; max-width: calc(100% - 32px);
  max-height: min(52dvh, 60%); overflow: auto; overscroll-behavior: contain;
  padding: 12px 16px; background: var(--bg); border: 1px solid var(--line);
  border-top: 2px solid var(--accent); box-shadow: 0 5px 22px #14284626;
  display: flex; flex-direction: column; gap: 10px; font-size: 13px;
}
.selection-dock > * { flex-shrink: 0; }
.dock-row { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.dock-link { color: var(--accent); padding: 4px 0; }
.picked-list { display: grid; grid-template-columns: repeat(auto-fill,minmax(min(160px,100%),1fr)); max-height: 22dvh; overflow: auto; }
.picked-list button { display: flex; align-items: center; gap: 8px; border: 1px solid var(--line); padding: 8px; }
.picked-list span { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (max-width: 760px) {
  .selection-dock { width: calc(100% - 16px); max-width: none; margin: 6px auto calc(8px + env(safe-area-inset-bottom)); bottom: calc(8px + env(safe-area-inset-bottom)); padding: 8px; }
  .dock-row { gap: 8px; justify-content: center; font-size: 12px; }
}
</style>
