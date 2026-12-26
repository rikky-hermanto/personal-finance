import { test as base, expect } from '@playwright/test';
import { installFakeApi, type FakeApi } from './fakeApi';
import { signedInStorage } from './session';

interface Options {
  /** Start with a signed-in session. Set to false for sign-in tests: `test.use({ signedIn: false })`. */
  signedIn: boolean;
}

interface Fixtures {
  /** Stubs for the backend. Active in every test, even one that does not ask for it. */
  api: FakeApi;
}

export const test = base.extend<Options & Fixtures, { warmServer: void }>({
  // The first load makes Vite compile the whole app, which can take longer than a test may. Do it once, up front.
  warmServer: [async ({ browser }, provide, { project }) => {
    const { baseURL } = project.use;
    const context = await browser.newContext();
    await installFakeApi(context, baseURL!);
    const page = await context.newPage();
    await page.goto(`${baseURL}/login`, { timeout: 120_000 });
    await page.getByRole('button', { name: 'Sign in' }).waitFor({ timeout: 120_000 });
    await context.close();
    await provide();
  }, { scope: 'worker', auto: true, timeout: 150_000 }],

  signedIn: [true, { option: true }],
  timezoneId: 'Asia/Jakarta',

  storageState: async ({ signedIn, baseURL }, provide) => {
    await provide(signedIn ? signedInStorage(new URL(baseURL!).origin) : undefined);
  },

  api: [async ({ context, baseURL }, provide) => {
    const api = await installFakeApi(context, baseURL!);
    await provide(api);
    api.assertNoUnstubbedRequests();
  }, { auto: true }],
});

export { expect };
export { reply, type ApiCall, type FakeApi, type Stub } from './fakeApi';
