import { defineConfig, devices } from '@playwright/test';
import { requireDisposableStack } from './e2e/live/support/guard';

// Throws unless every URL points at the disposable stack. Start that stack and these specs with
// `node scripts/e2e-live.mjs run` from the repository root.
requireDisposableStack(process.env);

const SETUP = /auth\.setup\.ts$/;
const EXPIRY = /session-expiry\.spec\.ts$/;

export default defineConfig({
  testDir: './e2e/live',
  workers: 1,
  forbidOnly: !!process.env.CI,
  // Specs change their own user's data, so a retry would not start from the same place.
  retries: 0,
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'list',
  timeout: 120_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:8088',
    timezoneId: 'Asia/Jakarta', // the owner's calendar, which the API uses too
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  expect: { timeout: 15_000 },
  projects: [
    { name: 'setup', testMatch: SETUP },
    { name: 'journeys', testMatch: /\.spec\.ts$/, testIgnore: EXPIRY, dependencies: ['setup'] },
    // Needs an Auth server that issues short-lived tokens, so the runner starts it separately.
    { name: 'session-expiry', testMatch: EXPIRY },
  ],
  webServer: {
    // The API's CORS setting in the disposable harness allows exactly this origin.
    command: 'npm run dev -- --host 127.0.0.1 --port 8088 --strictPort',
    url: 'http://127.0.0.1:8088',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
