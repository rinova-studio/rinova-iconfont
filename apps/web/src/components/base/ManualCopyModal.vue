<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';

const props = defineProps<{
  open: boolean;
  title: string;
  content: string;
}>();

const emit = defineEmits<{
  close: [];
}>();

const textRef = ref<HTMLTextAreaElement | null>(null);

watch(
  () => props.open,
  async (open) => {
    if (open) {
      await nextTick();
      textRef.value?.focus();
      textRef.value?.select();
    }
  },
);
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-mask" @click.self="emit('close')">
      <div class="modal modal-sm" role="dialog" :aria-label="title">
        <div class="modal-head">
          <h3>{{ title }}</h3>
          <button type="button" class="btn btn-sm btn-icon" aria-label="关闭" @click="emit('close')">
            <AppIcon name="close" :size="14" />
          </button>
        </div>
        <div class="modal-body">
          <p class="field-hint">
            当前浏览器限制了自动写入剪贴板，请使用快捷键 <kbd class="mono">Ctrl+C / ⌘C</kbd> 手动复制以下内容：
          </p>
          <textarea
            ref="textRef"
            class="textarea mono"
            :value="content"
            readonly
            rows="4"
          />
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-blue" @click="emit('close')">完成</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
