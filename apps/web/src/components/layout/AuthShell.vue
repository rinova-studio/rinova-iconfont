<script setup lang="ts">
import BrandLogo from '../base/BrandLogo.vue';

withDefaults(defineProps<{ mode: 'setup' | 'login' }>(), {});
</script>

<template>
  <div class="auth-wrap">
    <section class="auth-left">
      <div class="mast-brand">
        <BrandLogo :size="28" />
        <span class="mast-name">Rinova Iconfont</span>
        <span class="mast-index">私有化图标字体平台</span>
      </div>
      <div>
        <div class="auth-kicker">
          {{ mode === 'setup' ? '首次启动初始化' : '团队成员登录' }}
        </div>
        <h1 class="auth-h1">
          <template v-if="mode === 'setup'">初始化<br />管理员账号</template>
          <template v-else>团队共享<br />字形铸造厂</template>
          <span>.</span>
        </h1>
        <p class="auth-desc">
          私有化部署、无公开注册。所有成员由管理员创建，共享维护项目草稿与不可变版本 ZIP 离线交付。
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
