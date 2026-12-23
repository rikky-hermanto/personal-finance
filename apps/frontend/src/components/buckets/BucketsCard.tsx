import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  demoteCommittedItem, getBuckets, setFuturePlan,
  type BucketsResponse, type CommittedItem, type WaterfallResult,
} from '@/api/bucketsApi';
import { MonthClose } from '@/components/buckets/MonthClose';
import { Bills, PlanRow, PlanRows, SavingsSlider, Title, Track, type BillActions } from '@/components/buckets/PlanRows';
import { FOCUS, PRIMARY_BUTTON } from '@/components/buckets/styles';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { todayIso } from '@/lib/accounts';
import { formatDay, formatDayShort } from '@/lib/cashflow/dates';
import { formatRp } from '@/lib/cashflow/money';
import {
  dailyFigure, daysToGo, MIN_MONTHS_FOR_DAILY, projectedOver, recentDailySpend, selectPlanState, TRAILING_MONTHS,
} from '@/lib/cashflow/spendPulse';
import { formatMonthDay } from '@/lib/cashflow/upNext';
import { cn } from '@/lib/utils';

const TEXT = 'mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground';
const HERO = 'mt-2 text-3xl font-semibold leading-tight tracking-tight';
const WATCH_NAMES_SHOWN = 3;

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

const BucketsCard = () => {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [closeDismissed, setCloseDismissed] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['buckets'],
    queryFn: getBuckets,
    staleTime: 60_000,
  });

  const savePlan = useMutation({
    mutationFn: setFuturePlan,
    onSuccess: () => {
      toast({ title: 'Savings amount saved' });
      return queryClient.invalidateQueries({ queryKey: ['buckets'] });
    },
    onError: () => toast({ title: 'Could not save the amount', description: 'Nothing was changed. Try again.', variant: 'destructive' }),
  });

  const moveToFree = useMutation({
    mutationFn: (item: CommittedItem) => demoteCommittedItem(item.key),
    onSuccess: (_result, item) => {
      toast({ title: 'Moved to Free', description: item.name });
      return queryClient.invalidateQueries({ queryKey: ['buckets'] });
    },
    onError: (_error, item) => toast({ title: 'Could not move the bill', description: item.name, variant: 'destructive' }),
  });

  if (isLoading) {
    return (
      <section className="pf-card p-6" aria-label="Left to spend">
        <div role="status" aria-label="Loading your plan" className="space-y-4">
          <Skeleton className="bg-foreground/10 h-4 w-36" />
          <Skeleton className="bg-foreground/10 h-9 w-48" />
          <Skeleton className="bg-foreground/10 h-4 w-full max-w-sm" />
          <Skeleton className="bg-foreground/10 h-2 w-full" />
        </div>
      </section>
    );
  }

  if (!data) {
    return (
      <section className="pf-card p-6" aria-label="Left to spend">
        <Title>Left to spend</Title>
        <div role="alert">
          <p className={TEXT}>Could not load your plan.</p>
          <button type="button" onClick={() => refetch()} className={cn('mt-2 rounded-md text-sm font-medium text-foreground hover:opacity-70', FOCUS)}>Try again</button>
        </div>
      </section>
    );
  }

  const state = selectPlanState(data, { skipClose: closeDismissed });
  const bills: BillActions = { onMoveToFree: (item) => moveToFree.mutate(item), moving: moveToFree.isPending };
  const save = (amount: number, onDone: () => void) => savePlan.mutate(amount, { onSuccess: onDone });
  const rows = <PlanRows data={data} saving={savePlan.isPending} onSave={save} {...bills} />;

  let body: ReactNode;
  switch (state) {
    case 'learning':
      body = <Learning data={data} bills={bills} />;
      break;
    case 'setup':
      body = <Setup data={data} bills={bills} saving={savePlan.isPending} onSave={save} />;
      break;
    case 'shortfall':
      body = <Shortfall data={data} result={data.shortfall!} bills={bills} />;
      break;
    case 'close':
      body = <MonthClose data={data} saving={savePlan.isPending} onSave={save} onDismiss={() => setCloseDismissed(true)} />;
      break;
    case 'daily-variable':
      body = <><Runway data={data} />{rows}</>;
      break;
    case 'forecast':
      body = <><Forecast data={data} />{rows}</>;
      break;
    case 'exhausted':
      body = <><Exhausted data={data} />{rows}</>;
      break;
    default:
      body = <><Daily data={data} />{rows}</>;
  }

  const showsWatch = state !== 'close' && state !== 'learning' && data.watchCategories.length > 0;
  const watchMore = data.watchCategories.length - WATCH_NAMES_SHOWN;
  return (
    <section className="pf-card p-6" aria-label="Left to spend">
      {body}
      {state !== 'close' && (
        <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
          Worked out from your transaction categories over the last three months.
          {data.items.length > 0 && ' If a bill is in the wrong place, move it above.'}
          {showsWatch && ` Spending that changes a lot from month to month: ${data.watchCategories.slice(0, WATCH_NAMES_SHOWN).join(', ')}${watchMore > 0 ? ` and ${watchMore} more` : ''}.`}
        </p>
      )}
      {isError && <p role="alert" className="mt-4 text-xs text-muted-foreground">Could not refresh. These are the last figures loaded.</p>}
    </section>
  );
};

