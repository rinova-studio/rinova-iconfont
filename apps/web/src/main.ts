import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import './assets/tokens.css';
import './assets/base.css';
import { setConnectionIssueHandler, setMaintenanceHandler, setUnauthorizedHandler } from './api/client';
import { reconnect, router } from './router';
import { useAuthStore } from './stores/auth';
import { useRuntimeStore } from './stores/runtime';
import { useThemeStore } from './stores/theme';
import { useToastStore } from './stores/toast';
import { installPointerWaveTracker } from './utils/pointer-wave';

const pinia = createPinia();
const app = createApp(App);
app.use(pinia);
app.use(router);

useThemeStore(pinia).init();
installPointerWaveTracker();

setMaintenanceHandler((active) => {
  useRuntimeStore(pinia).setMaintenance(active);
});

setUnauthorizedHandler((reason, trace) => {
  const auth = useAuthStore(pinia);
  if (!auth.user) return;
  auth.clear(reason, trace);
  const current = router.currentRoute.value;
  if (current.name !== 'login' && current.name !== 'setup') {
    auth.logRedirect();
    useToastStore(pinia).show(reason === 'disabled_account' ? '该账号已停用' : '登录状态已失效，请重新登录', 'danger');
    void router.push({
      name: 'login',
      query: current.fullPath && current.fullPath !== '/' ? { redirect: current.fullPath } : undefined,
    });
  }
});

function checkConnection() {
  const auth = useAuthStore(pinia);
  if (auth.user && !auth.checking && !auth.unavailable) void reconnect();
}

setConnectionIssueHandler(checkConnection);
window.addEventListener('offline', checkConnection);

app.mount('#app');
