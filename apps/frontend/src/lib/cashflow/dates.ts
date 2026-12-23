/** English dates for the Cashflow tabs. Accepts `YYYY-MM-DD` or a timestamp and never shifts the day. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const parts = (date: string): [number, number, number] => {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  return [year, month, day];
};

/** `2026-10-25` from a date or timestamp: the key to group by. */
export const dayKey = (date: string): string => date.slice(0, 10);

/** `25 Oct 2026` */
export const formatDay = (date: string): string => {
  const [year, month, day] = parts(date);
  return year && month && day ? `${day} ${MONTHS[month - 1]} ${year}` : '—';
};

/** `25 Oct` */
export const formatDayShort = (date: string): string => {
  const [year, month, day] = parts(date);
  return year && month && day ? `${day} ${MONTHS[month - 1]}` : '—';
};

/** `Sun, 25 Oct 2026` */
export const formatDayHeading = (date: string): string => {
  const [year, month, day] = parts(date);
  if (!year || !month || !day) return '—';
  return `${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${formatDay(date)}`;
};
