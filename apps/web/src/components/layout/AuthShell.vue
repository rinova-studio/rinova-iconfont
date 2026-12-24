<script setup lang="ts">
import BrandLogo from '../base/BrandLogo.vue';
import BrandPlateIllustration from '../base/BrandPlateIllustration.vue';

withDefaults(defineProps<{ mode: 'setup' | 'login' }>(), {});
</script>

<template>
  <div class="auth-wrap">
    <section class="auth-left">
      <div class="auth-brand-header">
        <h1 class="auth-brand-word" aria-label="Rinova Iconfont">
          <BrandLogo variant="dot-r" />INOVA<span class="auth-brand-caption">ICONFONT</span>
        </h1>
        <p class="auth-desc">
          {{
            mode === 'setup'
              ? '首次部署初始化管理员账号。私有化运行、不开放公开注册，后续团队成员由管理员统一创建。'
              : '私有化团队图标字体管理平台：共享图标草稿、编译版本 ZIP、多来源图库同步与整站备份。'
          }}
        </p>
      </div>
      <div class="auth-plate-box">
        <BrandPlateIllustration />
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

<style scoped>
.auth-brand-header {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.auth-brand-word {
  display: inline-flex;
  align-items: center;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: 0.03em;
  line-height: 1;
  color: var(--ink);
}

.auth-brand-caption {
  margin-left: 0.42em;
  color: var(--ink-2);
  font-weight: 600;
  letter-spacing: 0.06em;
}

.auth-plate-box {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 8px 0;
}

@media (max-width: 860px) {
  .auth-plate-box :deep(.brand-plate) {
    max-height: 180px;
  }
}
</style>