interface StateProps {
  data: BucketsResponse;
}

const isLastDay = (data: BucketsResponse): boolean => data.day >= data.daysInMonth;

const Daily = ({ data }: StateProps) => {
  const left = data.freeBudget - data.freeSpent;
  const days = daysToGo(data);
  return (
    <>
      <Title>Left to spend per day</Title>
      <p className="mt-2 font-data text-4xl font-semibold leading-none tracking-tight text-foreground">{formatRp(dailyFigure(left, days))}</p>
      <p className={TEXT}>
        {formatRp(left)} is left for {isLastDay(data) ? 'today, the last day of the month' : days === 1 ? 'the last day of the month' : `the last ${days} days of the month`}.
      </p>
    </>
  );
};

const Forecast = ({ data }: StateProps) => {
  const left = data.freeBudget - data.freeSpent;
  const days = daysToGo(data);
  const pace = recentDailySpend(data);
  const lasts = Math.floor(left / pace);
  return (
    <>
      <Title>At your current pace</Title>
      <p className={cn(HERO, 'font-data text-expense')}>{formatRp(projectedOver(data))} over</p>
      <p className={TEXT}>
        You spent about {formatRp(pace)} a day this past week. {formatRp(left)} is left for {plural(days, 'day')}
        {lasts >= 1 ? `, enough for ${plural(lasts, 'day')} at that pace` : ', less than one day at that pace'}.
      </p>
      <p className={TEXT}>Spend {formatRp(dailyFigure(left, days))} a day or less and the month still fits.</p>
    </>
  );
};

const Exhausted = ({ data }: StateProps) => {
  const left = data.freeBudget - data.freeSpent;
  const time = isLastDay(data) ? 'This is the last day of the month.' : `${plural(daysToGo(data), 'day')} to go.`;
  return (
    <>
      <Title>Free money this month</Title>
      <p className={cn(HERO, 'font-data text-expense')}>{left < 0 ? `${formatRp(-left)} over` : 'All used'}</p>
      <p className={TEXT}>
        {time}{' '}
        {data.freeBudget <= 0
          ? 'Commitments and savings already take all of your usual income, so nothing was left to spend freely.'
          : 'Commitments and savings were set aside first, so only day-to-day spending went over.'}
        {data.biggestDriverCategory &&
          ` ${data.biggestDriverCategory} rose the most: ${formatRp(data.biggestDriverAmount)}, usually ${formatRp(data.biggestDriverUsual)} a month.`}
      </p>
    </>
  );
};

/** With income that swings, a daily allowance would mislead, so the card shows how long savings last. */
const Runway = ({ data }: StateProps) => {
  const now = data.emergencyFund.now;
  const days = data.committed > 0 ? Math.floor(now / (data.committed / data.daysInMonth)) : 0;
  const until = new Date();
  until.setDate(until.getDate() + days);
  const reason = `Your income changes by ${Math.round(data.incomeVariancePct * 100)}% from month to month, so this shows how long your savings last, not a daily amount.`;
  if (data.committed <= 0 || days < 1) {
    return (
      <>
        <Title>Bills covered until</Title>
        <p className={cn(HERO, 'text-foreground')}>{data.committed <= 0 ? 'No regular bills found' : 'Not covered yet'}</p>
        <p className={TEXT}>
          {data.committed > 0 && `Your savings accounts show ${formatRp(now)}, less than one day of the ${formatRp(data.committed)} of monthly bills. `}
          {reason}
        </p>
      </>
    );
  }
  return (
    <>
      <Title>Bills covered until</Title>
      <p className={cn(HERO, 'font-data text-foreground')}>{formatDay(todayIso(until))}</p>
      <p className={TEXT}>
        {formatRp(now)} in savings accounts covers {formatRp(data.committed)} of monthly bills for {plural(days, 'day')}. {reason}
      </p>
    </>
  );
};

