<script setup lang="ts">
import type { SourceIconItem } from '@rinova/shared';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';
import RTag from '../base/RTag.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = defineProps<{
  open: boolean;
  icon: SourceIconItem | null;
  inCart: boolean;
}>();

const emit = defineEmits<{
  close: [];
  toggle: [icon: SourceIconItem];
}>();

function toggle(): void {
  if (props.icon) {
    emit('toggle', props.icon);
  }
}
</script>

<template>
  <RModal
    :open="open"
    :title="icon ? icon.displayName || icon.iconName || icon.iconKey : '图标预览'"
    size="lg"
    @close="emit('close')"
  >
    <template v-if="icon">
      <div class="preview-layout">
        <div class="preview-stage">
          <SvgGlyph :svg="icon.svg" preserve-color />
        </div>
        <div class="preview-meta">
          <div class="preview-title-line">
            <strong class="preview-name">{{ icon.displayName || icon.iconName }}</strong>
            <RTag :variant="icon.local ? 'mint' : 'blue'">
              {{ icon.local ? '本地副本' : '在线来源' }}
            </RTag>
          </div>
          <span class="mono preview-key">{{ icon.iconKey }}</span>
          <dl class="meta-list">
            <div class="meta-row">
              <dt>来源</dt>
              <dd>{{ icon.sourceName }}</dd>
            </div>
            <div v-if="icon.collectionName" class="meta-row">
              <dt>图标集</dt>
              <dd>{{ icon.collectionName }}</dd>
            </div>
            <div class="meta-row">
              <dt>原始标识</dt>
              <dd class="mono">{{ icon.originalId }}</dd>
            </div>
            <div v-if="icon.author" class="meta-row">
              <dt>作者</dt>
              <dd>{{ icon.author }}</dd>
            </div>
            <div class="meta-row">
              <dt>许可</dt>
              <dd>
                <a
                  v-if="icon.licenseUrl"
                  class="meta-link"
                  :href="icon.licenseUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ icon.license || icon.licenseUrl }}
                </a>
                <span v-else>{{ icon.license || '未声明' }}</span>
              </dd>
            </div>
            <div v-if="icon.sourceUrl" class="meta-row">
              <dt>来源页面</dt>
              <dd>
                <a
                  class="meta-link"
                  :href="icon.sourceUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ icon.sourceUrl }}
                </a>
              </dd>
            </div>
            <div class="meta-row">
              <dt>来源编号</dt>
              <dd class="mono">{{ icon.sourceCode }}</dd>
            </div>
          </dl>
        </div>
      </div>
    </template>
    <template #footer>
      <RButton @click="emit('close')">关闭</RButton>
      <RButton v-if="icon" :variant="inCart ? 'default' : 'primary'" @click="toggle">
        {{ inCart ? '从购物车移除' : '加入购物车' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.preview-layout {
  display: grid;
  grid-template-columns: minmax(180px, 240px) 1fr;
  gap: 20px;
}

.preview-stage {
  aspect-ratio: 1 / 1;
  border: 1px solid var(--line);
  background-color: var(--bg-2);
  background-image:
    linear-gradient(var(--line) 1px, transparent 1px),
    linear-gradient(90deg, var(--line) 1px, transparent 1px);
  background-size: 24px 24px;
  padding: 36px;
  display: grid;
  place-items: center;
}

.preview-meta {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.preview-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.preview-name {
  font-size: 18px;
  letter-spacing: -0.02em;
}

.preview-key {
  font-size: 11.5px;
  color: var(--ink-3);
  word-break: break-all;
}

.meta-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
  margin-top: 8px;
}

.meta-row {
  display: grid;
  grid-template-columns: 76px 1fr;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
  font-size: 12.5px;
}

.meta-row dt {
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--ink-3);
  text-transform: uppercase;
  padding-top: 1px;
}

.meta-row dd {
  min-width: 0;
  word-break: break-word;
}

.meta-link {
  color: var(--klein);
  text-decoration: underline;
  text-underline-offset: 2px;
}

@media (max-width: 620px) {
  .preview-layout {
    grid-template-columns: 1fr;
  }
}
</style>
