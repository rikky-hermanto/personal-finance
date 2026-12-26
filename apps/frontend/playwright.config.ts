import { defineConfig, devices } from '@playwright/test';

// Default config: the real UI against a fake API. Nothing listens on the backend URLs below, so a
// request without a stub fails instead of reaching a real server. Full-stack specs use
// playwright.live.config.ts.
const port = Number(process.env.E2E_MOCKED_PORT ?? 8089);
const baseURL = `http://127.0.0.1:${port}`;

// CI tests the production build: it is what ships, and it has no compile-on-first-visit delay.
// Locally the dev server avoids a rebuild per run; set CI=1 to reproduce the gate exactly.
const outDir = 'node_modules/.cache/e2e-mocked';
const serve = `--host 127.0.0.1 --port ${port} --strictPort`;
const command = process.env.CI
  ? `npx --no-install vite build --outDir ${outDir} --logLevel error && npx --no-install vite preview --outDir ${outDir} ${serve}`
  : `npm run dev -- ${serve}`;

export default defineConfig({
  testDir: './e2e/mocked',
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  // No retries, in CI either: a test that only passes the second time is a bug to fix.
  retries: 0,
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'line',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    trace: 'retain-on-failure',
    actionTimeout: 10_000,
  },
  expect: { timeout: 10_000 },
  webServer: {
    command,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 300_000, // includes the production build in CI mode
    env: {
      VITE_SUPABASE_URL: 'http://127.0.0.1:55999',
      VITE_SUPABASE_ANON_KEY: 'mocked-anon-key',
      VITE_API_URL: 'http://127.0.0.1:55998',
    },
  },
});
