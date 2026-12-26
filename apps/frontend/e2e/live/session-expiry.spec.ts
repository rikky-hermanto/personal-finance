import { expect, test, type Page } from '@playwright/test';
import { apiUrl, createUser, seedTransaction } from './support/stack';
import { openTransactions, signIn } from './support/session';

const MARKER = 'E2E expiry marker';
const MAX_TOKEN_SECONDS = 60;

const storedAccessToken = (page: Page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'));
  if (!key) throw new Error('No stored session');
  return JSON.parse(localStorage.getItem(key) ?? '{}').access_token as string;
});

const claims = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { exp: number; iat: number };

const nextTransactionsFetch = (page: Page) => page.waitForResponse((response) =>
  new URL(response.url()).pathname === '/api/transactions' && response.request().method() === 'GET');

test('an expired access token is refreshed without losing the session', async ({ page, request }) => {
  const user = await createUser('expiry');
  await seedTransaction(user, MARKER);
  await page.goto('/login');
  await signIn(page, user);
  await openTransactions(page);
  await expect(page.getByText(MARKER).first()).toBeVisible();

  const firstToken = await storedAccessToken(page);
  const { exp, iat } = claims(firstToken);
  expect(exp - iat, 'Auth must issue short-lived tokens here: run scripts/e2e-live.mjs with --phase expiry')
    .toBeLessThanOrEqual(MAX_TOKEN_SECONDS);

  // The token really expires: the API itself starts refusing it.
  await expect.poll(async () => (await request.get(`${apiUrl}/api/transactions?page=1&pageSize=1`, {
    headers: { Authorization: `Bearer ${firstToken}` },
  })).status(), { timeout: (MAX_TOKEN_SECONDS + 10) * 1000, intervals: [1_000] }).toBe(401);

  // The next load in the app succeeds with a new token, not from cache.
  await page.getByRole('tab', { name: 'Overview' }).click();
  const fetched = nextTransactionsFetch(page);
  await page.getByRole('tab', { name: 'Transactions' }).click();
  const response = await fetched;
  expect(response.status()).toBe(200);
  expect(response.request().headers()['authorization']).not.toBe(`Bearer ${firstToken}`);
  await expect(page.getByText(MARKER).first()).toBeVisible();
  expect(await storedAccessToken(page)).not.toBe(firstToken);

  // A reload restores the session from the rotated refresh token.
  const reloaded = nextTransactionsFetch(page);
  await page.reload();
  expect((await reloaded).status()).toBe(200);
  await expect(page.getByText(MARKER).first()).toBeVisible();
  await expect(page).toHaveURL(/\/cashflow\/transactions$/);
});
