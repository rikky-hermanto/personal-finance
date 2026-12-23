import type { CashflowStatement } from '@/types/CashflowStatement';
import { installFakeApi } from './fakeApi';
import { signedInStorage } from './session';
import { stubJourney } from './journey';
import { stubShell } from './shell';
import { expect, reply, test } from './test';

test('a stubbed page opens signed in, without going through the login page', async ({ page, api }) => {
  stubShell(api);
  const { state } = stubJourney(api);
  await page.goto('/journey');

  await expect(page.getByRole('heading', { name: 'Your Financial Journey' })).toBeVisible();
  await expect(page.getByText('owner@example.test')).toBeVisible();
  await expect(page.getByText('Level 2 · Score 43.5 / 100')).toBeVisible();
  expect(state.calls.length).toBeGreaterThan(0);
});

test('a request without a stub is reported by method and path', async ({ browser, baseURL }) => {
  // Its own context: the `api` fixture would fail this test for the very request it is about.
  const context = await browser.newContext({ baseURL, storageState: signedInStorage(baseURL!) });
  const api = await installFakeApi(context, baseURL!);
  stubShell(api);
  api.get('/api/journey/state', reply(404));
  const page = await context.newPage();
  await page.goto('/journey');

  await expect
    .poll(() => { try { api.assertNoUnstubbedRequests(); return null; } catch (e) { return (e as Error).message; } })
    .toContain('GET /api/journey/quests');
  await context.close();
});

test('stubs record the request body and path parameters, and the newest stub wins', async ({ page, api }) => {
  stubShell(api);
  stubJourney(api);
  api.put('/api/things/:id', reply(500));
  const put = api.put('/api/things/:id', ({ params }) => reply(201, { id: params.id }));
  await page.goto('/journey');

  // Custom headers and PUT make the browser send a CORS preflight first.
  const result = await page.evaluate(async () => {
    const res = await fetch('http://127.0.0.1:55998/api/things/a%20b?dry=1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' },
      body: JSON.stringify({ amount: '125000.50' }),
    });
    return { status: res.status, body: await res.json() };
  });

  expect(result).toEqual({ status: 201, body: { id: 'a b' } });
  expect(put.calls).toHaveLength(1);
  expect(put.calls[0]).toMatchObject({ method: 'PUT', params: { id: 'a b' }, body: { amount: '125000.50' } });
  expect(put.calls[0].query.get('dry')).toBe('1');
});

test('a Realtime insert reaches the page that listens for it', async ({ page, api }) => {
  stubShell(api);
  api.get<CashflowStatement>('/api/transactions/statement', { periods: [], sections: [], grandTotals: {} });
  await page.goto('/cashflow/transactions');
  await expect.poll(() => api.isListeningTo('transactions')).toBe(true);

  api.sendInsert('transactions', { id: 1, description: 'Sample shop' });
  await expect(page.getByText('New transactions', { exact: true })).toBeVisible();
});

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('a protected page redirects to login, and signing in opens Journey', async ({ page, api }) => {
    stubShell(api);
    stubJourney(api);
    await page.goto('/journey');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Email').fill('owner@example.test');
    await page.getByLabel('Password', { exact: true }).fill('not-a-real-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/journey$/);
    await expect(page.getByRole('heading', { name: 'Your Financial Journey' })).toBeVisible();
  });
});
