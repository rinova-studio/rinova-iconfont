<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import { shouldCloseOverlayOnEscape } from '../base/escape-guard';
import SvgGlyph from '../SvgGlyph.vue';

const props = defineProps<{
  items: { id: string; name: string; svg: string }[];
  busy?: boolean;
  step?: boolean;
}>();
const emit = defineEmits<{ remove: [id: string]; clear: []; back: []; exit: [] }>();
const expanded = ref(false);
const dock = ref<HTMLElement>();

function escape(event: KeyboardEvent) {
  if (!dock.value?.getClientRects().length || props.busy || !shouldCloseOverlayOnEscape(event, 'drawer')) {
    return;
  }
  if (document.querySelector('.basket-drawer')) return;
  if (expanded.value) expanded.value = false;
  else if (props.step) emit('back');
  else emit('exit');
  event.preventDefault();
}

watch(
  () => props.items.length,
  (n) => {
    if (!n) expanded.value = false;
  },
);
watch(
  () => props.step,
  () => {
    expanded.value = false;
  },
);

onMounted(() => window.addEventListener('keydown', escape));
onUnmounted(() => window.removeEventListener('keydown', escape));
</script>

<template>
  <section v-if="items.length" ref="dock" aria-label="批量操作" class="selection-dock dock">
    <div class="dock-row">
      <button
        type="button"
        class="btn btn-flat dock-chosen mono"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <AppIcon name="layers" :size="15" class="dock-chosen-ico" />
        <span aria-live="polite">已选 {{ items.length }}</span>
      </button>

      <div class="dock-actions-wrap">
        <slot name="actions" />
      </div>

      <button
        type="button"
        class="btn btn-flat dock-exit-btn"
        :disabled="busy"
        aria-label="退出多选"
        title="退出多选"
        @click="emit('exit')"
      >
        <AppIcon name="close" :size="16" />
      </button>
    </div>

    <div v-if="expanded" class="picked-list">
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        :disabled="busy"
        :title="item.name"
        :aria-label="'取消选择 ' + item.name"
        @click="emit('remove', item.id)"
      >
        <SvgGlyph :svg="item.svg" :size="18" />
        <span>{{ item.name }}</span>
        <AppIcon name="close" :size="12" />
      </button>
    </div>

    <slot />
  </section>
</template>

<style scoped>
.selection-dock {
  flex: none;
  align-self: center;
  width: min(920px, calc(100% - 2 * var(--edge)));
  max-height: min(52dvh, 60%);
  overflow: auto;
  overscroll-behavior: contain;
  margin: 8px auto calc(20px + env(safe-area-inset-bottom));
  padding: 10px 12px;
  background: var(--bg);
  border: 1px solid var(--line);
  border-top: 2px solid var(--accent);
  box-shadow: 0 5px 18px #0a21441a;
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 13px;
  animation: dock-rise 200ms var(--ease);
}

.selection-dock > * {
  flex-shrink: 0;
}

.dock-row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.dock-chosen {
  margin-right: auto;
  font-weight: 700;
  padding: 0 10px;
  height: 36px;
  min-height: 36px;
}

.dock-actions-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.dock-exit-btn {
  border-left: 1px solid var(--line);
  width: 40px;
  height: 36px;
  min-height: 36px;
  padding: 0 0 0 6px;
}

.picked-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(160px, 100%), 1fr));
  gap: 4px;
  max-height: 22dvh;
  overflow: auto;
}

.picked-list button {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--line);
  padding: 7px 10px;
  font-size: 12px;
}

.picked-list button:hover:not(:disabled) {
  background: var(--soft);
  border-color: var(--accent);
  color: var(--accent);
}

.picked-list span {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
}

@keyframes dock-rise {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (max-width: 680px) {
  .selection-dock {
    padding: 6px 8px;
    margin-bottom: calc(16px + env(safe-area-inset-bottom));
  }

  .dock-chosen,
  .dock-exit-btn {
    min-height: var(--ctrl-h);
    height: var(--ctrl-h);
  }

  .dock-exit-btn {
    width: var(--ctrl-h);
  }

  .dock-chosen-ico {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .selection-dock {
    animation: none;
  }
}
</style>
