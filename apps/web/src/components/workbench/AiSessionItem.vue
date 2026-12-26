<script setup lang="ts">
import type { AiConversationSummary } from '@rinova/shared';
import { formatRecent } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';

defineProps<{ item: AiConversationSummary; current: boolean; menuOpen: boolean }>();
defineEmits<{ open: []; menu: [anchor: HTMLElement] }>();
</script>
<template>
  <li class="session" :class="{ current, 'menu-open': menuOpen }" data-testid="ai-session-item">
    <button type="button" class="session-open" :aria-current="current || undefined" :title="item.title" @click="$emit('open')">
      <b>{{ item.title }}</b>
      <small>
        <span v-if="item.running" class="running"><i aria-hidden="true" />正在处理</span>
        <time v-else>{{ formatRecent(item.updatedAt) }}</time>
        <span>{{ item.iconCount }} 图标</span>
      </small>
    </button>
    <button type="button" class="session-more" aria-haspopup="menu" :aria-expanded="menuOpen" :aria-label="'管理对话「' + item.title + '」'"
      @click="$emit('menu', $event.currentTarget as HTMLElement)">
      <AppIcon name="more" :size="14" />
    </button>
  </li>
</template>
<style scoped>
.session { position: relative; border-bottom: 1px solid var(--line); }
.session::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 2px; }
.session.current { background: var(--soft); }
.session.current::before { background: var(--accent); }
.session:not(.current):hover { background: var(--bg-well); }
.session-open { display: grid; gap: 3px; width: 100%; padding: 9px 12px; text-align: left; }
.session-open b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; line-height: 1.5; color: var(--ink); }
.current .session-open b { color: var(--accent); }
.session-open small {
  display: flex; justify-content: space-between; gap: 8px; min-width: 0; white-space: nowrap;
  font: 10.5px/1.5 var(--mono); font-variant-numeric: tabular-nums; color: var(--ink-2);
}
.running { display: inline-flex; align-items: center; gap: 5px; color: var(--accent); }
.running i { width: 6px; height: 6px; background: currentColor; animation: session-beat 1.2s var(--ease) infinite; }
.session-more {
  position: absolute; top: 5px; right: 6px; width: 24px; height: 24px; display: grid; place-items: center;
  border: 1px solid var(--line-strong); background: var(--bg); color: var(--ink-2); opacity: 0;
}
.session-more:hover, .menu-open .session-more { color: var(--accent); border-color: var(--accent); }
.session:is(:hover, :focus-within, .menu-open) .session-more { opacity: 1; }
.session:is(:hover, :focus-within, .menu-open) .session-open b { padding-right: 24px; }
:is(.session-open, .session-more):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (hover: none) {
  .session-more { opacity: 1; }
  .session-open b { padding-right: 24px; }
}
@keyframes session-beat { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) { .running i { animation: none; } }
</style>
