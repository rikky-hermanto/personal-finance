import { describe, expect, it } from 'vitest';
import { ArrowLeftRight, CreditCard, PawPrint, Tag, Wallet, TrendingUp } from 'lucide-react';
import { amountTone, formatRp, formatRpCell, formatSignedRp, movementTone } from './money';
import { dayKey, formatDay, formatDayHeading, formatDayShort } from './dates';
import { categoryIcon } from './categoryIcon';

const NBSP = '\u00a0';

describe('money', () => {
  it('shows whole rupiah with a minus sign and no break after Rp', () => {
    expect(formatRp(1250000)).toBe(`Rp${NBSP}1.250.000`);
    expect(formatRp(-1250000.4)).toBe(`−Rp${NBSP}1.250.000`);
  });

  it('never shows a signed zero', () => {
    expect(formatRp(-0.4)).toBe(`Rp${NBSP}0`);
    expect(formatSignedRp(0.4)).toBe(`Rp${NBSP}0`);
    expect(formatSignedRp(5000)).toBe(`+Rp${NBSP}5.000`);
    expect(formatSignedRp(-5000)).toBe(`−Rp${NBSP}5.000`);
  });

  it('shows a dash for an empty table cell', () => {
    expect(formatRpCell(0)).toBe('–');
    expect(formatRpCell(-2000)).toBe('−2.000');
  });

  it('keeps transfers neutral whichever way they flow', () => {
    expect(movementTone('Transfer', 'CR')).toBe('neutral');
    expect(movementTone('Income', 'CR')).toBe('in');
    expect(movementTone('Expense', 'DB')).toBe('out');
    expect([amountTone(10), amountTone(-10), amountTone(0)]).toEqual(['in', 'out', 'neutral']);
  });
});

describe('dates', () => {
  it('reads the calendar day as written, with or without a time', () => {
    expect(dayKey('2026-10-25T00:00:00+00:00')).toBe('2026-10-25');
    expect(formatDay('2026-10-25T00:00:00')).toBe('25 Oct 2026');
    expect(formatDayShort('2026-09-01')).toBe('1 Sep');
    expect(formatDayHeading('2026-10-25')).toBe('Sun, 25 Oct 2026');
  });

  it('shows a dash for something that is not a date', () => {
    expect(formatDay('')).toBe('—');
  });
});

describe('categoryIcon', () => {
  it('prefers the specific word', () => {
    expect(categoryIcon('Credit Card')).toBe(CreditCard);
    expect(categoryIcon('Vet and Dog')).toBe(PawPrint);
    expect(categoryIcon('Saving Interest')).toBe(Wallet);
    expect(categoryIcon('Savings Transfer')).toBe(TrendingUp);
    expect(categoryIcon('Bank Transfer')).toBe(ArrowLeftRight);
  });

  it('does not match inside another word', () => {
    expect(categoryIcon('Education')).not.toBe(PawPrint); // contains "cat"
  });

  it('falls back to a tag', () => {
    expect(categoryIcon('Untracked Category')).toBe(Tag);
  });
});
