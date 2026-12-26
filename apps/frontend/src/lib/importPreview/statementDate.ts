/**
 * Statement dates hold the bank's own clock time marked as UTC (see StatementDate in the API). Reading one
 * through the browser's time zone moves an evening transaction to the next day in Jakarta, so these helpers
 * work on the date text and never convert.
 */
const DATE_PART = /^(\d{4})-(\d{2})-(\d{2})/;

export const DEFAULT_DATE_FORMAT = 'DD/MM/YYYY';

/** The format chosen in Settings, or the default that Settings shows before anything is chosen. */
export const getDateFormat = (): string => localStorage.getItem('pf_date_format') || DEFAULT_DATE_FORMAT;

/** The calendar day as YYYY-MM-DD, or '' when the text does not start with a date. */
export const toDateInput = (value: string): string => DATE_PART.exec(value)?.[0] ?? '';

/** Changes the day and keeps the clock time, which the duplicate check compares to the second. */
export const withDay = (value: string, day: string): string =>
  day && DATE_PART.test(value) ? day + value.slice(10) : day;

export const formatStatementDate = (value: string, format: string = getDateFormat()): string => {
  const day = toDateInput(value);
  if (!day) return '—';
  if (format === 'YYYY-MM-DD') return day;
  const date = new Date(`${day}T00:00:00Z`);
  if (format === 'MM/DD/YYYY') {
    return date.toLocaleDateString('en-US', { timeZone: 'UTC', month: '2-digit', day: '2-digit', year: 'numeric' });
  }
  return date.toLocaleDateString('id-ID', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
};
