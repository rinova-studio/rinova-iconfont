<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useToastStore } from '../../stores/toast';
import { writeClipboardText } from '../../utils/clipboard';
import AppIcon from './AppIcon.vue';
import { consumeModalEscape } from './escape-guard';

const props = defineProps<{
  open: boolean;
  title: string;
  content: string;
}>();

const emit = defineEmits<{
  close: [];
}>();

const toast = useToastStore();
const textRef = ref<HTMLTextAreaElement | null>(null);
const retryError = ref('');

function onKeydown(event: KeyboardEvent): void {
  if (props.open && consumeModalEscape(event)) {
    emit('close');
  }
}

watch(
  () => props.open,
  async (open) => {
    retryError.value = '';
    if (typeof window !== 'undefined') {
      if (open) {
        window.addEventListener('keydown', onKeydown, true);
      } else {
        window.removeEventListener('keydown', onKeydown, true);
      }
    }
    if (open) {
      await nextTick();
      textRef.value?.focus();
      textRef.value?.select();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown, true);
  }
});

async function retryCopy(): Promise<void> {
  retryError.value = '';
  const ok = await writeClipboardText(props.content);
  if (ok) {
    toast.show(`已复制${props.title}`);
    emit('close');
  } else {
    retryError.value = '浏览器仍拦截自动复制，请直接按 Ctrl+C / ⌘C 复制下方选中内容';
    textRef.value?.focus();
    textRef.value?.select();
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-mask" @click.self="emit('close')">
      <div class="modal modal-sm" role="dialog" :aria-label="title">
        <div class="modal-head">
          <h3>{{ title }}</h3>
          <button type="button" class="btn btn-flat btn-icon" aria-label="关闭" @click="emit('close')">
            <AppIcon name="close" :size="16" />
          </button>
        </div>
        <div class="modal-body">
          <p class="field-hint">
            当前浏览器限制了自动写入剪贴板，请使用快捷键 <kbd class="mono">Ctrl+C / ⌘C</kbd> 手动复制以下内容，或点击重试：
          </p>
          <textarea
            ref="textRef"
            class="textarea mono"
            :value="content"
            readonly
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            rows="4"
          />
          <p v-if="retryError" class="field-error" role="alert">{{ retryError }}</p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" @click="emit('close')">关闭</button>
          <button type="button" class="btn btn-blue" @click="retryCopy">重试</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
