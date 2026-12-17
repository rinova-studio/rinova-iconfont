<script setup lang="ts">
withDefaults(defineProps<{ mode: 'setup' | 'login' }>(), {});
</script>

<template>
  <div class="auth-wrap">
    <section class="auth-left">
      <div class="mast-brand">
        <span class="mast-mark"></span>
        <span class="mast-name">Rinova Iconfont</span>
        <span class="mast-index">/ PRIVATE DEPLOYMENT</span>
      </div>
      <div>
        <div class="auth-kicker">
          {{ mode === 'setup' ? 'FIRST-TIME INITIALIZATION · R01/R02' : 'PRIVATE TEAM ACCESS · R02' }}
        </div>
        <h1 class="auth-h1">
          <template v-if="mode === 'setup'">初始化<br />管理员账号</template>
          <template v-else>团队字形<br />标本工作台</template>
          <span>.</span>
        </h1>
        <p class="auth-desc">
          私有化部署、无公开注册。所有成员由管理员创建，共享项目草稿与离线 ZIP 发布交付。
        </p>
      </div>
      <div class="mono mast-index">SELF-HOSTED · OFFLINE READY · WOFF2 / WOFF / TTF / SVG</div>
    </section>
    <section class="auth-right">
      <div class="auth-card">
        <slot />
      </div>
    </section>
  </div>
</template>
