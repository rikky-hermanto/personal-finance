import type { CategoryRuleDto } from '@/api/categoryRulesApi';
import { reply, type FakeApi } from './fakeApi';

export const categoryRule = (over: Partial<CategoryRuleDto> & Pick<CategoryRuleDto, 'id' | 'keyword'>): CategoryRuleDto => ({
  type: 'Expense',
  category: 'Food & Dining',
  keywordLength: over.keyword.length,
  flow: null,
  ...over,
});

/** What the page may send: the server owns the id and the keyword length. */
type RuleWrite = Omit<CategoryRuleDto, 'id' | 'keywordLength'>;

/**
 * Category rules that behave like the real API: writes change what the next read returns, and an update
 * replaces every field, so a `flow` the page leaves out is cleared (update_cashflow_rule sets it to null).
 */
export function stubCategoryRules(api: FakeApi, initial: CategoryRuleDto[]) {
  let rules = [...initial];
  let nextId = 1000;
  const toRule = (id: number, write: RuleWrite): CategoryRuleDto => ({
    id,
    keyword: write.keyword.trim(),
    type: write.type,
    category: write.category,
    keywordLength: write.keyword.trim().length,
    flow: write.flow ?? null,
  });

  return {
    /** The rules as the server now holds them. */
    current: () => rules,
    list: api.get<CategoryRuleDto[]>('/api/categoryrules', () => rules),
    create: api.post<CategoryRuleDto>('/api/categoryrules', ({ body }) => {
      const created = toRule(nextId++, body as RuleWrite);
      rules = [...rules, created];
      return created;
    }),
    update: api.put<CategoryRuleDto>('/api/categoryrules/:id', ({ params, body }) => {
      const id = Number(params.id);
      if (!rules.some((rule) => rule.id === id)) return reply(404);
      const updated = toRule(id, body as RuleWrite);
      rules = rules.map((rule) => (rule.id === id ? updated : rule));
      return updated;
    }),
    remove: api.delete('/api/categoryrules/:id', ({ params }) => {
      const id = Number(params.id);
      if (!rules.some((rule) => rule.id === id)) return reply(404);
      rules = rules.filter((rule) => rule.id !== id);
      return reply(200);
    }),
  };
}
