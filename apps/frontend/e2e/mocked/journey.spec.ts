import type { JourneyState, NoDebtsConfirmation, QuestBoard } from '@/types/Journey';
import { indicator, journeyState, questBoard, questCard, stubJourney } from './support/journey';
import { stubShell } from './support/shell';
import { expect, reply, test } from './support/test';

const heading = { name: 'Your Financial Journey' };

test.beforeEach(({ api }) => {
  stubShell(api);
  stubJourney(api);
});

test('opens on the pyramid, with the score and status of all five levels', async ({ page }) => {
  await page.goto('/journey');
  await expect(page.getByRole('heading', heading)).toBeVisible();
  await expect(page.getByText('Level 2 · Score 43.5 / 100')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Pyramid' })).toBeChecked();
  await expect(page.getByRole('img', { name: /^Financial pyramid/ })).toHaveAccessibleName(
    'Financial pyramid. L1 Foundations, 82 of 100, cleared. L2 Defense, 48 of 100, in progress. '
    + 'L3 Growth, not evaluated, locked. L4 Freedom, not evaluated, locked. L5 Legacy, not evaluated, locked.',
  );
});

test('the plant view shows the garden and the trail, and is remembered after a reload', async ({ page }) => {
  await page.goto('/journey');
  await page.getByRole('radio', { name: 'Growing plant' }).click();

  // L2 at 48 is one growth stage in; the default species draws sprite sheet 3.
  const plant = page.getByRole('button', { name: 'Defense, stage 1 of 3. Shake the plant' });
  await expect(plant).toBeVisible();
  await expect(plant.locator('span').first()).toHaveCSS('background-image', /garden\/l3-stage-1\.png/);

  const levels = page.getByRole('list', { name: 'Journey levels' }).getByRole('listitem');
  await expect(levels).toHaveText([/L1 · Foundations.*82/, /L2 · Defense.*48/, /L3 · Growthup next.*Not evaluated/, /L4 · Freedom.*Not evaluated/, /L5 · Legacy.*Not evaluated/]);

  await page.reload();
  await expect(plant).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Growing plant' })).toBeChecked();
});

test('the level card shows how far each habit is from cleared', async ({ page, api }) => {
  api.get<JourneyState>('/api/journey/state', journeyState({
    currentLevel: 1,
    levelScores: { L1: 58, L2: 0, L3: 0, L4: 0, L5: 0 },
    indicators: [indicator('spend_lt_income', 'L1', 58), indicator('manageable_dti', 'L2', 0, { status: 'no_data' })],
  }));
  await page.goto('/journey');
  const card = page.getByRole('region', { name: 'L1 Foundations' });
  await expect(card).toContainText('One habit away from clearing Foundations.');
  await expect(card.getByRole('img', { name: '58 of 100' })).toBeVisible();
  await expect(card).toContainText('Spending under income');
  await expect(card).toContainText('12 to clear');
});

test('a habit without data says so and links to where to add it', async ({ page, api }) => {
  api.get('/api/liabilities', []);
  api.get('/api/assets', []);
  api.get<NoDebtsConfirmation>('/api/journey/no-debts', { confirmedAt: null });
  await page.goto('/journey');
  const card = page.getByRole('region', { name: 'L2 Defense' });
  await expect(card.getByRole('img', { name: / of 100$/ })).toHaveCount(1); // only the habit that has a score
  await card.getByRole('link', { name: 'Not evaluated · update your debts' }).click();
  await expect(page).toHaveURL(/\/assets\/liabilities$/);
});

// App bug: the labels in src/utils/journeyLabels.ts are keyed by codes the API does not send, so the raw code shows.
test.fixme('L2 habits use their product headlines, not the indicator codes', async ({ page }) => {
  await page.goto('/journey');
  const card = page.getByRole('region', { name: 'L2 Defense' });
  await expect(card).toContainText('3-month emergency fund');
  await expect(card).toContainText('Manageable debt level');
});

// App bug: the dots scroll to #tier-card-L*, and nothing on the page has that id any more.
test.fixme('a level dot scrolls to that level', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto('/journey');
  await page.getByRole('radio', { name: 'Growing plant' }).click();
  const legacy = page.getByRole('listitem').filter({ hasText: 'L5 · Legacy' });
  await expect(legacy).not.toBeInViewport();
  await page.getByRole('button', { name: 'L5', exact: true }).click();
  await expect(legacy).toBeInViewport();
});

test('the level card opens the module for the current level', async ({ page, api }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  api.get('/api/accounts/institutions', []);
  await page.goto('/journey');
  await page.getByRole('link', { name: 'Open Assets' }).click();
  await expect(page).toHaveURL(/\/assets\/accounts$/);
});

// App bug: below about 1600 px the pyramid drawing spills over the level card and covers this link.
test.fixme('the level card link can be clicked on a laptop-sized screen', async ({ page, api }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  api.get('/api/accounts/institutions', []);
  await page.goto('/journey');
  await page.getByRole('link', { name: 'Open Assets' }).click();
  await expect(page).toHaveURL(/\/assets\/accounts$/);
});

