/** Amounts arrive as JSON numbers with up to two decimals. Adding whole cents keeps the sum exact (FIN-01). */
export const toCents = (amount: number): number => Math.round(amount * 100);

export const sumRupiah = (amounts: number[]): number =>
  amounts.reduce((total, amount) => total + toCents(amount), 0) / 100;