const Learning = ({ data, bills }: StateProps & { bills: BillActions }) => {
  const certain = data.items.filter((item) => item.certain);
  const now = new Date();
  const monthsToGo = Math.max(1, MIN_MONTHS_FOR_DAILY - data.monthsAvailable);
  const arrives = todayIso(new Date(now.getFullYear(), now.getMonth() + monthsToGo, 1));
  return (
    <>
      <Title>Left to spend per day</Title>
      <p className={cn(HERO, 'text-foreground')}>Still learning</p>
      <p className={TEXT}>
        We have seen {data.monthsAvailable} of {TRAILING_MONTHS} months of your transactions. The daily figure appears once your spending pattern
        is clear enough, around {formatDayShort(arrives)}.
      </p>
      <div aria-hidden="true" className="mt-4 flex gap-1">
        {Array.from({ length: TRAILING_MONTHS }, (_, i) => (
          <span key={i} className={cn('h-1 flex-1 rounded-full', i < data.monthsAvailable ? 'bg-foreground/50' : 'bg-foreground/[0.08]')} />
        ))}
      </div>
      <div className="mt-8">
        {certain.length > 0
          ? <PlanRow name="Fixed bills so far" amount={formatRp(certain.reduce((total, item) => total + item.amount, 0))} note={plural(certain.length, 'bill')} />
          : <p className="text-sm text-muted-foreground">No fixed bills confirmed yet.</p>}
        <Bills items={data.items} {...bills} />
      </div>
    </>
  );
};

interface SetupProps extends StateProps {
  bills: BillActions;
  saving: boolean;
  onSave: (amount: number, onDone: () => void) => void;
}

const Setup = ({ data, bills, saving, onSave }: SetupProps) => {
  const [draft, setDraft] = useState(data.futurePlanned);
  const remainder = Math.max(0, data.income - data.committed - data.medianFree);
  return (
    <>
      <Title>Your last three months</Title>
      <p className={cn(HERO, 'text-foreground')}>How much do you want to save?</p>
      <p className={TEXT}>This sets what is left to spend each day. You can change it later.</p>
      <div className="mt-8 flex flex-col gap-6">
        <div>
          <PlanRow name="Committed" amount={formatRp(data.committed)} note="Your usual bills" />
          <Bills items={data.items} {...bills} />
        </div>
        <PlanRow name="Free" amount={formatRp(data.medianFree)} note="Your usual day-to-day spending" />
        <PlanRow name="Savings" amount={formatRp(remainder)} note="What is left of your usual income" />
      </div>
      <div className="mt-6 rounded-lg bg-secondary/40 p-4">
        <SavingsSlider data={data} value={draft} onChange={setDraft} />
        <button type="button" disabled={saving} onClick={() => onSave(draft, () => undefined)} className={cn(PRIMARY_BUTTON, 'mt-4')}>{saving ? 'Saving…' : 'Use this'}</button>
      </div>
    </>
  );
};

const TIER_NAMES: Record<string, string> = { committed: 'Committed', future: 'Savings', free: 'Free' };

const Shortfall = ({ data, result, bills }: StateProps & { result: WaterfallResult; bills: BillActions }) => {
  const stoppedAt = result.tiers.find((tier) => tier.name === result.stoppedAtTier)?.kind;
  return (
    <>
      <Title>{data.incomeArrivedDate ? `Income arrived ${formatMonthDay(data.incomeArrivedDate)}` : 'Income this month'}</Title>
      <p className={cn(HERO, 'font-data text-foreground')}>{formatRp(data.incomeArrivedThisMonth)}</p>
      <p className={TEXT}>
        {formatRp(Math.max(0, data.income - data.incomeArrivedThisMonth))} below your usual {formatRp(data.income)}. The money fills
        Committed first, then Savings, then Free, so you can see where it runs out.
      </p>
      <div className="mt-8 flex flex-col gap-6">
        {result.tiers.map((tier) => (
          <div key={tier.kind}>
            <PlanRow
              name={TIER_NAMES[tier.kind] ?? tier.name}
              amount={formatRp(tier.got)}
              note={tier.short <= 0
                ? 'Fully covered'
                : <span className="font-medium text-expense">{tier.kind === stoppedAt ? 'Runs out here, ' : ''}{formatRp(tier.short)} short of {formatRp(tier.want)}</span>}
            />
            <div className="mt-4"><Track pct={tier.want > 0 ? (tier.got / tier.want) * 100 : 100} tone={tier.short <= 0 ? 'bg-success' : 'bg-destructive'} /></div>
            {tier.kind === 'committed' && <Bills items={data.items} {...bills} />}
          </div>
        ))}
      </div>
      {stoppedAt === 'free' && (
        <p className="mt-6 text-sm text-foreground">
          Your bills and the full {formatRp(data.futurePlanned)} for savings are covered. Only Free is short.
        </p>
      )}
    </>
  );
};

export default BucketsCard;
