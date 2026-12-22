import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { BucketsResponse, CommittedItem } from '@/api/bucketsApi';
import { FOCUS, PRIMARY_BUTTON, QUIET_BUTTON } from '@/components/buckets/styles';
import { formatRp } from '@/lib/cashflow/money';
import { ordinal } from '@/lib/cashflow/spendPulse';
import { dueDay } from '@/lib/cashflow/upNext';
import { cn } from '@/lib/utils';

const SMALL_LINK = cn('mt-2 inline-flex items-center gap-1 rounded-md text-xs font-medium text-foreground hover:opacity-70', FOCUS);

const SLIDER_STEP = 50_000;

export const Title = ({ children }: { children: ReactNode }) => (
  <h3 className="text-sm font-normal text-muted-foreground">{children}</h3>
);

interface TrackProps {
  pct: number;
  tone?: string;
}

/** Decorative: the figures are always written next to it. */
export const Track = ({ pct, tone = 'bg-foreground/50' }: TrackProps) => (
  <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-foreground/[0.08]">
    <div className={cn('h-full rounded-full', tone)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
  </div>
);

interface PlanRowProps {
  name: string;
  /** Already formatted. */
  amount: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}

export const PlanRow = ({ name, amount, note, children }: PlanRowProps) => (
  <div className="flex items-start justify-between gap-4">
    <div className="min-w-0">
      <p className="text-sm font-medium text-foreground">{name}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
      {children}
    </div>
    <p className="whitespace-nowrap font-data text-sm text-foreground">{amount}</p>
  </div>
);

export interface BillActions {
  onMoveToFree: (item: CommittedItem) => void;
  moving: boolean;
}

const sentence = (text: string): string => `${text[0].toUpperCase()}${text.slice(1)}`;

const billStatus = (item: CommittedItem): string => {
  if (item.paid) return 'Paid';
  const day = dueDay(item.due);
  return day === null ? 'Several times a month' : `Due on the ${ordinal(day)}`;
};

/** The committed bills, folded away until asked for. */
export const Bills = ({ items, onMoveToFree, moving }: BillActions & { items: CommittedItem[] }) => {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (items.length === 0) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls={listId} className={SMALL_LINK}>
        {open ? 'Hide bills' : 'See bills'}
        {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </button>
      {open && (
        <div id={listId} className="mt-4 rounded-lg bg-secondary/40 px-4 py-2">
          <ul>
            {items.map((item) => (
              <li key={item.key} className="flex items-start gap-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground" title={item.name}>{item.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {[billStatus(item), item.source].filter(Boolean).join(', ')}{item.note && `. ${sentence(item.note)}`}
                  </p>
                </div>
                <div className="flex flex-col items-end 2xl:flex-row 2xl:items-center 2xl:gap-4">
                  <span className="whitespace-nowrap font-data text-sm text-foreground">
                    {!item.certain && <span className="text-xs text-muted-foreground">about </span>}
                    {formatRp(item.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onMoveToFree(item)}
                    disabled={moving}
                    aria-label={`Move ${item.name} to Free`}
                    className={cn('-mr-2 h-7 whitespace-nowrap rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground disabled:opacity-50', FOCUS)}
                  >
                    Move to Free
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <p className="py-2 text-xs text-muted-foreground">A bill you move to Free stays there in later months. You cannot move it back here yet.</p>
        </div>
      )}
    </>
  );
};

interface SavingsSliderProps {
  data: BucketsResponse;
  value: number;
  onChange: (value: number) => void;
}

/** What to save each month, with what that leaves to spend. */
export const SavingsSlider = ({ data, value, onChange }: SavingsSliderProps) => {
  const id = useId();
  const available = data.income - data.committed;
  const free = available - value;
  return (
    <>
      <label htmlFor={id} className="flex items-baseline justify-between gap-4 text-sm text-foreground">
        <span>Savings each month</span>
        <span className="font-data font-semibold">{formatRp(value)}</span>
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={Math.max(available, value, SLIDER_STEP)}
        step={SLIDER_STEP}
        value={value}
        aria-valuetext={formatRp(value)}
        onChange={(event) => onChange(Number(event.target.value))}
        className={cn('mt-4 w-full rounded-md accent-foreground', FOCUS)}
      />
      <p className="mt-2 text-xs text-muted-foreground">Leaves {formatRp(free)} free. You usually spend {formatRp(data.medianFree)}.</p>
      {free < data.softFloor && <p className="mt-2 text-xs font-medium text-expense">That is well under what you usually spend.</p>}
    </>
  );
};

interface PlanRowsProps extends BillActions {
  data: BucketsResponse;
  saving: boolean;
  onSave: (amount: number, onDone: () => void) => void;
}

/** Committed, Savings and Free, in the order money is set aside. */
export const PlanRows = ({ data, saving, onSave, ...bills }: PlanRowsProps) => {
  const [draft, setDraft] = useState<number | null>(null);
  const { emergencyFund: fund } = data;
  const left = data.freeBudget - data.freeSpent;
  const paid = data.items.filter((item) => item.paid).length;
  const varying = data.items.filter((item) => !item.certain).length;
  const parts = [
    { name: 'Committed', amount: data.committed, tone: 'bg-red-500/85' },
    { name: 'Savings', amount: data.futurePlanned, tone: 'bg-success/85' },
    { name: 'Free', amount: Math.max(0, data.freeBudget), tone: 'bg-foreground/20' },
  ];
  const share = (amount: number) => `${Math.round((amount / data.income) * 100)}%`;

  return (
    <>
      {data.income > 0 ? (
        <>
          <h4 className="mt-8 text-sm font-semibold text-foreground">Where {formatRp(data.income)} goes</h4>
          <div aria-hidden="true" className="mt-4 flex h-2 gap-px overflow-hidden rounded-full">
            {parts.map((part) => <span key={part.name} className={part.tone} style={{ flexGrow: part.amount }} />)}
          </div>
          <ul className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
            {parts.map((part) => (
              <li key={part.name} className="inline-flex items-center gap-2">
                <span aria-hidden="true" className={cn('h-2 w-2 rounded-sm', part.tone)} />
                {part.name} {share(part.amount)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-8 text-sm text-muted-foreground">No income found in the last three months, so there is nothing to divide up yet.</p>
      )}

      <div className="mt-6 flex flex-col gap-6">
        <div>
          <PlanRow
            name="Committed"
            amount={formatRp(data.committed)}
            note={data.items.length === 0
              ? 'No regular bills found'
              : `${paid} of ${data.items.length} bills paid${varying > 0 ? `, ${varying} with an amount that varies` : ''}`}
          />
          <Bills items={data.items} {...bills} />
        </div>

        <div>
          <PlanRow name="Savings" amount={formatRp(data.futurePlanned)} note="For your emergency fund">
            {draft === null && <button type="button" onClick={() => setDraft(data.futurePlanned)} className={SMALL_LINK}>Change amount</button>}
          </PlanRow>
          {draft !== null && (
            <div className="mt-4 rounded-lg bg-secondary/40 p-4">
              <SavingsSlider data={data} value={draft} onChange={setDraft} />
              <div className="mt-4 flex gap-2">
                <button type="button" disabled={saving} onClick={() => onSave(draft, () => setDraft(null))} className={PRIMARY_BUTTON}>{saving ? 'Saving…' : 'Save'}</button>
                <button type="button" disabled={saving} onClick={() => setDraft(null)} className={QUIET_BUTTON}>Cancel</button>
              </div>
            </div>
          )}
          {fund.target > 0 && <div className="mt-4"><Track pct={(fund.now / fund.target) * 100} tone="bg-success" /></div>}
          <p className="mt-2 text-xs text-muted-foreground">
            {formatRp(fund.now)} in savings accounts
            {fund.target > 0 && `, of ${formatRp(fund.target)} (${fund.targetMonths} months of commitments)`}
          </p>
        </div>

        <div>
          <PlanRow
            name="Free"
            amount={formatRp(data.freeBudget)}
            note={left <= 0 ? `${formatRp(data.freeSpent)} spent` : `${formatRp(data.freeSpent)} spent, ${formatRp(left)} left`}
          />
          <div className="mt-4">
            <Track pct={left <= 0 ? 100 : (data.freeSpent / data.freeBudget) * 100} tone={left < 0 ? 'bg-destructive' : undefined} />
          </div>
        </div>
      </div>
    </>
  );
};
