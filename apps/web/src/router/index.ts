import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import AppLayout from '../components/layout/AppLayout.vue';
import AdminView from '../views/AdminView.vue';
import LoginView from '../views/LoginView.vue';
import PlaceholderView from '../views/PlaceholderView.vue';
import ProjectWorkbenchView from '../views/ProjectWorkbenchView.vue';
import ProjectsView from '../views/ProjectsView.vue';
import ProfileView from '../views/ProfileView.vue';
import SetupView from '../views/SetupView.vue';
import VersionsView from '../views/VersionsView.vue';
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
        redirect: '/projects',
      },
      {
        path: 'projects',
        name: 'projects',
        component: ProjectsView,
      },
      {
        path: 'projects/:projectId',
        name: 'project',
        component: ProjectWorkbenchView,
      },
      {
        path: 'projects/:projectId/versions',
        name: 'project-versions',
        component: VersionsView,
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
        component: VersionsView,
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
