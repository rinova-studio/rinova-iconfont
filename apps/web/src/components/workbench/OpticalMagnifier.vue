<script setup lang="ts">
import SvgGlyph from '../SvgGlyph.vue';

export interface MagnifierTarget {
  name: string;
  code: string;
  meta: string;
  svg: string;
  preserveColor?: boolean;
}

withDefaults(
  defineProps<{
    target: MagnifierTarget | null;
    placeholderText?: string;
  }>(),
  {
    placeholderText: '悬停下方任意图标实时放大检视',
  },
);
</script>

<template>
  <aside class="magnifier" aria-label="实时光学放大镜">
    <div v-if="target" class="mag-top">
      <div class="mag-stage">
        <div class="mag-glyph">
          <SvgGlyph :svg="target.svg" :preserve-color="Boolean(target.preserveColor)" />
        </div>
      </div>
      <div class="mag-meta">
        <div class="mag-kicker mono">OPTICAL INSPECTOR · 24×24</div>
        <div class="mag-name">{{ target.name }}</div>
        <div class="mag-code mono">{{ target.code }}</div>
        <div class="mag-sub mono">{{ target.meta }}</div>
      </div>
    </div>
    <div v-else class="mag-empty">
      <span class="mono">{{ placeholderText }}</span>
    </div>

    <div v-if="target" class="mag-sizes">
      <div v-for="size in [16, 20, 24, 32]" :key="size" class="mag-size-item">
        <span class="mag-size-box" :style="{ width: `${size}px`, height: `${size}px` }">
          <SvgGlyph :svg="target.svg" :preserve-color="Boolean(target.preserveColor)" />
        </span>
        <span class="mono mag-size-label">{{ size }}px</span>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.magnifier {
  background: var(--bg-vellum);
  border: 1px solid var(--line);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  min-height: 146px;
}

.mag-top {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}

.mag-stage {
  width: 84px;
  height: 84px;
  flex-shrink: 0;
  background-color: var(--bg);
  background-image:
    linear-gradient(to right, rgba(var(--accent-rgb), 0.1) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(var(--accent-rgb), 0.1) 1px, transparent 1px);
  background-size: 21px 21px;
  border: 1px solid var(--line-strong);
  display: grid;
  place-items: center;
  position: relative;
}

.mag-stage::before {
  content: '';
  position: absolute;
  inset: 10px;
  border: 1px dashed rgba(var(--accent-rgb), 0.28);
  pointer-events: none;
}

.mag-glyph {
  width: 50px;
  height: 50px;
  color: var(--ink);
}

.mag-meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.mag-kicker {
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: var(--accent);
  font-weight: 700;
}

.mag-name {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mag-code {
  font-size: 11.5px;
  color: var(--code-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mag-sub {
  font-size: 11px;
  color: var(--ink-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mag-sizes {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  border-top: 1px solid var(--line);
  padding-top: 10px;
  gap: 8px;
}

.mag-size-item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.mag-size-box {
  display: inline-flex;
  color: var(--ink);
  flex-shrink: 0;
}

.mag-size-label {
  font-size: 10px;
  color: var(--ink-3);
}

.mag-empty {
  flex: 1;
  display: grid;
  place-items: center;
  color: var(--ink-3);
  font-size: 11.5px;
  text-align: center;
}
</style>
