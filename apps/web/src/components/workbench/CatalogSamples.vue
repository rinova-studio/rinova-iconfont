<script setup lang="ts">
import type { AdminIconifyCatalogItem, IconifyPreviewResponse } from '@rinova/shared';
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { formatErrorMessage } from '../../utils/error-messages';
import { requestPreview } from './preview-pool';

defineEmits<{ browse: [] }>();
const props = defineProps<{ item: AdminIconifyCatalogItem; names?: string[] }>();
const strip = ref<HTMLElement>();
const near = ref(false);
const retry = ref(0);
const result = ref<IconifyPreviewResponse>();
const error = ref('');
let observer: IntersectionObserver | undefined;
onMounted(() => {
  observer = new IntersectionObserver(entries => {
    near.value = entries.some(entry => entry.isIntersecting);
  }, { root: strip.value!.closest('.catalog'), rootMargin: '100px 0px' });
  observer.observe(strip.value!);
});
onUnmounted(() => observer?.disconnect());
watch([() => props.item, () => props.names, retry], () => {
  result.value = undefined;
  error.value = '';
});
watch([near, () => props.item, () => props.names, retry], (_, __, cleanup) => {
  if (!near.value || result.value || error.value) return;
  const { prefix, samples } = props.item;
  cleanup(requestPreview(props.names
    ? { mode: 'matches', prefix, names: props.names }
    : { mode: 'samples', prefix, samples: samples.filter(n => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(n) && n.length <= 128).slice(0, 8) },
    (data, failure) => {
      if (data) result.value = data;
      else error.value = formatErrorMessage(failure, '样例加载失败');
    }));
});
</script>

<template>
  <div ref="strip" class="samples">
    <button v-if="error" type="button" :title="error" @click="retry++">样例加载失败 · 重试</button>
    <button v-else type="button" :aria-label="'查看 ' + item.name + ' 样例'" @click="$emit('browse')">
      <template v-if="result?.icons.length">
        <template v-for="icon in result.icons" :key="icon.name">
          <img v-if="icon.svg" :src="'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(icon.svg)" :alt="icon.name" :title="icon.name" />
          <span v-else>—</span>
        </template>
      </template>
      <span v-else>{{ result ? '暂无样例，点击浏览图库' : '加载样例…' }}</span>
    </button>
  </div>
</template>

<style scoped>
.samples { margin: auto 12px 0; }
button { display: flex; align-items: center; justify-content: space-evenly; width: 100%; min-height: 72px; background: var(--bg-subtle); color: var(--ink); font-size: 12px; }
img { width: min(22%, 30px); height: 30px; object-fit: contain; }
</style>
