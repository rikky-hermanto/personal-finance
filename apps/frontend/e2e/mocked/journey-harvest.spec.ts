import type { Harvest, Rhythm } from '@/types/Journey';
import { questBoard, stubJourney } from './support/journey';
import { stubShell } from './support/shell';
import { expect, reply, test, type FakeApi } from './support/test';

const harvest = (result: 'green' | 'red'): Harvest => ({
  month: '2026-09',
  title: 'September harvested',
  basis: 'Based on 4 of 5 accounts',
  accountsCovered: 4,
  accountsTotal: 5,
  result,
  // 4 of 5 accounts, so the real server adds the qualifier
  resultLine: `${result === 'red' ? 'Spending ran above income' : 'Spending stayed under income'} in the accounts you uploaded`,
  closing: 'Harvested. Your garden grew.',
  gardenBefore: 5,
  gardenAfter: 7,
  items: [
    { code: 'l2.count_your_cushion', glyph: '🪴', title: 'Count your cushion', line: 'You are covered for 1.4 months.', count: 1, completionIds: [41], isBackfill: false },
    { code: 'stars.spend_lt_income', glyph: '⭐', title: '⭐⭐ Spending under 89% of income', line: null, count: 1, completionIds: [42], isBackfill: false },
  ],
});

/** Serves the harvest until the app marks it seen, as the server does. */
function stubHarvest(api: FakeApi, initial: Harvest | null, rhythm: Rhythm = { current: 7, longest: 9 }) {
  stubShell(api);
  stubJourney(api);
  let current = initial;
  let release = () => {};
  const released = new Promise<void>((resolve) => { release = resolve; });
  const quests = api.get('/api/journey/quests', async () => {
    await released;
    return questBoard({ harvest: current, rhythm });
  });
  const seen = api.post('/api/journey/harvest/seen', () => {
    current = null;
    return reply(204);
  });
  return { quests, seen, release };
}

const heading = { name: 'Your Financial Journey' };

test('plays exactly the two completions, marks them seen once, and never replays after a reload', async ({ page, api }) => {
  test.slow(); // two page loads and the full five-second reveal; the local dev server needs the extra time
  const { quests, seen, release } = stubHarvest(api, harvest('green'));
  await page.goto('/journey');
  await expect(page.getByRole('heading', heading)).toBeVisible();
  release(); // only now, so a slow page load cannot use up the time the first card is alone

  const panel = page.getByRole('region', { name: 'Monthly harvest' });
  const cards = panel.getByRole('listitem').filter({ hasText: /Count your cushion|Spending under 89% of income/ });
  await expect(cards).toHaveCount(1);
  await expect(panel).toContainText('September harvested');
  await expect(panel).toContainText('Based on 4 of 5 accounts');
  await expect(cards).toHaveCount(2);
  await expect(panel.getByRole('button', { name: 'Done' })).toBeVisible();
  await expect(cards).toHaveCount(2);

  await expect.poll(() => seen.calls.length).toBe(1);
  expect(seen.calls[0].body).toEqual({ ids: [41, 42], month: '2026-09' });

  const before = quests.calls.length;
  await page.reload();
  await expect.poll(() => quests.calls.length).toBeGreaterThan(before);
  await expect(page.getByTestId('rhythm-line')).toBeVisible(); // the new board is on screen
  await expect(panel).toHaveCount(0);
  expect(seen.calls).toHaveLength(1);
});

test('coming back to Journey inside the app does not replay a harvest that was already seen', async ({ page, api }) => {
  const { quests, seen, release } = stubHarvest(api, harvest('green'));
  release();
  await page.goto('/journey');
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect.poll(() => seen.calls.length).toBe(1);

  // No page reload: the react-query cache survives this navigation.
  await page.getByRole('link', { name: /Achievements/ }).click();
  await expect(page).toHaveURL(/\/journey\/achievements$/);
  const before = quests.calls.length;
  await page.goBack();
  await expect(page.getByRole('heading', heading)).toBeVisible();
  await expect.poll(() => quests.calls.length).toBeGreaterThan(before);

  await expect(page.getByTestId('rhythm-line')).toBeVisible();
  await expect(page.getByTestId('harvest-panel')).toHaveCount(0);
  expect(seen.calls).toHaveLength(1);
});

