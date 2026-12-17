<script setup lang="ts">
import type { ProjectSummary, SourceIconItem } from '@rinova/shared';
import { computed } from 'vue';
import { useSourceCartStore } from '../../stores/source-cart';
import { groupIconsBySource, iconResultKey } from '../../utils/sources';
import RButton from '../base/RButton.vue';
import RDrawer from '../base/RDrawer.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    projects: ProjectSummary[];
    targetProjectId: string;
    starting?: boolean;
  }>(),
  { starting: false },
);

const emit = defineEmits<{
  close: [];
  'update:targetProjectId': [value: string];
  'start-import': [];
}>();

const cart = useSourceCartStore();

const groups = computed(() => groupIconsBySource(cart.items));

function removeItem(icon: SourceIconItem): void {
  cart.removeByKey(iconResultKey(icon));
}

function onTargetChange(event: Event): void {
  emit('update:targetProjectId', (event.target as HTMLSelectElement).value);
}
</script>

<template>
  <RDrawer :open="open" title="跨库购物车" @close="emit('close')">
    <div class="cart-summary">
      <span class="mono mast-index">已选 {{ cart.count }} 枚图标</span>
      <RButton size="sm" :disabled="cart.count === 0" @click="cart.clear()">清空</RButton>
    </div>

    <div v-if="cart.count === 0" class="cart-empty">
      <div class="mono mast-index">CART EMPTY</div>
      <p class="field-hint">
        在搜索结果中勾选图标即可加入购物车；切换来源筛选或重新搜索时，已选图标会保留。
      </p>
    </div>

    <template v-else>
      <div class="cart-target">
        <label class="field-label" for="cart-target-project">导入目标项目</label>
        <select
          id="cart-target-project"
          class="select"
          :value="targetProjectId"
          :disabled="starting"
          @change="onTargetChange"
        >
          <option value="">请选择未归档项目</option>
          <option v-for="project in projects" :key="project.id" :value="project.id">
            {{ project.name }}（{{ project.slug }}）
          </option>
        </select>
        <span v-if="!targetProjectId" class="field-hint">导入前需选定一个目标项目。</span>
      </div>

      <div v-for="group in groups" :key="group.sourceId" class="cart-group">
        <div class="cart-group-head">
          <span class="cart-source-name">{{ group.sourceName }}</span>
          <span class="mono mast-index">{{ group.icons.length }} 枚</span>
        </div>
        <ul class="cart-list">
          <li v-for="icon in group.icons" :key="iconResultKey(icon)" class="cart-item">
            <span class="cart-thumb">
              <SvgGlyph :svg="icon.svg" preserve-color />
            </span>
            <span class="cart-item-text">
              <span class="cart-item-name">{{ icon.displayName || icon.iconName }}</span>
              <span class="mono mast-index">{{ icon.iconKey }}</span>
            </span>
            <button
              class="btn btn-sm"
              type="button"
              :disabled="starting"
              @click="removeItem(icon)"
            >
              移除
            </button>
          </li>
        </ul>
      </div>

      <p class="field-hint cart-note">
        开始导入后会先获取完整 SVG 与来源许可信息，并复用项目导入校验处理英文标识冲突、相同图形与历史标识。
      </p>
    </template>

    <template #footer>
      <RButton :disabled="starting" @click="emit('close')">继续浏览</RButton>
      <RButton
        variant="primary"
        :disabled="starting || cart.count === 0 || !targetProjectId"
        @click="emit('start-import')"
      >
        {{ starting ? 'LOADING...' : '导入到目标项目' }}
      </RButton>
    </template>
  </RDrawer>
</template>

<style scoped>
.cart-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.cart-empty {
  border: 1px dashed var(--line);
  padding: 24px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cart-target {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cart-group {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
}

.cart-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  background: var(--bg-2);
  border-bottom: 1px solid var(--line);
}

.cart-source-name {
  font-weight: 600;
  font-size: 12.5px;
}

.cart-list {
  display: flex;
  flex-direction: column;
}

.cart-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
}

.cart-item:last-child {
  border-bottom: none;
}

.cart-thumb {
  width: 30px;
  height: 30px;
  padding: 5px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  flex-shrink: 0;
}

.cart-item-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.cart-item-name {
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cart-note {
  line-height: 1.6;
}
</style>
