/** The period buttons shared by Overview and Statements. The value is the API's `range`: 0 = this year, -1 = everything. */
export const PERIODS = [
  { value: 1, label: 'Last Month' },
  { value: 3, label: '3M' },
  { value: 6, label: '6M' },
  { value: 12, label: '1Y' },
  { value: 24, label: '2Y' },
  { value: 0, label: 'YTD' },
  { value: -1, label: 'All Time' },
] as const;
