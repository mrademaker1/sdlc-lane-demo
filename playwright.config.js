// Playwright config: Chromium only. Starts two servers via scripts/serve.mjs, both on 127.0.0.1:
// ./site on 4173 (the board) and ./live-view on 4174 (the live pipeline view).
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
  // Start the static servers before the tests. Reuse a running one locally only.
  // 4173 serves site/. 4174 serves live-view/ (the pipeline view).
  webServer: [
    {
      command: 'node scripts/serve.mjs',
      url: BASE_URL,
      env: { PORT: String(PORT) },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: 'node scripts/serve.mjs live-view 4174',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
