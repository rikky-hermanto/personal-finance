import { describe, expect, it } from 'vitest';
import { formatAmountInput, parseAmountInput } from './amountInput';

describe('parseAmountInput', () => {
  it.each([
    ['1234,5', 1234.5], ['1234,', 1234], ['75.250,25', 75250.25], ['50.000', 50000], ['1.500.000', 1500000], [' 10 ', 10],
  ])('reads %s', (text, expected) => expect(parseAmountInput(text)).toBe(expected));

  it.each(['1234.50', '1.5', '1,234.50', '1,234', '-5', '1e5', '', 'abc'])('gives 0 for %s, so the row cannot be submitted', text =>
    expect(parseAmountInput(text)).toBe(0));
});

describe('formatAmountInput', () => {
  it.each([-75250.25, 0.5, 10500000.5, 50000])('keeps every decimal of %s', amount =>
    expect(parseAmountInput(formatAmountInput(amount))).toBe(Math.abs(amount)));

  it('is empty when there is no amount', () => expect(formatAmountInput(0)).toBe(''));
});
