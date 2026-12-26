import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export const ArrowLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link
    to={to}
    className="inline-flex items-center gap-1 rounded-md text-sm font-medium text-foreground hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    {children}
    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
  </Link>
);
