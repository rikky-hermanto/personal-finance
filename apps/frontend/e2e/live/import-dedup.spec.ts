import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withStatement } from './support/files';
import { openTransactions, sessionFile } from './support/session';

test.use({ storageState: sessionFile('imports') });

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'bca-sample.csv');

async function process(page: Page, file: string) {
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByText(path.basename(file))).toBeVisible();
  await page.getByRole('button', { name: 'Process (1)' }).click();
}

test('a statement is parsed, categorized, imported once, and never twice', async ({ page }) => {
  await page.goto('/cashflow/upload');
  await process(page, FIXTURE);

  // This user has no rules of their own, so these categories come from the shared presets alone.
  const row = (description: string) => page.getByRole('row').filter({ hasText: description });
  await expect(row('INDOMARET PEMBELIAN KEBUTUHAN')).toContainText('Groceries');
  await expect(row('TOKOPEDIA BELANJA ONLINE')).toContainText('Shopping');
  await expect(row('GRAB FOOD ORDER')).toContainText('Transportation');
  await page.getByRole('button', { name: 'Submit (5 new)' }).click();
  await expect(page.getByText('Import complete')).toBeVisible();
  await expect(page.getByText('5 transactions imported.', { exact: true })).toBeVisible();

  // The same file again: refused by its hash.
  await page.getByRole('button', { name: 'Import more files' }).click();
  await process(page, FIXTURE);
  await expect(page.getByText('This file has already been processed.')).toBeVisible();

  // Another file with the same five rows and a new one: only the new row is offered.
  // The new row goes first: the parser stops at the "Saldo Awal" footer.
  const [header, ...rows] = fs.readFileSync(FIXTURE, 'utf8').split(/\r?\n/);
  const overlapping = [header, '02/01/2025,EXAMPLE BOOKSHOP,ONLINE,40000,DB,14960000', ...rows].join('\n');
  await page.goto('/cashflow/upload');
  await withStatement('bca-overlapping.csv', overlapping, async (file) => {
    await process(page, file);
    await expect(page.getByText('5 duplicates skipped.')).toBeVisible();
  });
  await expect(page.getByRole('heading', { name: 'Duplicates (Already in DB: 5)' })).toBeVisible();
  await page.getByRole('button', { name: 'Submit (1 new)' }).click();
  await expect(page.getByText('1 transaction imported.', { exact: true })).toBeVisible();

  await openTransactions(page);
  await expect(page.getByRole('cell', { name: 'INDOMARET PEMBELIAN KEBUTUHAN' })).toHaveCount(1);
  await expect(page.getByRole('cell', { name: 'EXAMPLE BOOKSHOP' })).toHaveCount(1);
  // Six in total: five from the first import, one from the second.
  await expect(page.getByText('6 transactions', { exact: true })).toBeVisible();
});
