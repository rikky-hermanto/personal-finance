import type { IndicatorScore, JourneyState, QuestBoard, QuestCard } from '@/types/Journey';
import type { FakeApi } from './fakeApi';

export const indicator = (
  code: string,
  level: IndicatorScore['level'],
  score: number,
  over: Partial<IndicatorScore> = {},
): IndicatorScore => ({
  code,
  level,
  score,
  rawValue: null,
  status: score >= 70 ? 'achieved' : 'in_progress',
  displayName: code,
  description: '',
  stars: 0,
  ...over,
});

/** L1 cleared, working on L2 with the emergency fund short and debts not evaluated, L3 to L5 locked. */
export const journeyState = (over: Partial<JourneyState> = {}): JourneyState => ({
  currentLevel: 2,
  totalScore: 43.5,
  levelScores: { L1: 82, L2: 48, L3: 0, L4: 0, L5: 0 },
  indicators: [
    indicator('spend_lt_income', 'L1', 82, { stars: 2 }),
    indicator('liquid_savings_ratio', 'L2', 48, { stars: 1 }),
    indicator('manageable_dti', 'L2', 0, { status: 'no_data' }),
    indicator('savings_rate', 'L3', 0, { status: 'no_data' }),
  ],
  achievements: [{ code: 'graduated_l1', name: 'Level 1 Cleared', unlockedAt: '2026-08-15T05:00:00Z' }],
  lastComputedAt: '2026-10-05T05:00:00Z',
  ...over,
});

export const questCard = (over: Partial<QuestCard> = {}): QuestCard => ({
  code: 'l1.sort_the_pile',
  kind: 'discovery',
  title: 'Sort the mystery pile',
  why: 'Give your top five merchants a category.',
  progress: null,
  deeplink: '/settings/categories',
  ...over,
});

export const questBoard = (over: Partial<QuestBoard> = {}): QuestBoard => ({
  catalogVersion: 1,
  workingLevel: 'L2',
  focus: null,
  offers: [questCard()],
  levelGoal: null,
  harvest: null,
  rhythm: { current: 0, longest: 0 },
  ...over,
});

/** Stubs the two reads the Journey page makes. */
export function stubJourney(api: FakeApi, { state = journeyState(), board = questBoard() } = {}) {
  return {
    state: api.get<JourneyState>('/api/journey/state', state),
    quests: api.get<QuestBoard>('/api/journey/quests', board),
  };
}