test('Skip finishes at once and still marks everything seen', async ({ page, api }) => {
  const { seen, release } = stubHarvest(api, harvest('green'));
  release();
  await page.goto('/journey');
  // Clicking hovers the panel, which pauses the reveal, so only Skip can bring in the second card.
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByTestId('harvest-card')).toHaveCount(2);
  await expect.poll(() => seen.calls.length).toBe(1);
  expect(seen.calls[0].body).toEqual({ ids: [41, 42], month: '2026-09' });
});

test('does not block the page while it plays', async ({ page, api }) => {
  const { release } = stubHarvest(api, harvest('green'));
  release();
  await page.goto('/journey');
  await expect(page.getByTestId('harvest-panel')).toBeVisible();
  await page.getByRole('link', { name: /Achievements/ }).click();
  await expect(page).toHaveURL(/\/journey\/achievements$/);
});

test('a hidden tab neither advances the reveal nor marks it seen', async ({ page, api }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    const tab = window as unknown as { tabHidden: boolean };
    tab.tabHidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => tab.tabHidden });
  });
  const { seen, release } = stubHarvest(api, harvest('green'));
  release();
  await page.goto('/journey');
  const cards = page.getByTestId('harvest-card');
  await expect(cards).toHaveCount(1);

  // Far longer than both cards take to play: nothing may move while the tab is hidden.
  await page.clock.runFor(30_000);
  await expect(cards).toHaveCount(1);
  expect(seen.calls).toHaveLength(0);

  await page.evaluate(() => {
    (window as unknown as { tabHidden: boolean }).tabHidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(30_000);
  await expect(cards).toHaveCount(2);
  await expect.poll(() => seen.calls.length).toBe(1);
});

test('reduced motion shows all cards at once as static cards', async ({ page, api }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { seen, release } = stubHarvest(api, harvest('green'));
  await page.goto('/journey');
  await expect(page.getByRole('heading', heading)).toBeVisible();
  release();
  await expect(page.getByTestId('harvest-panel')).toBeVisible();
  // Read once, without waiting: the animated reveal ends in this same state a few seconds later.
  expect(await page.getByTestId('harvest-card').count()).toBe(2);
  expect(await page.getByRole('button', { name: 'Skip' }).count()).toBe(0);
  await expect(page.getByTestId('garden-count')).toHaveText('7');
  await expect.poll(() => seen.calls.length).toBe(1);
});

test('a red month keeps the neutral copy, no shame wording and no red styling', async ({ page, api }) => {
  const { release } = stubHarvest(api, harvest('red'));
  release();
  await page.goto('/journey');
  const panel = page.getByTestId('harvest-panel');
  await expect(panel).toContainText('Harvested. Your garden grew.');
  await expect(panel).toContainText('Spending ran above income');
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(panel.getByRole('button', { name: 'Done' })).toBeVisible();
  const text = (await panel.innerText()).toLowerCase();
  expect(text).not.toMatch(/\b(fail\w*|bad|worse|worst|wast\w*|shame\w*|guilt\w*|lazy|behind|late|lost|miss\w*|broke\w*|streak\w*|mistake\w*)\b/);
  await expect(panel.locator('[class*="red-"], [class*="destructive"], [class*="expense"]')).toHaveCount(0);
});

test('a restarted rhythm shows only the new count', async ({ page, api }) => {
  const { release } = stubHarvest(api, null, { current: 2, longest: 7 });
  release();
  await page.goto('/journey');
  await expect(page.getByTestId('rhythm-line')).toHaveText('Monthly rhythm · 2 months · longest 7 months');
});
