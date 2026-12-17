<script setup lang="ts">
defineProps<{
  kicker: string;
  title: string;
  message: string;
}>();
</script>

<template>
  <div class="page-pad">
    <div class="page-head">
      <div>
        <div class="page-kicker">{{ kicker }}</div>
        <h1 class="page-title">{{ title }}</h1>
      </div>
    </div>
    <div class="card-box placeholder">
      <p>{{ message }}</p>
      <RouterLink class="btn" to="/projects">前往项目索引</RouterLink>
    </div>
  </div>
</template>

<style scoped>
.placeholder {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 14px;
  color: var(--ink-2);
  padding: 24px;
}
</style>
