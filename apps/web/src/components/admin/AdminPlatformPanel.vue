<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { aiApi } from '../../api/ai';
import RSwitch from '../base/RSwitch.vue';

const enabled = ref<boolean>();
const busy = ref(false);
const error = ref('');

async function sync(next?: boolean) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const result = next === undefined ? await aiApi.getStatus() : await aiApi.setDebugEnabled(next);
    enabled.value = result.debugEnabled === true;
  } catch {
    error.value = next === undefined ? '读取平台配置失败' : '保存失败，请刷新核对设置';
  } finally {
    busy.value = false;
  }
}
onMounted(() => sync());
</script>

<template>
  <section class="card-box platform-debug" :aria-busy="busy">
    <div>
      <h3>Debug 模式</h3>
      <p class="field-hint">允许成员在 AI 创作和图标编辑器中手动记录请求内容与模型公开输出。关闭后，新请求不再返回诊断信息。</p>
      <p v-if="error" role="alert">{{ error }} <button type="button" class="btn" @click="sync()">重新读取</button></p>
    </div>
    <RSwitch aria-label="Debug 模式" :model-value="enabled === true" :disabled="busy || enabled === undefined" @change="sync" />
  </section>
</template>

<style scoped>
.platform-debug { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 20px; }
h3 { margin: 0 0 8px; font-size: 15px; }
p { margin: 0; }
</style>
