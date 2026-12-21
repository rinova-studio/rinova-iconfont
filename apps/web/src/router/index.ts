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
let pendingTarget = '/';
export function retryBootstrap() {
  return router.replace(pendingTarget);
}

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  if (!auth.bootstrapped) {
    pendingTarget = to.fullPath;
    await auth.bootstrap();
    if (!auth.bootstrapped) return false;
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
