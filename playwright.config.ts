import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke configuration.
 *
 * The suite drives a real production build of Braniac on a dedicated port with
 * its own runtime-state directory, so it can never disturb an instance the
 * operator is actually running. Run `npm run build` first.
 */

const PORT = 7419;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  // `channel: 'chrome'` drives the Chrome already installed on the machine
  // instead of requiring a separate ~150 MB Playwright browser download, which
  // keeps a fresh clone cheap to verify.
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chrome',
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 5'], channel: 'chrome' },
    },
  ],
  webServer: {
    command: 'node dist/node/server/index.js',
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      BRANIAC_PORT: String(PORT),
      BRANIAC_HOST: '127.0.0.1',
      BRANIAC_STATE_DIR: 'tmp/e2e-state',
    },
  },
});
