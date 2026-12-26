import type { Page } from '@playwright/test';
import { categoryRule, stubCategoryRules } from './support/settings';
import { stubShell } from './support/shell';
import { expect, reply, test, type FakeApi } from './support/test';

const KOPI = categoryRule({ id: 1, keyword: 'KOPI' });
const PARKIR = categoryRule({ id: 2, keyword: 'PARKIR', category: 'Transportation' });
const PAYROLL = categoryRule({ id: 3, keyword: 'PAYROLL SAMPLE', type: 'Income', category: 'Salary' });

const open = async (page: Page, api: FakeApi, rules = [KOPI, PARKIR, PAYROLL]) => {
  stubShell(api);
  const stub = stubCategoryRules(api, rules);
  await page.goto('/settings/categories');
  await expect(page.getByText(`${rules.length} rules`, { exact: true })).toBeVisible();
  return stub;
};

const ruleRow = (page: Page, keyword: string) =>
  page.getByRole('row').filter({ has: page.getByRole('cell', { name: keyword, exact: true }) });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** The row that holds a text box is the one being added or edited. */
const openRow = (page: Page) => page.getByRole('row').filter({ has: page.getByRole('textbox') });

test.describe('Category rules', () => {
  test('lists each rule with its type and category, the longest keyword first', async ({ page, api }) => {
    await open(page, api);

    await expect(page.getByRole('columnheader', { name: 'Keyword' })).toBeVisible();
    // The first row is the header.
    await expect(page.getByRole('row')).toHaveText([
      /Keyword/, /PAYROLL SAMPLE\s*income\s*Salary/, /PARKIR\s*expense\s*Transportation/, /KOPI\s*expense\s*Food & Dining/,
    ]);
  });

  test('creates a rule and keeps it after a reload', async ({ page, api }) => {
    const { create } = await open(page, api);

    await page.getByRole('button', { name: 'Add Rule' }).click();
    await page.getByPlaceholder('KEYWORD').fill('LISTRIK');
    await openRow(page).getByRole('combobox').nth(1).selectOption('Bills & Utilities');
    await button(page, 'Save new rule').click();

    await expect(ruleRow(page, 'LISTRIK')).toContainText('Bills & Utilities');
    await expect(page.getByText('4 rules', { exact: true })).toBeVisible();
    await expect(page.getByPlaceholder('KEYWORD')).toBeHidden();
    expect(create.calls.map((call) => call.body)).toEqual([{ keyword: 'LISTRIK', category: 'Bills & Utilities', type: 'expense' }]);

    await page.reload();
    await expect(ruleRow(page, 'LISTRIK')).toContainText('Bills & Utilities');
  });

  test('does not save a new rule without a category', async ({ page, api }) => {
    const { create } = await open(page, api);

    await page.getByRole('button', { name: 'Add Rule' }).click();
    await page.getByPlaceholder('KEYWORD').fill('LISTRIK');
    await button(page, 'Save new rule').click();

    await expect(page.getByPlaceholder('KEYWORD')).toHaveValue('LISTRIK');
    // Filling in the category makes the same button work, so the first click was really refused.
    await openRow(page).getByRole('combobox').nth(1).selectOption('Other');
    await button(page, 'Save new rule').click();
    await expect(ruleRow(page, 'LISTRIK')).toBeVisible();
    expect(create.calls).toHaveLength(1);
  });

  test('edits the keyword, type and category of one rule only', async ({ page, api }) => {
    const { update, current } = await open(page, api);

    await button(page, 'Edit rule KOPI').click();
    await openRow(page).getByRole('textbox').fill('KOPI SUSU');
    await openRow(page).getByRole('combobox').nth(0).selectOption('income');
    await openRow(page).getByRole('combobox').nth(1).selectOption('Entertainment');
    await button(page, 'Save rule').click();

    await expect(ruleRow(page, 'KOPI SUSU')).toContainText('Entertainment');
    await expect(ruleRow(page, 'KOPI SUSU')).toContainText('income');
    await expect(ruleRow(page, 'KOPI')).toHaveCount(0);
    expect(update.calls.map(({ params, body }) => ({ id: params.id, body }))).toEqual([
      { id: '1', body: { keyword: 'KOPI SUSU', category: 'Entertainment', type: 'income' } },
    ]);
    expect(current()).toEqual(expect.arrayContaining([PARKIR, PAYROLL]));
  });

  test('cancelling an edit keeps the rule as it was', async ({ page, api }) => {
    const { update } = await open(page, api);

    await button(page, 'Edit rule KOPI').click();
    await openRow(page).getByRole('textbox').fill('WRONG');
    await button(page, 'Cancel editing').click();

    await expect(ruleRow(page, 'KOPI')).toContainText('Food & Dining');
    expect(update.calls).toHaveLength(0);
  });

  test('deletes one rule and keeps the others', async ({ page, api }) => {
    const { remove, current } = await open(page, api);

    await button(page, 'Delete rule PARKIR').click();

    await expect(ruleRow(page, 'PARKIR')).toHaveCount(0);
    await expect(page.getByText('2 rules', { exact: true })).toBeVisible();
    await expect(ruleRow(page, 'KOPI')).toBeVisible();
    await expect(ruleRow(page, 'PAYROLL SAMPLE')).toBeVisible();
    expect(remove.calls.map((call) => call.params.id)).toEqual(['2']);
    expect(current()).toEqual([KOPI, PAYROLL]);
  });

  test('deleting a category deletes its rules after a confirmation', async ({ page, api }) => {
    const { remove, current } = await open(page, api, [KOPI, { ...KOPI, id: 4, keyword: 'BAKSO' }, PARKIR]);

    await page.getByRole('button', { name: 'Categories', exact: true }).click();
    await page.getByText('Food & Dining', { exact: true }).hover();
    await page.getByTitle('Delete category').and(page.locator(':visible')).click();
    await expect(page.getByText('Delete Food & Dining and all 2 rules?')).toBeVisible();
    expect(remove.calls).toHaveLength(0);
    await page.getByRole('button', { name: 'Delete', exact: true }).click();

    await expect(page.getByText('Food & Dining', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Transportation', { exact: true })).toBeVisible();
    expect(remove.calls.map((call) => call.params.id).sort()).toEqual(['1', '4']);
    expect(current()).toEqual([PARKIR]);
  });

  test.fixme('editing a rule keeps its money direction', {
    annotation: { type: 'issue', description: 'App bug: an edit does not send `flow`, and the API then clears it, so a money-in or money-out rule starts matching both.' },
  }, async ({ page, api }) => {
    const { current } = await open(page, api, [{ ...KOPI, flow: 'DB' }]);

    await button(page, 'Edit rule KOPI').click();
    await openRow(page).getByRole('textbox').fill('KOPI SUSU');
    await button(page, 'Save rule').click();

    await expect(ruleRow(page, 'KOPI SUSU')).toBeVisible();
    expect(current()[0].flow).toBe('DB');
  });

  test.fixme('a failed load says so instead of showing 0 rules', {
    annotation: { type: 'issue', description: 'App bug: a failed load is only logged to the console, and the page shows "0 rules".' },
  }, async ({ page, api }) => {
    stubShell(api);
    api.get('/api/categoryrules', reply(500, { Message: 'An unexpected error occurred.' }));
    await page.goto('/settings/categories');

    await expect(page.getByRole('heading', { name: 'Category Rules' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Rule' })).toBeVisible();
    await expect(page.getByText('0 rules', { exact: true })).toBeHidden();
  });

  test.fixme('a failed delete tells the user', {
    annotation: { type: 'issue', description: 'App bug: a failed add, edit or delete is an unhandled rejection with no message.' },
  }, async ({ page, api }) => {
    await open(page, api);
    const failed = api.delete('/api/categoryrules/:id', reply(503, { Code: 'retry_mutation' }));

    await button(page, 'Delete rule PARKIR').click();

    await expect.poll(() => failed.calls.length).toBe(1);
    await expect(ruleRow(page, 'PARKIR')).toBeVisible();
    await expect(page.getByRole('region', { name: /notifications/i }).getByText(/could not|failed/i).first()).toBeVisible();
  });

  test.fixme('the export request is signed in', {
    annotation: { type: 'issue', description: 'App bug: Export opens the API URL in a new tab without the access token, which the API requires.' },
  }, async ({ page, api, context }) => {
    await open(page, api);
    const authorization = new Promise<string | null>((resolve) => {
      context.on('request', (request) => {
        if (request.url().endsWith('/api/categoryrules/export') && request.method() === 'GET') void request.headerValue('authorization').then(resolve);
      });
    });
    api.get('/api/categoryrules/export', 'Keyword,Type,Category');

    await page.getByRole('button', { name: 'Export' }).click();

    expect(await authorization).toMatch(/^Bearer /);
  });

  test.fixme('editing shows the category the rule really has', {
    annotation: { type: 'issue', description: 'App bug: the edit list only holds the built-in categories, so a rule with any other one shows "Food & Dining".' },
  }, async ({ page, api }) => {
    await open(page, api, [{ ...KOPI, category: 'Coffee' }]);

    await button(page, 'Edit rule KOPI').click();

    await expect(openRow(page).getByRole('combobox').nth(1)).toHaveValue('Coffee');
  });
});
