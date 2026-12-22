import { cn } from '@/lib/utils';

export const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
export const PRIMARY_BUTTON = cn('h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50', FOCUS);
export const QUIET_BUTTON = cn('h-8 rounded-md px-3 text-xs font-medium text-muted-foreground hover:text-foreground', FOCUS);
