import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { getMonthClose, type BucketsResponse, type MonthClose as MonthCloseData } from '@/api/bucketsApi';
import { PlanRow, SavingsSlider, Title, Track } from '@/components/buckets/PlanRows';
import { PRIMARY_BUTTON, QUIET_BUTTON } from '@/components/buckets/styles';
import { Skeleton } from '@/components/ui/skeleton';
import { formatRp } from '@/lib/cashflow/money';
import { formatMonthDay } from '@/lib/cashflow/upNext';

interface MonthCloseProps {
  data: BucketsResponse;
  saving: boolean;
  onSave: (amount: number, onDone: () => void) => void;
  /** Leaves the month close and shows the new month. */
  onDismiss: () => void;
}

/** The first days of a month look back at the one that just ended. */
export const MonthClose = ({ data, saving, onSave, onDismiss }: MonthCloseProps) => {
  const { data: close, isLoading, refetch } = useQuery({
    queryKey: ['buckets', 'month-close'],
    queryFn: getMonthClose,
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading last month" className="space-y-4">
        <Skeleton className="bg-foreground/10 h-8 w-64" />
        <Skeleton className="bg-foreground/10 h-4 w-full max-w-sm" />
      </div>
    );
  }
  if (!close) {
    return (
      <div role="alert">
        <Title>Last month</Title>
        <p className="mt-2 text-sm text-muted-foreground">Could not load last month.</p>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={() => refetch()} className={PRIMARY_BUTTON}>Try again</button>
          <button type="button" onClick={onDismiss} className={QUIET_BUTTON}>Show this month</button>
        </div>
      </div>
    );
  }
  return <CloseDetail close={close} data={data} saving={saving} onSave={onSave} onDismiss={onDismiss} />;
};

/** The API calls a month with no bills "all paid", with a streak of 0. That is nothing checked, not a pass. */
const billsSentence = (close: MonthCloseData): string => {
  if (!close.allCommittedPaid) return 'Some bills had no payment.';
  if (close.committedStreakMonths === 0) return 'No regular bills to check.';
  return close.committedStreakMonths === 1
    ? 'Every bill was paid.'
    : `Every bill was paid, ${close.committedStreakMonths} months running.`;
};

const CloseDetail = ({ close, data, saving, onSave, onDismiss }: MonthCloseProps & { close: MonthCloseData }) => {
  const [draft, setDraft] = useState(close.suggestedNextFuture);
  const allPaid = close.allCommittedPaid && close.committedStreakMonths > 0;
  return (
    <>
      <Title>How {close.monthLabel} went</Title>
      <p className="mt-2 flex items-start gap-2 text-2xl font-semibold leading-tight tracking-tight text-foreground">
        {allPaid && <Check aria-hidden="true" className="mt-1 h-5 w-5 flex-shrink-0 text-income" />}
        {billsSentence(close)}
      </p>

      <div className="mt-8 flex flex-col gap-6">
        <div>
          <PlanRow name="Savings" amount={formatRp(close.futureActual)} note={`Planned ${formatRp(close.futurePlanned)}`} />
          {close.futurePlanned > 0 && <div className="mt-4"><Track pct={(close.futureActual / close.futurePlanned) * 100} tone="bg-success" /></div>}
          {close.transfers.length > 0 && (
            <div className="mt-4 rounded-lg bg-secondary/40 px-4 py-3">
              <p className="text-xs font-medium text-foreground">What we found across your accounts</p>
              <ul className="mt-2">
                {close.transfers.map((transfer, i) => (
                  <li key={i} className="flex items-baseline gap-4 py-1 text-xs">
                    <span className="whitespace-nowrap text-muted-foreground">{formatMonthDay(transfer.date)}</span>
                    <span className="min-w-0 flex-1 text-foreground">{transfer.from ? `${transfer.from} to ${transfer.to}` : transfer.to}</span>
                    <span className="whitespace-nowrap font-data text-foreground">{formatRp(transfer.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <PlanRow
          name="Free"
          amount={formatRp(close.freeSpent)}
          note={close.freeOverBy > 0
            ? <span className="font-medium text-expense">{formatRp(close.freeOverBy)} over the {formatRp(close.freeBudget)} budget</span>
            : `Within the ${formatRp(close.freeBudget)} budget`}
        >
          {close.freeOverBy > 0 && close.biggestDriverCategory && (
            <p className="mt-1 text-xs text-muted-foreground">
              {close.biggestDriverCategory} rose the most: {formatRp(close.biggestDriverAmount)}, usually {formatRp(close.biggestDriverUsual)}.
            </p>
          )}
        </PlanRow>
      </div>

      <div className="mt-6 rounded-lg bg-secondary/40 p-4">
        <SavingsSlider data={data} value={draft} onChange={setDraft} />
        <div className="mt-4 flex gap-2">
          <button type="button" disabled={saving} onClick={() => onSave(draft, onDismiss)} className={PRIMARY_BUTTON}>{saving ? 'Saving…' : 'Use this from now on'}</button>
          <button type="button" disabled={saving} onClick={onDismiss} className={QUIET_BUTTON}>Later</button>
        </div>
      </div>
    </>
  );
};
