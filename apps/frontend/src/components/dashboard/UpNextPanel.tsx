import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ListTodo, PanelRightClose } from 'lucide-react';
import { BalanceCheckIn } from '@/components/accounts/BalanceCheckIn';
import { Skeleton } from '@/components/ui/skeleton';
import type { AccountView } from '@/hooks/use-accounts';
import { useLocalStorage } from '@/hooks/use-local-storage';
import { useUpNext } from '@/hooks/use-up-next';
import { formatDayShort } from '@/lib/cashflow/dates';
import { formatRp } from '@/lib/cashflow/money';
import { fitRows, LOOK_AHEAD_DAYS, type StaleAccount, type UpNextBill } from '@/lib/cashflow/upNext';
import { useFocusMode } from '@/lib/focus-mode';
import { cn } from '@/lib/utils';

// Below this width the page needs the room more than the panel does (Tailwind's `xl`).
const WIDE_WINDOW = '(min-width: 1280px)';
const NAMES_SHOWN = 3;

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const ACTION = cn(
  'mt-4 inline-flex h-8 items-center rounded-md border border-foreground/20 px-3 text-xs font-medium text-foreground hover:bg-foreground/5',
  FOCUS,
);

const useWideWindow = (): boolean => {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_WINDOW).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE_WINDOW);
    const onChange = () => setWide(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return wide;
};

const UpNextPanel = () => {
  const { focused } = useFocusMode();
  const wide = useWideWindow();
  const { byHand, byStatement, bills, isLoading, accountsFailed, billsFailed, retry } = useUpNext();
  // null: never chosen, so follow the window width.
  const [preference, setPreference] = useLocalStorage<boolean | null>('pf_upnext_open', null);
  // Focus mode starts collapsed every time and does not change the remembered choice.
  const [openInFocus, setOpenInFocus] = useState(false);
  const [checkInQueue, setCheckInQueue] = useState<AccountView[] | null>(null);

  useEffect(() => {
    if (!focused) setOpenInFocus(false);
  }, [focused]);

  const open = focused ? openInFocus : preference ?? wide;
  const setOpen = focused ? setOpenInFocus : setPreference;

  const taskCount = (byHand.length > 0 ? 1 : 0) + (byStatement.length > 0 ? 1 : 0);
  const count = taskCount + bills.length;
  const failed = accountsFailed || billsFailed;
  const checkIn = checkInQueue && <BalanceCheckIn queue={checkInQueue} onClose={() => setCheckInQueue(null)} />;

  // Only a finished, successful check may say there is nothing to do.
  if (count === 0 && !isLoading && !failed) return checkIn;

  if (!open) {
    const items = `${count} ${count === 1 ? 'item' : 'items'}`;
    const status = failed ? `${count > 0 ? `${items}, ` : ''}some could not be loaded` : isLoading ? 'loading' : items;
    return (
      <>
        <aside aria-label="Up next" className="flex h-full w-12 flex-shrink-0 flex-col items-center bg-sidebar pt-4">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={false}
            aria-label={`Up next, ${status}. Open`}
            title="Up next"
            className={cn('flex w-10 flex-col items-center gap-1 rounded-md py-2 text-foreground/70 hover:bg-foreground/5 hover:text-foreground', FOCUS)}
          >
            <ListTodo className="h-4 w-4" />
            <span className="text-xs font-medium">{failed ? `${count || ''}!` : isLoading ? '…' : count}</span>
          </button>
        </aside>
        {checkIn}
      </>
    );
  }

  const { late, soon, hidden } = fitRows(bills, taskCount);
  const allSoon = bills.filter((bill) => !bill.late);

  return (
    <>
      <aside aria-label="Up next" className="h-full w-80 flex-shrink-0 overflow-y-auto bg-sidebar px-4 pb-8 pt-6">
        <div className="flex items-center justify-between pl-2">
          <h2 className="text-sm font-semibold text-foreground">Up next</h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-expanded
            aria-label="Hide Up next"
            title="Hide"
            className={cn('flex h-8 w-8 items-center justify-center rounded-md text-foreground/70 hover:bg-foreground/5 hover:text-foreground', FOCUS)}
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        </div>

        {failed && (
          <div role="alert" className="mt-6 px-2 text-xs leading-relaxed text-foreground/70">
            <p>{accountsFailed && billsFailed ? 'Could not check your bills and balances.' : billsFailed ? 'Could not check your bills.' : 'Could not check all your balances.'}</p>
            <button type="button" onClick={retry} className={cn('mt-1 rounded-md font-medium text-foreground hover:opacity-70', FOCUS)}>Try again</button>
          </div>
        )}

        {(taskCount > 0 || late.length > 0) && (
          <section className="mt-6">
            <SectionHead>To do</SectionHead>
            <ul className="mt-2 flex flex-col gap-1">
              {late.map((bill) => <BillRow key={bill.id} bill={bill} />)}
              {byHand.length > 0 && (
                <TaskCard
                  title={byHand.length === 1 ? `${byHand[0].account.name} balance is out of date` : `${byHand.length} balances are out of date`}
                  accounts={byHand}
                >
                  <button type="button" onClick={() => setCheckInQueue(byHand.map((entry) => entry.account))} className={ACTION}>
                    {byHand.length === 1 ? 'Update balance' : 'Update balances'}
                  </button>
                </TaskCard>
              )}
              {byStatement.length > 0 && (
                <TaskCard
                  title={byStatement.length === 1 ? `${byStatement[0].account.name} needs a new statement` : `${byStatement.length} accounts need a new statement`}
                  accounts={byStatement}
                >
                  <Link to="/cashflow/upload" className={ACTION}>Upload statement</Link>
                </TaskCard>
              )}
            </ul>
          </section>
        )}

        {soon.length > 0 && (
          <section className="mt-8">
            <SectionHead right={allSoon.length > 1 && (
              <>
                {allSoon.some((bill) => bill.approximate) && 'about '}
                {formatRp(allSoon.reduce((total, bill) => total + bill.amount, 0))}
              </>
            )}>
              Next {LOOK_AHEAD_DAYS} days
            </SectionHead>
            <ul className="mt-2 flex flex-col">{soon.map((bill) => <BillRow key={bill.id} bill={bill} />)}</ul>
          </section>
        )}

        {hidden > 0 && (
          <Link to="/cashflow/analysis" className={cn('mx-2 mt-2 inline-block rounded-md text-xs font-medium text-foreground hover:opacity-70', FOCUS)}>
            {hidden} more in Spend Pulse
          </Link>
        )}

        {isLoading && (
          <div className="mt-6 space-y-3 px-2" role="status" aria-label="Checking bills and balances">
            <Skeleton className="bg-foreground/10 h-4 w-40" />
            <Skeleton className="bg-foreground/10 h-4 w-56" />
          </div>
        )}
      </aside>
      {checkIn}
    </>
  );
};

