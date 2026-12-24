<script setup lang="ts">
import {
  PopoverAnchor,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
} from 'reka-ui';
import { computed, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import {
  CALENDAR_WEEKDAYS_ZH,
  buildCalendarMonthGrid,
  formatLocalTodayIso,
  formatMonthHeading,
  normalizeDateInputText,
  parseIsoDateParts,
  shiftCalendarMonth,
} from './date-input';

defineOptions({
  inheritAttrs: false,
});

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    placeholder?: string;
    ariaLabel?: string;
    disabled?: boolean;
    invalid?: boolean;
    id?: string;
  }>(),
  {
    modelValue: '',
    placeholder: 'YYYY-MM-DD',
    ariaLabel: '日期',
    disabled: false,
    invalid: false,
    id: undefined,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  change: [value: string];
}>();

const open = ref(false);
const inputRef = ref<HTMLInputElement | null>(null);
const textValue = ref(props.modelValue);
let lastCommitted = props.modelValue;

const todayIso = computed(() => formatLocalTodayIso());
const viewYear = ref(new Date().getFullYear());
const viewMonth = ref(new Date().getMonth() + 1);

function syncViewMonthFromValue(value: string): void {
  const parts = parseIsoDateParts(value);
  if (parts) {
    viewYear.value = parts.year;
    viewMonth.value = parts.month;
  } else {
    const now = new Date();
    viewYear.value = now.getFullYear();
    viewMonth.value = now.getMonth() + 1;
  }
}

watch(
  () => props.modelValue,
  (next) => {
    textValue.value = next;
    lastCommitted = next;
    if (open.value) {
      syncViewMonthFromValue(next);
    }
  },
);

watch(open, (isOpen) => {
  if (isOpen) {
    syncViewMonthFromValue(textValue.value);
  }
});

const monthHeading = computed(() => formatMonthHeading(viewYear.value, viewMonth.value));
const gridCells = computed(() =>
  buildCalendarMonthGrid(viewYear.value, viewMonth.value, todayIso.value),
);
const selectedIso = computed(() => {
  const normalized = normalizeDateInputText(textValue.value);
  return normalized && normalized.length === 10 ? normalized : '';
});

function emitChangeIfNeeded(value: string): void {
  if (value === lastCommitted) {
    return;
  }
  lastCommitted = value;
  emit('change', value);
}

function onRawInput(event: Event): void {
  const raw = (event.target as HTMLInputElement).value;
  textValue.value = raw;
  emit('update:modelValue', raw);
  if (raw.trim() === '') {
    emitChangeIfNeeded('');
    return;
  }
  if (parseIsoDateParts(raw)) {
    emitChangeIfNeeded(raw.trim());
  }
}

function commitTextValue(): void {
  const normalized = normalizeDateInputText(textValue.value);
  const resolved = normalized !== null ? normalized : textValue.value;
  textValue.value = resolved;
  emit('update:modelValue', resolved);
  emitChangeIfNeeded(resolved);
}

function selectIsoDate(iso: string): void {
  textValue.value = iso;
  emit('update:modelValue', iso);
  emitChangeIfNeeded(iso);
  open.value = false;
  inputRef.value?.focus({ preventScroll: true });
}

function clearValue(): void {
  textValue.value = '';
  emit('update:modelValue', '');
  emitChangeIfNeeded('');
  open.value = false;
  inputRef.value?.focus({ preventScroll: true });
}

function toggleCalendar(): void {
  if (props.disabled) {
    return;
  }
  open.value = !open.value;
}

