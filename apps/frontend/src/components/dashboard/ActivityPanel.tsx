import { useLocation } from 'react-router-dom';
import UpNextPanel from '@/components/dashboard/UpNextPanel';
import { StreakHeatmap } from '@/components/journey/StreakHeatmap';
import { useFocusMode } from '@/lib/focus-mode';
import { cn } from '@/lib/utils';

/** The right panel: the activity streak on Journey, what needs doing next everywhere else. */
const ActivityPanel = () => {
  const { pathname } = useLocation();
  return pathname.startsWith('/journey') ? <StreakPanel /> : <UpNextPanel />;
};

const StreakPanel = () => {
  const { focused } = useFocusMode();
  return (
    <div className={cn(
      'w-80 flex-shrink-0 flex flex-col h-full bg-sidebar overflow-hidden',
      focused && 'focus-recessed',
    )}>
      <div className="px-5 pt-6 pb-3">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-widest opacity-50">
          Activity Streak
        </span>
        <p className="text-[10px] text-muted-foreground/50 mt-1">
          Transaction activity · last 12 weeks
        </p>
      </div>
      <div className="px-5">
        <StreakHeatmap />
      </div>
    </div>
  );
};

export default ActivityPanel;
