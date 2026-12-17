<script setup lang="ts">
import Masthead from './Masthead.vue';
</script>

<template>
  <div class="app-layout">
    <Masthead />
    <main class="app-main">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.app-layout {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.app-main {
  flex: 1;
}
</style>
