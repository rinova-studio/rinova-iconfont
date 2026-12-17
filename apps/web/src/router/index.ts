import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import AppLayout from '../components/layout/AppLayout.vue';
import AdminView from '../views/AdminView.vue';
import LoginView from '../views/LoginView.vue';
import PlaceholderView from '../views/PlaceholderView.vue';
import ProfileView from '../views/ProfileView.vue';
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
        name: 'specimen',
        component: PlaceholderView,
        props: {
          kicker: 'SPECIMEN WORKBENCH',
          title: '字形标本',
          message: '项目工作台将在下一开发任务（T1-08）中开放。',
        },
      },
      {
        path: 'projects',
        name: 'projects',
        component: PlaceholderView,
        props: {
          kicker: 'SHARED PROJECTS',
          title: '共享项目索引',
          message: '共享项目索引与字形标本工作台将在下一开发任务（T1-08）中开放。',
        },
      },
      {
        path: 'library',
        name: 'library',
        component: PlaceholderView,
        props: {
          kicker: 'MULTI-SOURCE LIBRARY',
          title: '多来源图标库',
          message: '多来源图标库将在 M4 阶段开放。',
        },
      },
      {
        path: 'versions',
        name: 'versions',
        component: PlaceholderView,
        props: {
          kicker: 'RELEASE HISTORY',
          title: '版本交付',
          message: '版本交付历史将在项目工作台与 M3 阶段逐步开放。',
        },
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
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/',
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  await auth.bootstrap();

  if (auth.initialized === false) {
    return to.name === 'setup' ? true : { name: 'setup' };
  }

  if (to.meta.publicAuth) {
    if (to.name === 'setup') {
      return { name: 'login' };
    }
    if (to.name === 'login' && auth.user) {
      return { path: '/' };
    }
    return true;
  }

  if (to.matched.some((record) => record.meta.requiresAuth) && !auth.user) {
    const query = to.fullPath && to.fullPath !== '/' ? { redirect: to.fullPath } : undefined;
    return { name: 'login', query };
  }

  if (to.matched.some((record) => record.meta.requiresAdmin) && auth.user?.role !== 'admin') {
    return { path: '/' };
  }

  return true;
});
