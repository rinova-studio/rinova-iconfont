<script setup lang="ts">
import { onMounted, ref } from 'vue';
import sheetUrl from '../../assets/avatar-sheet.png';
import { avatarPresets, drawPreset, type AvatarPreset } from '../../utils/avatar-presets';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';

defineProps<{ busy: boolean; error: string }>();
const emit = defineEmits<{ close: []; save: [sheet: HTMLImageElement, preset: AvatarPreset] }>();
const sheet = new Image();
const selected = ref<AvatarPreset>(avatarPresets[0]);
const preview = ref<HTMLCanvasElement>();
const grid = ref<HTMLDivElement>();
const ready = ref(false);
const failed = ref(false);

function select(preset: AvatarPreset) {
  selected.value = preset;
  if (preview.value) drawPreset(preview.value, sheet, preset);
}

onMounted(async () => {
  sheet.src = sheetUrl;
  try {
    await sheet.decode();
    if (!grid.value) return;
    grid.value.querySelectorAll('canvas').forEach((canvas, i) => {
      drawPreset(canvas, sheet, avatarPresets[i]!);
    });
    select(selected.value);
    ready.value = true;
  } catch {
    failed.value = true;
  }
});
</script>

<template>
  <RModal open title="选择内置头像" size="sm" :closable="!busy" @close="emit('close')">
    <p v-if="failed" role="alert">头像加载失败，请关闭后重试。</p>
    <div v-else class="presets">
      <canvas ref="preview" width="256" height="256" :aria-label="selected.name" />
      <span aria-live="polite">{{ ready ? selected.name : '加载中…' }}</span>
      <div ref="grid" class="choices">
        <button
          v-for="preset in avatarPresets"
          :key="preset.name"
          type="button"
          :disabled="!ready || busy"
          :aria-label="preset.name"
          :aria-pressed="selected.name === preset.name"
          @click="select(preset)"
        >
          <canvas width="160" height="160" />
        </button>
      </div>
      <span v-if="error" class="form-error" role="alert">{{ error }}</span>
    </div>
    <template #footer>
      <RButton :disabled="busy" @click="emit('close')">取消</RButton>
      <RButton variant="primary" :disabled="!ready || busy" @click="emit('save', sheet, selected)">
        {{ busy ? '保存中…' : '保存头像' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.presets {
  display: grid;
  justify-items: center;
  gap: 10px;
}
canvas {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 50%;
}
.presets > canvas {
  width: 96px;
}
.choices {
  display: grid;
  width: min(100%, 344px);
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  padding: 6px;
}
.choices button {
  border: none;
  padding: 0;
  background: transparent;
  border-radius: 50%;
  cursor: pointer;
}
.choices button[aria-pressed='true'] {
  box-shadow: 0 0 0 2px var(--bg-subtle), 0 0 0 5px var(--accent);
}
.choices button:focus-visible {
  outline: 2px dashed var(--ink);
  outline-offset: 5px;
}
</style>
