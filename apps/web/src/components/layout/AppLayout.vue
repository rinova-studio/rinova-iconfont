<script setup lang="ts">
import { onMounted, watch } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';
import RButton from '../base/RButton.vue';
import Masthead from './Masthead.vue';

const auth = useAuthStore();
const runtime = useRuntimeStore();

function reloadPage(): void {
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

onMounted(() => {
  void runtime.refreshOfflineStatus();
});

watch(
  () => auth.user?.id,
  (id, previous) => {
    if (id && id !== previous) {
      void runtime.refreshOfflineStatus();
    } else if (!id) {
      runtime.setOffline(false);
    }
  },
);
</script>

<template>
  <div class="app-layout">
    <Masthead />
    <div
      v-if="runtime.maintenance"
      class="runtime-banner maintenance-banner"
      role="alert"
      data-testid="maintenance-banner"
    >
      <span class="runtime-banner-text">站点正在恢复备份，部分请求暂不可用</span>
      <RButton size="sm" @click="reloadPage">刷新重试</RButton>
    </div>
    <div
      v-else-if="runtime.offlineMode"
      class="runtime-banner banner-warn"
      role="status"
      data-testid="offline-banner"
    >
      <span class="runtime-banner-text">
        内网离线模式：本地 SVG 上传、中文词典转标识、已缓存外部图标库、字体编译发布与历史 ZIP 下载均正常可用；未缓存的外部在线库已自动隐藏。
      </span>
    </div>
    <main class="app-main">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.app-layout {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.app-main {
  flex: 1;
}

.runtime-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 9px 28px;
  font-size: 12px;
  color: var(--ink);
  border-bottom: 1px solid var(--line);
}

.runtime-banner-text {
  line-height: 1.5;
}

.maintenance-banner {
  background: var(--danger-soft);
  border-left: 4px solid var(--danger);
  color: var(--danger);
}

@media (max-width: 640px) {
  .runtime-banner {
    padding: 9px 16px;
  }
}
</style>
