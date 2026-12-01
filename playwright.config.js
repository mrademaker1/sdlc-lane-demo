// Playwright config: Chromium only, serves ./site on 127.0.0.1 via scripts/serve.mjs.
import { defineConfig, devices } from '@playwright/test';

// Loopback only. Never 0.0.0.0.
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: 'tests/browser',
  testMatch: '*.spec.js',
  // Fail the build if a test.only is left in.
  forbidOnly: !!process.env.CI,
  // No retries: a flaky test should be seen, not hidden.
  retries: 0,
  reporter: process.env.CI ? 'list' : [['list'], ['html', { open: 'never' }]],
  use: { baseURL: BASE_URL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Start the static server before the tests. Reuse a running one locally only.
  webServer: {
    command: 'node scripts/serve.mjs',
    url: BASE_URL,
    env: { PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
