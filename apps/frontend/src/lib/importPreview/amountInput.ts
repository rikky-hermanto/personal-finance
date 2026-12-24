/** Indonesian style: dots only between groups of three, a comma before at most two decimals. */
const AMOUNT = /^(\d{1,3}(\.\d{3})+|\d+)(,\d{0,2})?$/;

/** Without grouping dots, so that deleting a digit never leaves a misplaced dot. */
export const formatAmountInput = (amount: number): string => (amount ? String(Math.abs(amount)).replace('.', ',') : '');

/** Returns 0 for anything with more than one reading, such as "1234.50"; a row with 0 cannot be submitted. */
export const parseAmountInput = (text: string): number => {
  const trimmed = text.trim();
  return AMOUNT.test(trimmed) ? Number(trimmed.replace(/\./g, '').replace(',', '.')) : 0;
};
