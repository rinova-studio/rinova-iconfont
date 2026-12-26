<script setup lang="ts">
import type { AiConversationSummary } from '@rinova/shared';
import { computed, ref, watch } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import NearPopover from '../base/NearPopover.vue';
import RTooltip from '../base/RTooltip.vue';
import AiSessionItem from './AiSessionItem.vue';
import type { AiStudio } from './use-ai-studio';

const props = defineProps<{ studio: AiStudio }>();
const emit = defineEmits<{
  open: [id: string];
  create: [];
  archive: [item: AiConversationSummary, archived: boolean];
  remove: [item: AiConversationSummary];
  close: [];
}>();

const active = computed(() => props.studio.list.filter(item => item.status === 'active'));
const archived = computed(() => props.studio.list.filter(item => item.status === 'archived'));
const archivedOpen = ref(false);
// 正在查看归档对话时，列表里要能看到它。
watch(() => props.studio.archived, value => { if (value) archivedOpen.value = true; });

const menuId = ref('');
const anchor = ref<HTMLElement | null>(null);
const menu = computed(() => props.studio.list.find(item => item.id === menuId.value));
function toggleMenu(id: string, el: HTMLElement) {
  menuId.value = menuId.value === id ? '' : id;
  anchor.value = el;
}
function choose(action: 'archive' | 'remove') {
  const item = menu.value;
  menuId.value = '';
  if (!item) return;
  if (action === 'remove') emit('remove', item);
  else emit('archive', item, item.status === 'active');
}
</script>
<template>
  <div class="rail">
    <header class="rail-head">
      <b>对话记录</b>
      <RTooltip content="开启一段新对话（当前对话保留在列表中）" side="bottom">
        <button type="button" class="mini" aria-label="开启一段新对话" data-testid="ai-session-create" @click="emit('create')"><AppIcon name="plus" :size="14" /></button>
      </RTooltip>
      <button type="button" class="mini" aria-label="收起对话记录" title="收起对话记录" @click="emit('close')"><AppIcon name="chevron-left" :size="14" /></button>
    </header>
    <div class="rail-body">
      <p v-if="studio.listState === 'loading'" class="note">正在读取对话…</p>
      <p v-else-if="studio.listState === 'failed'" class="note" role="alert">
        没有读取到对话记录。<button type="button" class="btn btn-xs" @click="studio.loadList()">重新读取</button>
      </p>
      <ul>
        <li v-if="!studio.conversation" class="draft" aria-current="true"><b>新对话</b><small>{{ studio.working ? '正在发送' : '尚未开始' }}</small></li>
        <AiSessionItem v-for="item in active" :key="item.id" :item="item" :current="item.id === studio.openId"
          :menu-open="menuId === item.id" @open="emit('open', item.id)" @menu="toggleMenu(item.id, $event)" />
      </ul>
      <template v-if="archived.length">
        <button type="button" class="fold" :aria-expanded="archivedOpen" aria-controls="ai-archived-sessions" data-testid="ai-archived-toggle"
          @click="archivedOpen = !archivedOpen">
          <span>已归档 ({{ archived.length }})</span><AppIcon name="chevron-down" :size="12" />
        </button>
        <ul v-show="archivedOpen" id="ai-archived-sessions">
          <AiSessionItem v-for="item in archived" :key="item.id" :item="item" :current="item.id === studio.openId"
            :menu-open="menuId === item.id" @open="emit('open', item.id)" @menu="toggleMenu(item.id, $event)" />
        </ul>
      </template>
    </div>
    <NearPopover :open="!!menu" :anchor-el="anchor" :width="168" role="menu" aria-label="管理对话" @close="menuId = ''">
      <template v-if="menu">
        <button type="button" class="pop-item" role="menuitem" :disabled="menu.running" @click="choose('archive')">
          <span>{{ menu.status === 'active' ? '归档对话' : '恢复对话' }}</span><AppIcon :name="menu.status === 'active' ? 'archive' : 'undo'" :size="13" />
        </button>
        <button type="button" class="pop-item danger" role="menuitem" :disabled="menu.running" @click="choose('remove')">
          <span>删除对话…</span><AppIcon name="trash" :size="13" />
        </button>
        <p v-if="menu.running" class="menu-note">正在处理，完成或停止后可归档或删除。</p>
      </template>
    </NearPopover>
  </div>
</template>
<style scoped>
.rail { height: 100%; display: flex; flex-direction: column; min-height: 0; }
.rail-head { flex: none; display: flex; align-items: center; gap: 4px; padding: 10px 12px; border-bottom: 1px solid var(--line); }
.rail-head b { flex: 1; font-size: 12px; font-weight: 600; }
.mini { width: 24px; height: 24px; display: grid; place-items: center; color: var(--ink-2); border: 1px solid transparent; }
.mini:hover { color: var(--accent); background: var(--soft); border-color: var(--line-strong); }
.rail-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding-bottom: env(safe-area-inset-bottom); }
ul { list-style: none; margin: 0; padding: 0; }
.draft { position: relative; display: grid; gap: 3px; padding: 9px 12px; border-bottom: 1px solid var(--line); background: var(--soft); }
.draft::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 2px; background: var(--accent); }
.draft b { font-size: 12px; font-weight: 600; color: var(--accent); }
.draft small { font: 10.5px/1.5 var(--mono); color: var(--ink-2); }
.note { margin: 0; padding: 12px; font-size: 11.5px; line-height: 1.6; color: var(--ink-2); }
.note .btn { margin-top: 6px; }
.fold {
  width: 100%; display: flex; align-items: center; justify-content: space-between; padding: 9px 12px;
  border-bottom: 1px solid var(--line); font-size: 11.5px; color: var(--ink-2);
}
.fold:hover { color: var(--accent); background: var(--bg-well); }
.fold svg { transition: transform .16s var(--ease); }
.fold[aria-expanded='true'] svg { transform: rotate(180deg); }
.menu-note { margin: 0; padding: 0 9px 4px; font-size: 11px; line-height: 1.5; color: var(--ink-3); }
:is(.mini, .fold):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) { .fold svg { transition-duration: .01ms; } }
</style>
