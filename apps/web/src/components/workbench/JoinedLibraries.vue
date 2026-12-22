<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { IconSourceItem } from '@rinova/shared';
import { sourcesApi } from '../../api/sources';
import { useAuthStore } from '../../stores/auth';
import { formatErrorMessage } from '../../utils/error-messages';

const emit = defineEmits<{ changed: [sources: IconSourceItem[]]; busy: [value: boolean] }>();
const auth = useAuthStore();
const items = ref<IconSourceItem[]>([]);
const loading = ref(false);
const changing = ref('');
const error = ref('');
const notice = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const result = auth.isAdmin ? await sourcesApi.adminList() : await sourcesApi.listMine();
    items.value = result.sources;
  } catch (e) {
    error.value = formatErrorMessage(e, '读取图标库失败');
  } finally {
    loading.value = false;
  }
}
onMounted(load);

async function toggle(item: IconSourceItem) {
  if (!auth.isAdmin || changing.value) return;
  changing.value = item.id;
  emit('busy', true);
  notice.value = error.value = '';
  try {
    const { source } = await sourcesApi.adminUpdateSource(item.id, { enabled: !item.enabled });
    items.value = items.value.map(row => row.id === source.id ? source : row);
    emit('changed', items.value.filter(row => row.enabled));
    notice.value = `已${source.enabled ? '启用' : '停用'}「${source.name}」`;
  } catch (e) {
    error.value = formatErrorMessage(e, '更新图标库失败');
  } finally {
    changing.value = '';
    emit('busy', false);
  }
}
</script>

<template>
  <section aria-label="管理图标库" class="joined">
    <p>{{ auth.isAdmin ? '启用状态对整个团队生效。停用会取消团队默认选择，保留图库数据和已导入的图标。' : '仅展示已启用的图标库。请联系管理员更改团队启用状态。' }}</p>
    <p v-if="error" role="alert">{{ error }} <button class="btn" @click="load">刷新</button></p>
    <p v-else role="status">{{ loading ? '正在加载…' : notice || (!items.length ? '暂无可用图标库' : '') }}</p>
    <div v-for="item in items" :key="item.id" class="source-row">
      <strong>{{ item.name }} <small>{{ item.code }}</small></strong>
      <span>{{ item.enabled ? '已启用' : '已停用' }}</span>
      <button v-if="auth.isAdmin" class="btn" :disabled="loading || !!changing"
        :aria-label="(item.enabled ? '停用' : '启用') + item.name" @click="toggle(item)">
        {{ changing === item.id ? '更新中…' : item.enabled ? '停用' : '启用' }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.joined { flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--line); padding: 16px; }
.source-row { display: flex; align-items: center; gap: 16px; padding-block: 12px; border-bottom: 1px solid var(--line); }
strong { flex: 1; min-width: 0; overflow-wrap: anywhere; }
small, p { color: var(--ink-2); font-weight: normal; }
p:not(:empty) { margin-bottom: 12px; }
</style>
