import { defineConfig, devices } from '@playwright/test';

const externalBaseUrl = process.env.E2E_BASE_URL;
const port = Number(process.env.E2E_PORT ?? 3100);
const dataDir = process.env.E2E_DATA_DIR ?? '/tmp/rinova-e2e-data';
const appUrl = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  use: {
    actionTimeout: Number(process.env.E2E_ACTION_TIMEOUT ?? 0),
    baseURL: externalBaseUrl ?? appUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: externalBaseUrl
    ? undefined
    : {
        command: `rm -rf ${dataDir} && pnpm --dir ../.. build && DATA_DIR=${dataDir} PORT=${port} HOST=127.0.0.1 node ../../apps/server/dist/index.js`,
        url: `${appUrl}/api/health`,
        cwd: undefined,
        reuseExistingServer: false,
        timeout: 180_000,
      },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
});
