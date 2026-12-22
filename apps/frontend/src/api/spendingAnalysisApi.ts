import { authenticatedFetch } from '@/api/authenticatedFetch';
const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:7208';

export interface VarianceDriver {
  category: string;
  currentMonthSpend: number;
  /** Average of the last three whole months. */
  trailingAvg: number;
  /** Average of the same days of the last three months; `delta` is measured against this. */
  usualToDate: number;
  delta: number;
  isOneOff: boolean;
}

export interface VarianceExplainer {
  currentMonthTotal: number;
  /** Average of the last three whole months. */
  trailingAvgTotal: number;
  /** Average of the same days of the last three months; `delta` is measured against this. */
  usualToDateTotal: number;
  /** Day of the month both sides of the comparison run through. */
  comparedThroughDay: number;
  delta: number;
  deltaPct: number;
  drivers: VarianceDriver[];
}

async function toJson<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  return res.json();
}

export const getVarianceExplainer = (accountId?: string): Promise<VarianceExplainer> =>
  authenticatedFetch(`${BASE}/api/spending-analysis/variance${accountId ? `?accountId=${encodeURIComponent(accountId)}` : ''}`).then(toJson<VarianceExplainer>);
