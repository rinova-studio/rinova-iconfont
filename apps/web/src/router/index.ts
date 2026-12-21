import { shallowRef } from 'vue';
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import AppLayout from '../components/layout/AppLayout.vue';
import AdminView from '../views/AdminView.vue';
import HomeGalleryView from '../views/HomeGalleryView.vue';
import LoginView from '../views/LoginView.vue';
import ProfileView from '../views/ProfileView.vue';
import ProjectUsageView from '../views/ProjectUsageView.vue';
import ProjectWorkbenchView from '../views/ProjectWorkbenchView.vue';
import ProjectsView from '../views/ProjectsView.vue';
import SetupView from '../views/SetupView.vue';
import { useAuthStore } from '../stores/auth';

const routes: RouteRecordRaw[] = [
  {
    path: '/setup',
    name: 'setup',
    component: SetupView,
    meta: { publicAuth: true },
  },
  {
    path: '/login',
    name: 'login',
    component: LoginView,
    meta: { publicAuth: true },
  },
  {
    path: '/',
    component: AppLayout,
    meta: { requiresAuth: true },
    children: [
      {
        path: '',
        redirect: '/home',
      },
      {
        path: 'home',
        name: 'home',
        component: HomeGalleryView,
      },
      {
        path: 'use/:projectId',
        name: 'project-usage',
        component: ProjectUsageView,
      },
      {
        path: 'projects',
        name: 'projects',
        component: ProjectsView,
      },
      {
        path: 'workbench/:projectId',
        name: 'workbench',
        redirect: (to) => `/workbench/${String(to.params.projectId)}/draft`,
      },
      {
        path: 'workbench/:projectId/draft',
        name: 'workbench-draft',
        component: ProjectWorkbenchView,
      },
      {
        path: 'workbench/:projectId/versions',
        name: 'workbench-versions',
        component: ProjectWorkbenchView,
      },
      {
        path: 'workbench/:projectId/settings',
        name: 'workbench-settings',
        component: ProjectWorkbenchView,
      },
      {
        path: 'profile',
        name: 'profile',
        component: ProfileView,
      },
      {
        path: 'admin',
        name: 'admin',
        component: AdminView,
        meta: { requiresAdmin: true },
      },
      /* Legacy route redirects for bookmark compatibility */
      {
        path: 'projects/:projectId',
        redirect: (to) => `/workbench/${String(to.params.projectId)}/draft`,
      },
      {
        path: 'projects/:projectId/versions',
        redirect: (to) => `/workbench/${String(to.params.projectId)}/versions`,
      },
      {
        path: 'library',
        redirect: '/projects',
      },
      {
        path: 'versions',
        redirect: '/projects',
      },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/home',
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});

// 冷启动失败时导航尚未确认，地址和目标只留在浏览器，重试依然走全部守卫。
let pendingTarget = router.options.history.location;
export const pendingRouteName = shallowRef(router.resolve(pendingTarget).name);

export async function reconnect() {
  const auth = useAuthStore();
  if (!auth.bootstrapped) {
    await router.replace(pendingTarget);
    return;
  }

  // 已挂载页面只复核当前身份，不重放导航、编辑操作或生成请求。
  if (!auth.user) return;
  await auth.verifySession();
  const current = router.currentRoute.value;
  if (!auth.user && current.meta.requiresAuth) {
    auth.logRedirect();
    await router.replace({ name: 'login', query: { redirect: current.fullPath } });
  } else if (current.meta.requiresAdmin && !auth.isAdmin) {
    await router.replace('/home');
  }
}

router.beforeEach(async (to, from) => {
  const auth = useAuthStore();
  if (!auth.bootstrapped) {
    pendingTarget = to.fullPath;
    pendingRouteName.value = to.name;
    await auth.bootstrap();
    if (!auth.bootstrapped) return false;
  } else if (
    auth.user && from.meta.requiresAuth && to.meta.requiresAuth && from.path !== to.path &&
    !(from.meta.requiresAdmin && !auth.isAdmin)
  ) {
    // 切页前确认会话。临时不可用时取消本次导航，原组件继续留在原地址。
    await auth.verifySession();
    if (auth.unavailable) return false;
  }

  if (auth.initialized === false) {
    return to.name === 'setup' ? true : { name: 'setup' };
  }

  if (to.meta.publicAuth) {
    if (to.name === 'setup') {
      if (auth.user) return { path: '/home' };
      auth.logRedirect('initialized');
      return { name: 'login' };
    }
    if (to.name === 'login' && auth.user) {
      return { path: '/home' };
    }
    return true;
  }

  if (to.matched.some((record) => record.meta.requiresAuth) && !auth.user) {
    const query = to.fullPath && to.fullPath !== '/' ? { redirect: to.fullPath } : undefined;
    auth.logRedirect();
    return { name: 'login', query };
  }

  if (to.matched.some((record) => record.meta.requiresAdmin) && auth.user?.role !== 'admin') {
    return { path: '/home' };
  }

  return true;
});
