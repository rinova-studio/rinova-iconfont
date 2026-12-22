<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';

const emit = defineEmits<{ reach: [] }>();
const marker = ref<HTMLElement>();
let observer: IntersectionObserver | undefined;
onMounted(() => {
  observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) emit('reach');
  }, { root: marker.value!.parentElement, rootMargin: '240px 0px' });
  observer.observe(marker.value!);
});
onUnmounted(() => observer?.disconnect());
</script>

<template>
  <div ref="marker" aria-hidden="true" style="min-height: 1px"></div>
</template>
