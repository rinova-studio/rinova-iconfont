import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@src/server': fileURLToPath(new URL('./apps/server/src', import.meta.url)),
      '@src/web': fileURLToPath(new URL('./apps/web/src', import.meta.url)),
      '@src/shared': fileURLToPath(new URL('./packages/shared/src', import.meta.url)),
      '@src/svg-engine': fileURLToPath(new URL('./packages/svg-engine/src', import.meta.url)),
      '@src/font-compiler': fileURLToPath(new URL('./packages/font-compiler/src', import.meta.url)),
      '@rinova/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)),
      '@rinova/svg-engine': fileURLToPath(
        new URL('./packages/svg-engine/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['test/unit/**/*.test.ts'],
    passWithNoTests: true,
  },
});
