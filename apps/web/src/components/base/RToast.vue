<script setup lang="ts">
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
        :class="{ 'toast-danger': item.tone === 'danger' }"
      >
        {{ item.message }}
      </div>
    </div>
  </Teleport>
</template>
