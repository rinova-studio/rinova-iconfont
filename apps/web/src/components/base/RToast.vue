<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import { useToastStore } from '../../stores/toast';

const toast = useToastStore();
</script>

<template>
  <Teleport to="body">
    <div class="toast-stack" aria-live="polite">
      <div
        v-for="item in toast.items"
        :key="item.id"
        class="toast"
        :class="{
          'toast-ok': item.tone === 'ok',
          'toast-warn': item.tone === 'warn',
          'toast-danger': item.tone === 'danger',
          'toast-ai': item.tone === 'ai',
        }"
        :role="item.tone === 'danger' ? 'alert' : 'status'"
      >
        <span class="toast-msg">{{ item.message }}</span>
        <button
          v-if="item.action"
          type="button"
          class="toast-action"
          @click="toast.triggerAction(item.id)"
        >
          {{ item.action.label }}
        </button>
        <button
          type="button"
          class="toast-close"
          aria-label="关闭通知"
          @click="toast.dismiss(item.id)"
        >
          <AppIcon name="close" :size="14" />
        </button>
      </div>
    </div>
  </Teleport>
</template>
