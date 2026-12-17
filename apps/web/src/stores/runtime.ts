import type { MemberSourcesResponse } from '@rinova/shared';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { sourcesApi } from '../api/sources';

export const useRuntimeStore = defineStore('runtime', () => {
  const offlineMode = ref(false);
  const offlineLoaded = ref(false);
  const maintenance = ref(false);

  function setOffline(active: boolean): void {
    offlineMode.value = active;
    offlineLoaded.value = true;
  }

  function setMaintenance(active: boolean): void {
    maintenance.value = active;
  }

  async function refreshOfflineStatus(): Promise<void> {
    try {
      const response: MemberSourcesResponse = await sourcesApi.listMine();
      offlineMode.value = response.offlineMode === true;
      offlineLoaded.value = true;
    } catch {
      void 0;
    }
  }

  function reset(): void {
    offlineMode.value = false;
    offlineLoaded.value = false;
    maintenance.value = false;
  }

  return {
    offlineMode,
    offlineLoaded,
    maintenance,
    setOffline,
    setMaintenance,
    refreshOfflineStatus,
    reset,
  };
});
