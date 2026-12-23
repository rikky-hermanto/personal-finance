import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getJourneyQuests } from '@/api/journeyApi';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { cashflowQuests } from '@/lib/cashflow/overview';
import type { QuestCard } from '@/types/Journey';
import { CardGrid } from './CardGrid';
import { LoadError } from './LoadError';

/** Where a quest is done. One that is done by living it, such as a month in the green, needs no button. */
const ACTIONS: Record<string, string> = {
  '/cashflow/upload': 'Upload statement',
  '/cashflow/transactions': 'Open transactions',
};

/** The Journey board's quests for Cashflow. Hidden when there are none, so it never fills the page with filler. */
export const ActiveQuests = () => {
  const { data, isError, refetch } = useQuery({
    queryKey: ['journey-quests'],
    queryFn: getJourneyQuests,
    refetchOnMount: 'always',
  });
  const quests = data ? cashflowQuests(data) : [];
  const failed = isError && !data;
  if (!failed && quests.length === 0) return null;

  return (
    <section aria-label="Active quests">
      <h3 className="text-lg font-semibold text-foreground">Active quests</h3>
      <div className="mt-4">
        {failed ? (
          <LoadError what="your quests" onRetry={() => void refetch()} />
        ) : (
          <CardGrid>
            {quests.map((quest) => <Quest key={quest.code} quest={quest} />)}
          </CardGrid>
        )}
      </div>
    </section>
  );
};

const Quest = ({ quest: { title, why, progress, deeplink } }: { quest: QuestCard }) => {
  const action = deeplink ? ACTIONS[deeplink] : undefined;
  return (
    <li className="pf-card flex flex-col p-4">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="mt-1 flex-1 text-xs leading-relaxed text-muted-foreground">{why}</p>
      {progress && progress.total > 0 && (
        <div className="mt-4">
          <Progress aria-hidden="true" value={Math.min(100, (progress.done / progress.total) * 100)} className="h-1 bg-foreground/[0.06]" />
          <p className="mt-2 text-xs text-muted-foreground">{progress.label}</p>
        </div>
      )}
      {deeplink && action && (
        <Button asChild variant="outline" size="sm" className="mt-4 h-8 self-start text-xs">
          <Link to={deeplink}>{action}</Link>
        </Button>
      )}
    </li>
  );
};
