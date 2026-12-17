<script setup lang="ts">
import {
  ICON_CHANGE_CATEGORIES,
  RELEASE_CHANGE_CATEGORY_LABELS,
  type InvalidReferenceItem,
  type ReleaseChangeItem,
  type ReleaseConfigChangeItem,
  type ReleaseIconChangeCategory,
} from '@rinova/shared';
import { computed } from 'vue';
import {
  describeChangeItem,
  formatConfigChangeValue,
  formatIconRefs,
  formatModifier,
  getBreakingTypeLabel,
} from '../../utils/release';
import RTag from '../base/RTag.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = withDefaults(
  defineProps<{
    changes: ReleaseChangeItem[];
    configChanges?: ReleaseConfigChangeItem[];
    breakingChanges?: InvalidReferenceItem[];
    showBreaking?: boolean;
  }>(),
  { configChanges: () => [], breakingChanges: () => [], showBreaking: false },
);

const grouped = computed(() => {
  const map = new Map<ReleaseIconChangeCategory, ReleaseChangeItem[]>();
  for (const category of ICON_CHANGE_CATEGORIES) {
    const items = props.changes.filter((change) => change.category === category);
    if (items.length > 0) {
      map.set(category, items);
    }
  }
  return map;
});

const isEmpty = computed(
  () =>
    props.changes.length === 0 &&
    props.configChanges.length === 0 &&
    !(props.showBreaking && props.breakingChanges.length > 0),
);

function categoryLabel(category: ReleaseIconChangeCategory): string {
  return RELEASE_CHANGE_CATEGORY_LABELS[category];
}

function categoryVariant(
  category: ReleaseIconChangeCategory,
): 'default' | 'blue' | 'mint' | 'warn' | 'danger' {
  switch (category) {
    case 'added':
      return 'mint';
    case 'replaced':
    case 'transformed':
      return 'blue';
    case 'renamed':
    case 'mode_changed':
      return 'warn';
    case 'deleted':
      return 'danger';
    default:
      return 'default';
  }
}

function shouldShowPreview(change: ReleaseChangeItem): boolean {
  return (
    change.category === 'added' ||
    change.category === 'replaced' ||
    change.category === 'transformed' ||
    change.category === 'mode_changed' ||
    change.category === 'deleted'
  );
}

function breakingSubject(item: InvalidReferenceItem): string {
  if (item.displayName && item.slug) {
    return `${item.displayName}（${item.slug}）`;
  }
  if (item.slug) {
    return item.slug;
  }
  if (item.displayName) {
    return item.displayName;
  }
  if (item.type === 'font_config_changed') {
    return '项目字体图标引用规则';
  }
  return '引用变更';
}

function changeKey(change: ReleaseChangeItem, index: number): string {
  return `${change.category}-${change.iconId ?? change.slug}-${change.oldSlug ?? ''}-${index}`;
}
</script>

