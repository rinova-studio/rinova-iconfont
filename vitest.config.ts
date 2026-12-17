import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@rinova/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)),
      '@rinova/svg-engine': fileURLToPath(
        new URL('./packages/svg-engine/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/*/src/**/*.test.ts',
    ],
    passWithNoTests: true,
  },
});