function shiftMonth(delta: number): void {
  const next = shiftCalendarMonth(viewYear.value, viewMonth.value, delta);
  viewYear.value = next.year;
  viewMonth.value = next.month;
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverAnchor as-child>
      <div
        class="r-date-field"
        :class="{ 'has-error': invalid, 'is-disabled': disabled, 'is-open': open }"
      >
        <input
          :id="id"
          ref="inputRef"
          v-bind="$attrs"
          :value="textValue"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          spellcheck="false"
          maxlength="10"
          class="r-date-input mono"
          :placeholder="placeholder"
          :aria-label="ariaLabel"
          :aria-invalid="invalid || undefined"
          :disabled="disabled"
          @input="onRawInput"
          @blur="commitTextValue"
          @keydown.enter="commitTextValue"
        />
        <button
          v-if="textValue && !disabled"
          type="button"
          class="r-date-icon-btn"
          :aria-label="`清空${ariaLabel}`"
          @click="clearValue"
        >
          <AppIcon name="close" :size="12" />
        </button>
        <button
          type="button"
          class="r-date-icon-btn"
          :disabled="disabled"
          :aria-label="`选择${ariaLabel}`"
          :aria-expanded="open"
          aria-haspopup="dialog"
          @click="toggleCalendar"
        >
          <AppIcon name="calendar" :size="14" />
        </button>
      </div>
    </PopoverAnchor>

    <PopoverPortal>
      <PopoverContent
        class="r-date-popover"
        side="bottom"
        align="start"
        :side-offset="4"
        :collision-padding="8"
        role="dialog"
        :aria-label="`选择${ariaLabel}`"
      >
        <div class="r-cal-head">
          <div class="r-cal-nav-group">
            <button
              type="button"
              class="r-cal-nav-btn"
              aria-label="上一年"
              title="上一年"
              @click="shiftMonth(-12)"
            >
              «
            </button>
            <button
              type="button"
              class="r-cal-nav-btn"
              aria-label="上个月"
              title="上个月"
              @click="shiftMonth(-1)"
            >
              <AppIcon name="chevron-left" :size="14" />
            </button>
          </div>
          <span class="r-cal-title mono">{{ monthHeading }}</span>
          <div class="r-cal-nav-group">
            <button
              type="button"
              class="r-cal-nav-btn"
              aria-label="下个月"
              title="下个月"
              @click="shiftMonth(1)"
            >
              <AppIcon name="chevron-right" :size="14" />
            </button>
            <button
              type="button"
              class="r-cal-nav-btn"
              aria-label="下一年"
              title="下一年"
              @click="shiftMonth(12)"
            >
              »
            </button>
          </div>
        </div>

        <div class="r-cal-weekdays" aria-hidden="true">
          <span v-for="weekday in CALENDAR_WEEKDAYS_ZH" :key="weekday">{{ weekday }}</span>
        </div>

        <div class="r-cal-grid" role="grid" :aria-label="monthHeading">
          <button
            v-for="cell in gridCells"
            :key="cell.iso"
            type="button"
            class="r-cal-day mono"
            :class="{
              'is-outside': !cell.inCurrentMonth,
              'is-today': cell.isToday,
              'is-selected': cell.iso === selectedIso,
            }"
            :aria-label="cell.iso"
            :aria-pressed="cell.iso === selectedIso"
            @click="selectIsoDate(cell.iso)"
          >
            {{ cell.day }}
          </button>
        </div>

        <div class="r-cal-foot">
          <button type="button" class="r-cal-foot-btn" @click="selectIsoDate(todayIso)">
            今天
          </button>
          <button type="button" class="r-cal-foot-btn" @click="clearValue">
            清空
          </button>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
.r-date-field {
  height: var(--ctrl-h);
  min-height: var(--ctrl-h);
  width: 162px;
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 0 4px 0 10px;
  gap: 2px;
  transition: border-color 0.12s var(--ease);
}

.r-date-field:hover:not(.is-disabled) {
  border-color: var(--line-strong);
}

.r-date-field:focus-within,
.r-date-field.is-open {
  border-color: var(--accent);
}

.r-date-field.has-error {
  border-color: var(--danger);
}

.r-date-field.is-disabled {
  background: var(--bg-subtle);
  opacity: 0.6;
}

.r-date-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
  padding: 0;
}

.r-date-input::placeholder {
  color: var(--ink-3);
}

.r-date-icon-btn {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-2);
}

.r-date-icon-btn:hover:not(:disabled) {
  color: var(--accent);
  background: var(--soft);
}

.r-date-icon-btn:disabled {
  cursor: not-allowed;
}

@media (max-width: 860px) {
  .r-date-input {
    font-size: 16px;
  }
}
</style>

<style>
.r-date-popover {
  z-index: 120;
  width: 256px;
  background: var(--bg);
  border: 1px solid var(--line-strong);
  box-shadow: 0 12px 28px rgba(var(--shadow-rgb), 0.14);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.r-cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--line);
}

.r-cal-nav-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.r-cal-nav-btn {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-2);
  font-size: 13px;
}

.r-cal-nav-btn:hover {
  background: var(--soft);
  color: var(--accent);
}

.r-cal-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
}

.r-cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  text-align: center;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-3);
}

.r-cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}

.r-cal-day {
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--ink);
  border: 1px solid transparent;
}

.r-cal-day:hover {
  background: var(--soft);
  color: var(--accent);
}

.r-cal-day.is-outside {
  color: var(--ink-3);
}

.r-cal-day.is-today {
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.r-cal-day.is-selected {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--button);
  font-weight: 600;
}

.r-cal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 6px;
  border-top: 1px solid var(--line);
}

.r-cal-foot-btn {
  height: 28px;
  padding: 0 8px;
  font-size: 12px;
  color: var(--accent);
  font-weight: 600;
}

.r-cal-foot-btn:hover {
  background: var(--soft);
}
</style>
