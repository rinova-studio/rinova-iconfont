<script setup lang="ts">
import { computed } from 'vue';
import BrandLogo from '../base/BrandLogo.vue';
import AuthShell from './AuthShell.vue';

// 仅使用固定路由名称选择静态结构，不读取用户、项目、路由参数或持久化页面。
const props = defineProps<{ name?: string | symbol | null; waiting: boolean }>();
const workbench = computed(() => String(props.name).startsWith('workbench'));
const gallery = computed(() => props.name === 'home' || props.name === 'project-usage');
const grid = computed(() => gallery.value || props.name === 'workbench-draft');
const tabs = [
  ['workbench-draft', '图标草稿'],
  ['workbench-versions', '版本管理'],
  ['workbench-settings', '项目设置'],
];
const title = computed(() => {
  switch (props.name) {
    case 'projects': return '项目管理';
    case 'profile': return '个人中心';
    case 'admin': return '平台管理';
    case 'project-usage': return '图标库';
    default: return '项目工作台';
  }
});
</script>

<template>
  <div class="route-shell" :class="{ waiting }" inert aria-hidden="true">
    <AuthShell v-if="name === 'login' || name === 'setup'" :mode="name">
      <h2>{{ name === 'setup' ? '初始化管理员' : '团队成员登录' }}</h2>
      <div v-for="i in name === 'setup' ? 3 : 2" :key="i" class="field"><i /><b /></div>
      <b class="submit" />
    </AuthShell>
    <template v-else>
      <header class="masthead">
        <div class="mast-brand"><BrandLogo /><span class="mast-name">Rinova Iconfont</span></div>
        <div class="mast-nav">
          <a :class="{ active: gallery }">首页</a>
          <a :class="{ active: workbench || name === 'projects' }">项目管理</a>
          <a v-if="name === 'admin'" class="active">平台管理</a>
        </div>
        <div class="mast-right"><i /><i /><b /></div>
      </header>
      <div v-if="name === 'home'" class="hero">
        <div>
          <div class="eyebrow">RINOVA　/　图标广场</div>
          <h1>团队图标交付库<span>.</span></h1>
          <i /><i />
        </div>
        <div class="stage"><BrandLogo :size="76" /></div>
      </div>
      <div v-else class="bar">
        <h2>{{ title }}</h2>
        <i v-if="workbench || name === 'project-usage'" />
        <b />
      </div>
      <div v-if="workbench" class="subtabs">
        <span v-for="[id, label] in tabs" :key="id" class="subtab" :class="{ active: name === id }">
          {{ label }}
        </span>
      </div>
      <div v-if="grid" class="tools"><b /><i /><i /></div>
      <div v-if="name === 'profile' || name === 'workbench-settings'" class="settings">
        <div v-for="n in 2" :key="n" class="panel">
          <i /><div v-for="i in 3" :key="i" class="field"><i /><b /></div>
        </div>
      </div>
      <div v-else-if="grid && name !== 'home'" class="cells">
        <div v-for="n in 64" :key="n"><b /><i /></div>
      </div>
      <div v-else class="rows">
        <div v-for="n in 9" :key="n"><b /><div><i /><i /></div><i /><i /></div>
      </div>
    </template>
  </div>
  <span v-if="waiting" class="visually-hidden" role="status">正在确认登录状态…</span>
</template>

<style scoped>
.route-shell {
  height: 100dvh;
  overflow: hidden;
  background: var(--bg);
  color: var(--ink);
  pointer-events: none;
}
.waiting { animation: show-shell 0s 160ms backwards; }
@keyframes show-shell { from { visibility: hidden; } to { visibility: visible; } }
i, b { display: block; width: 76px; height: 10px; background: var(--bg-well); }
b { height: 32px; }
.mast-right b { width: 32px; }
.bar, .tools, .rows > div {
  padding: 0 var(--pad);
  display: flex;
  align-items: center;
  gap: 22px;
  border-bottom: 1px solid var(--line);
}
.bar { height: 68px; }
h2 { font-size: 17px; }
.bar b { margin-left: auto; width: 104px; }
.subtabs { margin: 0; padding: 0 var(--pad); }
.tools { height: 62px; }
.tools b { width: min(320px, 55%); border: 1px solid var(--line); background: var(--bg-subtle); }
.hero { display: grid; grid-template-columns: 1.4fr 1fr; border-bottom: 1px solid var(--line); }
.hero > div { padding: 44px var(--pad); }
.hero h1 { font-size: clamp(25px, 3vw, 44px); letter-spacing: -0.04em; margin: 10px 0 16px; }
.hero span { color: var(--accent); }
.hero i { width: 80%; }
.hero i + i, .rows i + i { width: 55%; margin-top: 10px; }
.stage {
  display: grid;
  place-items: center;
  border-left: 1px solid var(--line);
  background: radial-gradient(var(--line-strong) 1px, transparent 1px) 0 0 / 16px 16px, var(--bg-subtle);
}
.rows > div { min-height: 86px; }
.rows b { width: 40px; height: 40px; }
.rows > div > div { flex: 1; }
.rows > div > div i:first-child { width: 36%; }
.cells { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); }
.cells > div {
  height: 116px;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 14px;
  border: solid var(--line);
  border-width: 0 1px 1px 0;
}
.cells b { width: 32px; }
.cells i { width: 54px; height: 7px; }
.settings { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; padding: var(--pad); }
.panel { padding: 24px; border: 1px solid var(--line); }
.field { margin: 26px 0; }
.field b, .submit { margin-top: 10px; width: 100%; height: 38px; }
.submit { background: var(--accent-soft); }
@media (max-width: 680px) {
  .mast-right, .stage, .rows > div > i:last-child { display: none; }
  .masthead { gap: 0; }
  .mast-nav { padding: 0; }
  .mast-nav a { padding: 0 8px; }
  .mast-nav a:not(.active) { display: none; }
  .hero, .settings { grid-template-columns: 1fr; }
  .cells { grid-template-columns: repeat(auto-fill, minmax(90px, 1fr)); }
}
</style>
