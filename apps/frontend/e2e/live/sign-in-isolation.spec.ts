import { expect, test } from '@playwright/test';
import { accessToken, createUser, seedTransaction, submitTransaction } from './support/stack';
import { openTransactions, signIn, signOut } from './support/session';

const MARKER_A = 'E2E owner A';
const MARKER_B = 'E2E owner B';

test('signing in shows only your own data, also after switching users', async ({ page }) => {
  const [a, b] = [await createUser('owner-a'), await createUser('owner-b')];
  await seedTransaction(a, MARKER_A);
  await seedTransaction(b, MARKER_B);

  await page.goto('/cashflow/transactions');
  await expect(page).toHaveURL(/\/login$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByLabel('Email').fill(a.email);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Sign in failed.');

  await signIn(page, a);
  await openTransactions(page);
  await expect(page.getByText(MARKER_A).first()).toBeVisible();
  await expect(page.getByText(MARKER_B)).toHaveCount(0);

  await page.reload();
  await expect(page.getByText(MARKER_A).first()).toBeVisible();

  await signOut(page);
  await signIn(page, b);
  await openTransactions(page);
  await expect(page.getByText(MARKER_B).first()).toBeVisible();
  await expect(page.getByText(MARKER_A)).toHaveCount(0);

  // B's list is still on its way when B signs out; it must not appear for A.
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page).toHaveURL(/\/cashflow\/overview$/);
  let release = () => {};
  const released = new Promise<void>((resolve) => { release = resolve; });
  let held = false;
  await page.route('**/api/transactions?*', async (route) => {
    if (held) return route.continue();
    held = true;
    // Fetched with B's token, delivered after A has signed in.
    const response = await route.fetch();
    await released;
    await route.fulfill({ response }).catch(() => { /* the app may have cancelled it */ });
  });
  await page.getByRole('tab', { name: 'Transactions' }).click();
  await expect.poll(() => held).toBe(true);
  await signOut(page);
  await signIn(page, a);
  await openTransactions(page);
  await expect(page.getByText(MARKER_A).first()).toBeVisible();
  release();
  await page.unrouteAll({ behavior: 'wait' });
  // Leaving and reopening the list shows whatever the cache holds now, B's rows included if they got in.
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page).toHaveURL(/\/cashflow\/overview$/);
  await page.getByRole('tab', { name: 'Transactions' }).click();
  await expect(page.getByText(MARKER_A).first()).toBeVisible();
  await expect(page.getByText(MARKER_B)).toHaveCount(0);
});

test('a new transaction is announced to its owner and to nobody else', async ({ browser }) => {
  const [a, b] = [await createUser('realtime-a'), await createUser('realtime-b')];
  await seedTransaction(a, MARKER_A);
  await seedTransaction(b, MARKER_B);

  const open = async (user: typeof a) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    // The page subscribes over a websocket; wait for the server to confirm the subscription.
    const subscribed = new Promise<void>((resolve) => {
      page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => {
        if (String(payload).includes('Subscribed to PostgreSQL')) resolve();
      }));
    });
    await page.goto('/login');
    await signIn(page, user);
    await openTransactions(page);
    await subscribed;
    return { context, page };
  };
  const ownerA = await open(a);
  const ownerB = await open(b);
  const announcement = 'New transactions';

  await submitTransaction(await accessToken(a), 'E2E realtime for A');
  await expect(ownerA.page.getByText(announcement, { exact: true })).toBeVisible();
  await expect(ownerA.page.getByText('E2E realtime for A').first()).toBeVisible();

  // B's own event arrives after A's on the same channel type, so anything of A's would be here by now.
  await submitTransaction(await accessToken(b), 'E2E realtime for B');
  await expect(ownerB.page.getByText('1 transaction added', { exact: true })).toBeVisible();
  await expect(ownerB.page.getByText('E2E realtime for B').first()).toBeVisible();
  await expect(ownerB.page.getByText('E2E realtime for A')).toHaveCount(0);

  await ownerA.context.close();
  await ownerB.context.close();
});
