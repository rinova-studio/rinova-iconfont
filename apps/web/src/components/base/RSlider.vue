<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui';
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue: number;
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    disabled?: boolean;
    ariaLabel?: string;
    showReadout?: boolean;
    width?: string;
  }>(),
  {
    min: 0,
    max: 100,
    step: 1,
    unit: '',
    disabled: false,
    ariaLabel: undefined,
    showReadout: false,
    width: undefined,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: number];
}>();

const sliderModel = computed({
  get: () => [props.modelValue],
  set: (values: number[]) => {
    const next = values[0];
    if (typeof next === 'number' && !Number.isNaN(next)) {
      emit('update:modelValue', next);
    }
  },
});
</script>

<template>
  <div class="r-slider-wrap" :class="{ disabled }">
    <SliderRoot
      v-model="sliderModel"
      :min="min"
      :max="max"
      :step="step"
      :disabled="disabled"
      :aria-label="ariaLabel"
      class="r-slider-root"
      :style="width ? { width } : undefined"
    >
      <SliderTrack class="r-slider-track">
        <SliderRange class="r-slider-range" />
      </SliderTrack>
      <SliderThumb class="r-slider-thumb" :aria-label="ariaLabel" />
    </SliderRoot>
    <span v-if="showReadout" class="r-slider-readout mono">
      {{ modelValue }}{{ unit }}
    </span>
  </div>
</template>

<style scoped>
.r-slider-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.r-slider-wrap.disabled {
  opacity: 0.42;
}

.r-slider-root {
  position: relative;
  display: flex;
  align-items: center;
  user-select: none;
  touch-action: none;
  height: 18px;
  min-width: 72px;
  flex: 1;
  cursor: pointer;
}

.r-slider-root[data-disabled] {
  cursor: not-allowed;
}

.r-slider-track {
  position: relative;
  flex-grow: 1;
  height: 4px;
  background: var(--bg-well);
  border: 1px solid var(--line);
  border-radius: 0;
}

.r-slider-range {
  position: absolute;
  height: 100%;
  background: var(--accent);
  border-radius: 0;
}

.r-slider-thumb {
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 0;
  background: var(--bg);
  border: 2px solid var(--accent);
  cursor: grab;
  transition: transform 0.12s var(--ease), background 0.12s var(--ease);
}

.r-slider-thumb:hover,
.r-slider-thumb:focus-visible {
  background: var(--accent);
  transform: scale(1.15);
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.r-slider-readout {
  min-width: 44px;
  text-align: right;
  font-size: 11.5px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
