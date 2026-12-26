/**
 * The API's "today" is the owner's calendar day in Asia/Jakarta (AppTimeProvider), while a CI runner's
 * clock is UTC. For seven hours a day the two dates differ, and on the last day of a month so do the months.
 */
const jakartaDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** "YYYY-MM" for the month `offset` months from the current one in Jakarta. */
export function jakartaMonth(offset: number, now = new Date()): string {
  const [year, month] = jakartaDay.format(now).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
}
