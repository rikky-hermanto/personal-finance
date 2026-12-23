import { expect, test } from '@playwright/test';
import { sessionFile } from './support/session';

test.use({ storageState: sessionFile('accounts') });

test('adding accounts updates net worth', async ({ page }) => {
  const headline = page.getByTestId('net-worth-headline');
  await page.goto('/assets/overview');
  await expect(headline).toHaveText('Rp0,00');

  // A user without accounts gets the first-run flow.
  await page.getByRole('tab', { name: 'Accounts' }).click();
  await expect(page.getByRole('heading', { name: 'Where does your money live?' })).toBeVisible();
  await page.getByRole('radio', { name: /Bank/ }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Name').fill('Example Bank');
  await page.getByLabel('Balance today').fill('50000000');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('button', { name: /Example Bank/ })).toBeVisible();

  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(headline).toHaveText('Rp50.000.000,00');

  // Settings shows the same accounts page, and the old "banks" address still leads there.
  await page.goto('/settings/banks');
  await expect(page).toHaveURL(/\/settings\/accounts$/);
  await page.getByRole('button', { name: 'Add account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add account' });
  await dialog.getByRole('radio', { name: /Bank/ }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByLabel('Name').fill('Example Bank');
  // A second account at the same bank reuses it instead of creating another.
  await expect(dialog.getByText('Adds an account to your existing Example Bank.')).toBeVisible();
  await dialog.getByLabel('Balance today').fill('1500000');
  await dialog.getByRole('button', { name: 'Add account' }).click();
  await expect(dialog).toBeHidden();
  // The new account gets the type added to its name, so the two stay apart.
  await expect(page.getByText('Example Bank Savings', { exact: true })).toBeVisible();

  await page.goto('/assets/overview');
  await expect(headline).toHaveText('Rp51.500.000,00');
});
