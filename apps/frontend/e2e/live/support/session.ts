import { expect, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LiveUser } from './stack';

/** Specs that change data. Each gets its own user, so none sees another's rows. */
export const SPEC_USERS = ['accounts', 'imports', 'journey', 'purchases'] as const;
export type SpecUser = (typeof SPEC_USERS)[number];

/** Saved sessions. Git-ignored, rewritten by every run and deleted by scripts/e2e-live.mjs. */
export const sessionFile = (user: SpecUser) =>
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.auth', 'live', `${user}.json`);

/** Signs in on the login page, which must already be open. */
export async function signIn(page: Page, user: LiveUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByLabel('Password').press('Enter');
  await expect(page).toHaveURL(/\/journey$/);
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

export async function openTransactions(page: Page) {
  await page.getByRole('button', { name: 'Cashflow', exact: true }).click();
  await page.getByRole('tab', { name: 'Transactions' }).click();
  await expect(page).toHaveURL(/\/cashflow\/transactions$/);
}
