/** Rupiah for display: whole rupiah, a real minus sign, and no line break between "Rp" and the number. */
const whole = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export type MoneyTone = 'in' | 'out' | 'neutral';

const digits = (amount: number): string => whole.format(Math.abs(Math.round(amount)));
const isNegative = (amount: number): boolean => Math.round(amount) < 0;

/** `Rp 1.250.000`, `−Rp 1.250.000` */
export const formatRp = (amount: number): string => `${isNegative(amount) ? '−' : ''}Rp\u00a0${digits(amount)}`;

/** For a change or a movement, where the direction matters: `+Rp 1.250.000`, `−Rp 1.250.000`, `Rp 0` */
export const formatSignedRp = (amount: number): string =>
  Math.round(amount) > 0 ? `+${formatRp(amount)}` : formatRp(amount);

/** For table cells whose header already says "rupiah": `1.250.000`, `−1.250.000`, `–` for nothing. */
export const formatRpCell = (amount: number): string =>
  Math.round(amount) === 0 ? '–' : `${isNegative(amount) ? '−' : ''}${digits(amount)}`;

/** An amount in the account's own currency. Another currency keeps its code, so it never reads as rupiah. */
export const formatMoney = (amount: number, currency: string): string =>
  currency === 'IDR'
    ? formatRp(amount)
    : `${amount < 0 ? '−' : ''}${currency}\u00a0${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Math.abs(amount))}`;

/** "Transfer", "Asset Transfer", or "Asset Trar" in rows imported from the owner's old spreadsheet. */
export const isTransferType = (type: string): boolean => /transfer|trar/i.test(type);

/** Transfers between own accounts are neither income nor spending, so they stay neutral. */
export const movementTone = (type: string, flow: string): MoneyTone =>
  isTransferType(type) ? 'neutral' : flow === 'CR' ? 'in' : 'out';

export const amountTone = (amount: number): MoneyTone =>
  Math.round(amount) === 0 ? 'neutral' : amount > 0 ? 'in' : 'out';

/** Text colours that pass 4.5:1 at 12px in both themes. */
export const TONE_TEXT: Record<MoneyTone, string> = {
  in: 'text-income',
  out: 'text-expense',
  neutral: 'text-muted-foreground',
};
