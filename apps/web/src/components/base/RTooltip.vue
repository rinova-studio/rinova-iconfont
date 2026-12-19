<script setup lang="ts">
import {
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from 'reka-ui';

withDefaults(
  defineProps<{
    content: string;
    shortcut?: string;
    side?: 'top' | 'bottom' | 'left' | 'right';
    delayDuration?: number;
  }>(),
  {
    shortcut: '',
    side: 'top',
    delayDuration: 200,
  },
);
</script>

<template>
  <TooltipProvider :delay-duration="delayDuration">
    <TooltipRoot>
      <TooltipTrigger as-child>
        <slot />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent class="r-tooltip-content" :side="side" :side-offset="6">
          <span>{{ content }}</span>
          <kbd v-if="shortcut" class="r-tooltip-kbd mono">{{ shortcut }}</kbd>
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>

<style>
.r-tooltip-content {
  z-index: 130;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--ink);
  color: var(--bg);
  padding: 5px 9px;
  font-size: 11.5px;
  border-radius: 0;
  box-shadow: 0 8px 20px rgba(var(--shadow-rgb), 0.16);
}

.r-tooltip-kbd {
  font-size: 10px;
  padding: 1px 4px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 0;
}
</style>
