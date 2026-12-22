import { useState } from 'react';
import type { MonthEnd } from '@/lib/cashflow/accountActivity';
import { formatDay } from '@/lib/cashflow/dates';
import { formatRp } from '@/lib/cashflow/money';
import { cn } from '@/lib/utils';

const CHART_HEIGHT = 120;
const MIN_BAR_HEIGHT = 2;

const monthLabel = (month: string, style: 'short' | 'long'): string =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: style,
    ...(style === 'long' && { year: 'numeric' as const }),
    timeZone: 'UTC',
  });

interface MonthEndChartProps {
  ends: MonthEnd[];
  /** The day of the account's last transaction: the newest bar is the balance on that day, not at the end of its month. */
  lastDay: string;
}

export const MonthEndChart = ({ ends, lastDay }: MonthEndChartProps) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const shown = hovered ?? ends.length - 1;
  const when = (index: number) => (index === ends.length - 1 ? formatDay(lastDay) : monthLabel(ends[index].month, 'long'));

  // Overdrawn months hang below the line, on the same scale.
  const above = Math.max(0, ...ends.map((end) => end.balance));
  const below = Math.max(0, ...ends.map((end) => -end.balance));
  const scale = CHART_HEIGHT / (above + below || 1);
  const barHeight = (amount: number) => (amount > 0 ? Math.max(MIN_BAR_HEIGHT, amount * scale) : 0);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 className="text-sm font-semibold text-foreground">Balance at month end</h4>
        <p className="text-xs text-muted-foreground">
          {when(shown)} <span className="font-data text-foreground">{formatRp(ends[shown].balance)}</span>
        </p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Worked out from your transactions.</p>
      <div className="mt-4 flex" onMouseLeave={() => setHovered(null)}>
        {ends.map((end, index) => (
          <button
            key={end.month}
            type="button"
            aria-label={`${when(index)}: ${formatRp(end.balance)}`}
            onMouseEnter={() => setHovered(index)}
            onFocus={() => setHovered(index)}
            onBlur={() => setHovered(null)}
            className={cn(
              'min-w-0 flex-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              hovered !== null && hovered !== index && '[&_.bar]:opacity-60',
            )}
          >
            <span className="flex items-end justify-center border-b border-foreground/20" style={{ height: above * scale }}>
              <span className="bar w-[56%] max-w-8 rounded-t bg-success" style={{ height: barHeight(end.balance) }} />
            </span>
            {below > 0 && (
              <span className="flex items-start justify-center" style={{ height: below * scale }}>
                <span className="bar w-[56%] max-w-8 rounded-b bg-destructive" style={{ height: barHeight(-end.balance) }} />
              </span>
            )}
            <span className={cn('mt-2 block truncate text-xs', index === shown ? 'font-medium text-foreground' : 'text-muted-foreground')}>
              {monthLabel(end.month, 'short')}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
