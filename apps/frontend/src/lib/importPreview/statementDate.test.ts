import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatStatementDate, getDateFormat, toDateInput, withDay } from './statementDate';

describe('statement dates', () => {
  // Late evening is the next day in Jakarta if the browser's zone is applied; early morning is the day before in New York.
  it.each(['2026-10-05T23:30:00Z', '2026-10-05T00:10:00', '2026-10-05T02:00:00+00:00', '2026-10-05'])('keeps the day of %s', value => {
    expect(toDateInput(value)).toBe('2026-10-05');
    expect(formatStatementDate(value, 'YYYY-MM-DD')).toBe('2026-10-05');
    expect(formatStatementDate(value, 'MM/DD/YYYY')).toBe('10/05/2026');
    expect(formatStatementDate(value, 'DD/MM/YYYY')).toMatch(/^0?5 Okt 2026$/);
  });

  it('keeps the clock time when the day is edited', () => {
    expect(withDay('2026-10-05T23:30:15Z', '2026-10-04')).toBe('2026-10-04T23:30:15Z');
    expect(withDay('', '2026-10-04')).toBe('2026-10-04');
    expect(withDay('2026-10-05T23:30:15Z', '')).toBe('');
  });

  it('shows a dash for text that is not a date', () => expect(formatStatementDate('05/10/2026', 'DD/MM/YYYY')).toBe('—'));
});

describe('getDateFormat', () => {
  const stored = new Map<string, string>();
  beforeEach(() => vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null }));
  afterEach(() => { vi.unstubAllGlobals(); stored.clear(); });

  it('falls back to the format Settings shows, then follows the saved one', () => {
    expect(getDateFormat()).toBe('DD/MM/YYYY');
    stored.set('pf_date_format', 'MM/DD/YYYY');
    expect(getDateFormat()).toBe('MM/DD/YYYY');
  });
});