const SectionHead = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-4 px-2 text-xs text-foreground/70">
    <h3 className="text-xs font-medium text-foreground/70">{children}</h3>
    {right && <span className="font-data">{right}</span>}
  </div>
);

interface TaskCardProps {
  title: string;
  accounts: StaleAccount<AccountView>[];
  children: ReactNode;
}

const TaskCard = ({ title, accounts, children }: TaskCardProps) => (
  <li className="rounded-lg bg-card p-4">
    <p className="text-sm font-medium text-foreground">{title}</p>
    <ul className="mt-2 text-xs leading-relaxed text-foreground/70">
      {accounts.slice(0, NAMES_SHOWN).map(({ account, updatedOn }) => (
        <li key={account.id}>{account.name}, {formatDayShort(updatedOn)}</li>
      ))}
      {accounts.length > NAMES_SHOWN && <li>and {accounts.length - NAMES_SHOWN} more</li>}
    </ul>
    {children}
  </li>
);

const BillRow = ({ bill }: { bill: UpNextBill }) => (
  <li>
    <Link to="/cashflow/analysis" className={cn('block rounded-lg px-2 py-2 hover:bg-foreground/5', FOCUS)}>
      <span className="flex items-baseline gap-4">
        <span className="min-w-0 flex-1 truncate text-sm text-foreground" title={bill.name}>{bill.name}</span>
        <span className="whitespace-nowrap font-data text-sm text-foreground">
          {bill.approximate && <span className="text-xs text-foreground/70">about </span>}
          {formatRp(bill.amount)}
        </span>
      </span>
      <span className={cn('mt-1 block text-xs', bill.late ? 'font-medium text-expense' : 'text-foreground/70')}>
        {bill.late ? `Was due ${formatDayShort(bill.date)}, no payment seen` : formatDayShort(bill.date)}
      </span>
    </Link>
  </li>
);

export default UpNextPanel;