test('quests can be focused and put off', async ({ page, api }) => {
  const debts = questCard({ code: 'l2.map_your_debts', title: 'Map your debts', why: 'Record what you owe.', deeplink: '/assets/liabilities' });
  const pile = questCard();
  api.get<QuestBoard>('/api/journey/quests', questBoard({ offers: [pile, debts] }));
  const focus = api.post<QuestBoard>('/api/journey/quests/:code/focus', questBoard({ focus: debts, offers: [pile] }));
  const snooze = api.post<QuestBoard>('/api/journey/quests/:code/snooze', questBoard({ focus: debts, offers: [] }));
  await page.goto('/journey');

  await expect(page.getByRole('heading', { name: 'Active Quests' })).toBeVisible();
  await expect(page.getByText('Sort the mystery pile')).toBeVisible();
  await page.getByRole('button', { name: 'Focus', exact: true }).nth(1).click();
  await expect(page.getByRole('button', { name: 'Focused' })).toBeDisabled();
  expect(focus.calls.map((call) => call.params.code)).toEqual(['l2.map_your_debts']);

  // The focused quest moved to the front, so the second card is now the pile.
  await page.getByRole('button', { name: 'Not now' }).nth(1).click();
  await expect(page.getByText('Sort the mystery pile')).toHaveCount(0);
  await expect(page.getByText('Map your debts')).toBeVisible();
  expect(snooze.calls.map((call) => call.params.code)).toEqual(['l1.sort_the_pile']);
});

test('Recalculate asks the server once and shows the new score', async ({ page, api }) => {
  const recalculate = api.post<JourneyState>('/api/journey/recalculate', journeyState({ totalScore: 51.2 }));
  await page.goto('/journey');
  await page.getByRole('button', { name: 'Recalculate' }).click();
  await expect(page.getByText('Level 2 · Score 51.2 / 100')).toBeVisible();
  expect(recalculate.calls).toHaveLength(1);
});

test('Achievements lists what is unlocked', async ({ page }) => {
  await page.goto('/journey');
  await page.getByRole('link', { name: 'Achievements (1)' }).click();
  await expect(page).toHaveURL(/\/journey\/achievements$/);
  await expect(page.getByRole('heading', { name: 'Achievements' })).toBeVisible();
  await expect(page.getByText('1 / 7 unlocked')).toBeVisible();
  await expect(page.getByText('8/15/2026')).toHaveCount(1); // only the unlocked one has a date
});

test('the activity streak covers the last 12 weeks', async ({ page, api }) => {
  const transactions = api.get('/api/transactions', { items: [], total: 0, page: 1, pageSize: 1000 });
  await page.goto('/journey');
  await expect(page.getByText('Activity Streak')).toBeVisible();
  await expect.poll(() => transactions.calls.length).toBeGreaterThan(0);
  const { query } = transactions.calls[0];
  const days = (Date.parse(query.get('to')!) - Date.parse(query.get('from')!)) / 86_400_000;
  expect(days).toBe(83); // 84 days, both ends included
});

test('when scores cannot be loaded it says so, and Calculate now recovers', async ({ page, api }) => {
  api.get('/api/journey/state', reply(500, { title: 'boom' }));
  const recalculate = api.post<JourneyState>('/api/journey/recalculate', journeyState());
  await page.goto('/journey');

  // react-query retries three times, about seven seconds in all, before it gives up.
  await expect(page.getByText('Could not load journey data.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', heading)).toHaveCount(0);

  await page.getByRole('button', { name: 'Calculate now' }).click();
  await expect(page.getByRole('heading', heading)).toBeVisible();
  expect(recalculate.calls).toHaveLength(1);
});

// App bug: a failed request falls through to the "nothing to do" text.
test.fixme('quests that cannot be loaded are not reported as nothing to do', async ({ page, api }) => {
  const quests = api.get('/api/journey/quests', reply(500, { title: 'boom' }));
  await page.goto('/journey');
  await expect.poll(() => quests.calls.length, { timeout: 20_000 }).toBe(4);
  await expect(page.getByRole('heading', { name: 'Active Quests' })).toBeVisible();
  await expect(page.getByText('Nothing to suggest right now.')).toHaveCount(0);
});

test('a new account shows levels as not evaluated, never as a zero score', async ({ page, api }) => {
  api.get<JourneyState>('/api/journey/state', journeyState({
    currentLevel: 1,
    totalScore: 0,
    levelScores: { L1: 0, L2: 0, L3: 0, L4: 0, L5: 0 },
    indicators: [
      indicator('spend_lt_income', 'L1', 0, { status: 'no_data' }),
      indicator('liquid_savings_ratio', 'L2', 0, { status: 'no_data' }),
    ],
    achievements: [],
  }));
  api.get<QuestBoard>('/api/journey/quests', questBoard({
    workingLevel: 'L1',
    offers: [],
    levelGoal: { level: 'L1', title: 'Clear Foundations', notEvaluated: true, gaps: [] },
  }));
  await page.goto('/journey');

  await expect(page.getByRole('img', { name: /^Financial pyramid\. L1 Foundations, not evaluated, in progress\./ })).toBeVisible();
  const card = page.getByRole('region', { name: 'L1 Foundations' });
  await expect(card).toContainText('Foundations is not scored yet. Add data to start.');
  await expect(card.getByRole('img', { name: / of 100$/ })).toHaveCount(0);
  await expect(page.getByText('Not scored yet, add data to start.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Achievements (0)' })).toBeVisible();
});
