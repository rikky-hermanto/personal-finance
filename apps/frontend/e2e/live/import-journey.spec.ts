import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import { sessionFile } from './support/session';

test.use({ storageState: sessionFile('journey') });

/**
 * Three full months before this one. Income is 10.000.000 a month, spending 8.900.000 (89%).
 * docs/references/finance-domain/scoring-rubric.md: 89% of income scores exactly 70, which clears L1.
 */
function statement(): string {
  const now = new Date();
  const rows = ['Date;Item;Remarks;Flow;Type;Category;Wallet;Amount'];
  for (const back of [3, 2, 1]) {
    const month = new Date(Date.UTC(now.getFullYear(), now.getMonth() - back, 15)).toISOString().slice(0, 7);
    rows.push(`${month}-05;Example salary;;CR;Income;Income;;10000000`);
    rows.push(`${month}-15;Example living costs;;DB;Expense;Groceries;;8900000`);
  }
  return `${rows.join('\n')}\n`;
}

test('an import updates the Journey score', async ({ page }, testInfo) => {
  await page.goto('/journey');
  const heading = page.getByText(/^Level \d · Score/);
  const level = page.getByTestId('level-detail-card');
  await expect(heading).toContainText('Level 1 · Score 0.0 / 100');
  // Nothing imported yet: not evaluated, which is not the same as a zero (FIN-04).
  await expect(level).toContainText('Foundations is not scored yet. Add data to start.');

  const file = testInfo.outputPath('three-months.csv');
  fs.writeFileSync(file, statement());
  await page.goto('/cashflow/upload');
  await page.locator('input[type="file"]').setInputFiles(file);
  await page.getByRole('button', { name: 'Process (1)' }).click();
  await page.getByRole('button', { name: 'Submit (6 new)' }).click();
  await expect(page.getByText('6 transactions imported.', { exact: true })).toBeVisible();

  // No "Recalculate" click: the import itself must have updated the score.
  await page.getByRole('button', { name: 'Journey', exact: true }).click();
  await expect(level).toContainText('All habits cleared. Foundations is yours.');
  await expect(level).toContainText('Spending under income');
  // L1 scores 70 and L3 scores 0 (nothing invested), so the total is their average.
  await expect(heading).toContainText('Level 1 · Score 35.0 / 100');
});
