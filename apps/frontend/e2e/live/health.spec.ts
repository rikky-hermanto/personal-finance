import { expect, test } from '@playwright/test';
import { accessToken, apiUrl, createUser } from './support/stack';

test('health: the status page is public, and API routes need a signed-in user', async ({ page, request }) => {
  await page.goto('/status');
  await expect(page.getByRole('heading', { name: 'System Health' })).toBeVisible();
  // Database is the disposable one; AI Service is the local stub.
  for (const name of ['Backend API', 'Database', 'AI Service']) {
    const row = page.getByRole('link').filter({ has: page.getByRole('heading', { name }) });
    await expect(row.getByText('online', { exact: true })).toBeVisible();
  }

  const route = `${apiUrl}/api/transactions/health`;
  expect((await request.get(route)).status()).toBe(401);
  const token = await accessToken(await createUser('health'));
  const signedIn = await request.get(route, { headers: { Authorization: `Bearer ${token}` } });
  expect(signedIn.status()).toBe(200);
  expect(await signedIn.json()).toEqual({ status: 'Healthy' });
});
