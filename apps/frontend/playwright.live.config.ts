import { defineConfig, devices } from '@playwright/test';
import { requireDisposableStack } from './e2e/live/support/guard';

// Throws unless every URL points at the disposable stack.
requireDisposableStack(process.env);

export default defineConfig({
  testDir: './e2e/live',
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'line',
  timeout: 120_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:8088',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  expect: { timeout: 15_000 },
  webServer: {
    // The API's CORS setting in the disposable harness allows exactly this origin.
    command: 'npm run dev -- --host 127.0.0.1 --port 8088 --strictPort',
    url: 'http://127.0.0.1:8088',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