<template>
  <div class="changes-panel">
    <section
      v-for="[category, items] in grouped"
      :key="category"
      class="change-section"
    >
      <div class="section-head mono">
        <span>{{ categoryLabel(category) }}</span>
        <span>{{ items.length }} 项</span>
      </div>
      <div class="change-list">
        <article
          v-for="(change, index) in items"
          :key="changeKey(change, index)"
          class="change-row"
        >
          <div class="change-title-row">
            <RTag :variant="categoryVariant(category)">{{ describeChangeItem(change).categoryLabel }}</RTag>
            <span class="change-subject">{{ describeChangeItem(change).subject }}</span>
            <span class="change-meta mono">{{ formatModifier(change.modifiedByName, change.modifiedAt) }}</span>
          </div>
          <p class="change-detail">{{ describeChangeItem(change).detail }}</p>
          <div
            v-if="formatIconRefs(change).oldRef || formatIconRefs(change).newRef"
            class="ref-line mono"
          >
            <span v-if="formatIconRefs(change).oldRef" class="ref-old">
              原引用：{{ formatIconRefs(change).oldRef }}
            </span>
            <span v-if="formatIconRefs(change).newRef" class="ref-new">
              新引用：{{ formatIconRefs(change).newRef }}
            </span>
          </div>
          <div v-if="shouldShowPreview(change) && (change.beforeSvg || change.afterSvg)" class="glyph-pair">
            <div v-if="change.beforeSvg" class="glyph-box">
              <span class="glyph-label mono">原图形</span>
              <div class="glyph-stage">
                <SvgGlyph :svg="change.beforeSvg" preserve-color />
              </div>
            </div>
            <div v-if="change.afterSvg" class="glyph-box">
              <span class="glyph-label mono">新图形</span>
              <div class="glyph-stage">
                <SvgGlyph :svg="change.afterSvg" preserve-color />
              </div>
            </div>
          </div>
        </article>
      </div>
    </section>

    <section v-if="configChanges.length > 0" class="change-section">
      <div class="section-head mono">
        <span>配置变更</span>
        <span>{{ configChanges.length }} 项</span>
      </div>
      <div class="change-list">
        <article v-for="change in configChanges" :key="change.field" class="change-row">
          <div class="change-title-row">
            <RTag variant="warn">配置变更</RTag>
            <span class="change-subject">{{ change.label }}</span>
            <span class="change-meta mono">
              {{ formatModifier(change.modifiedByName, change.modifiedAt) }}
            </span>
          </div>
          <p class="change-detail mono config-values">
            {{ formatConfigChangeValue(change.oldValue) }} → {{ formatConfigChangeValue(change.newValue) }}
          </p>
        </article>
      </div>
    </section>

    <section v-if="showBreaking && breakingChanges.length > 0" class="breaking-section">
      <div class="breaking-head mono">
        <span>BREAKING REFERENCES · 失效引用</span>
        <span>{{ breakingChanges.length }} 项</span>
      </div>
      <article
        v-for="(item, index) in breakingChanges"
        :key="`${item.type}-${item.iconId ?? item.slug ?? index}-${index}`"
        class="breaking-row"
      >
        <div class="change-title-row">
          <RTag variant="danger">{{ getBreakingTypeLabel(item.type) }}</RTag>
          <span class="change-subject">{{ breakingSubject(item) }}</span>
        </div>
        <p class="change-detail">{{ item.reason }}</p>
        <p class="change-detail suggestion">建议：{{ item.suggestion }}</p>
        <div class="ref-line mono">
          <span
            v-if="item.oldClassRule || item.oldClassName || item.oldReferenceExample"
            class="ref-old"
            :class="{ invalid: item.oldClassInvalid }"
          >
            原 Class：{{ item.oldClassRule ?? item.oldClassName ?? item.oldReferenceExample }}
          </span>
          <span
            v-if="item.oldUnicodeLabel"
            class="ref-old"
            :class="{ invalid: item.oldUnicodeInvalid }"
          >
            原 Unicode：{{ item.oldUnicodeLabel }}
          </span>
          <span
            v-if="item.newReference || item.newClassRule || item.newClassName"
            class="ref-new"
          >
            新引用：{{ item.newReference ?? item.newClassRule ?? item.newClassName }}
          </span>
          <span
            v-if="item.newUnicodeLabel && item.newUnicodeLabel !== item.oldUnicodeLabel"
            class="ref-new"
          >
            新 Unicode：{{ item.newUnicodeLabel }}
          </span>
        </div>
        <div v-if="item.oldGraphicSvg || item.newGraphicSvg" class="glyph-pair">
          <div v-if="item.oldGraphicSvg" class="glyph-box">
            <span class="glyph-label mono">原图形</span>
            <div class="glyph-stage">
              <SvgGlyph :svg="item.oldGraphicSvg" preserve-color />
            </div>
          </div>
          <div v-if="item.newGraphicSvg" class="glyph-box">
            <span class="glyph-label mono">新图形</span>
            <div class="glyph-stage">
              <SvgGlyph :svg="item.newGraphicSvg" preserve-color />
            </div>
          </div>
        </div>
      </article>
    </section>

    <p v-if="isEmpty" class="field-hint">本次发布没有图标或配置变更。</p>
  </div>
</template>

<style scoped>
.changes-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.change-section {
  border: 1px solid var(--line);
  background: var(--bg-2);
}

.section-head,
.breaking-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
  font-size: 10.5px;
  letter-spacing: 0.04em;
  color: var(--ink-3);
  background: var(--bg);
}

.change-list {
  display: flex;
  flex-direction: column;
}

.change-row {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-bottom: 1px solid var(--line);
}

.change-row:last-child {
  border-bottom: none;
}

.change-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.change-subject {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.change-meta {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--ink-3);
}

.change-detail {
  font-size: 12px;
  color: var(--ink-2);
  line-height: 1.5;
}

.change-detail.suggestion {
  color: var(--ink);
}

.config-values {
  font-size: 11.5px;
}

.ref-line {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 11px;
}

.ref-old {
  color: var(--ink-3);
}

.ref-old.invalid {
  color: var(--danger);
  text-decoration: line-through;
}

.ref-new {
  color: var(--klein);
}

.glyph-pair {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.glyph-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.glyph-label {
  font-size: 10px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.glyph-stage {
  width: 48px;
  height: 48px;
  padding: 6px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
}

.breaking-section {
  border: 1px solid var(--danger);
  border-left-width: 4px;
  background: var(--bg-2);
}

.breaking-head {
  color: var(--danger);
  border-bottom-color: color-mix(in srgb, var(--danger) 35%, transparent);
}

.breaking-row {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-bottom: 1px solid var(--line);
}

.breaking-row:last-child {
  border-bottom: none;
}
</style>
