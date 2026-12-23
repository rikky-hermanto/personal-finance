import type { ReactNode } from 'react';

interface CashflowPageProps {
  /** Read by screen readers only: the tab already shows this name. */
  title: string;
  children: ReactNode;
}

/** The frame every Cashflow tab shares, so their left edges line up with the "Cashflow" heading. */
export const CashflowPage = ({ title, children }: CashflowPageProps) => (
  <div className="px-6 pb-16 pt-4">
    <h2 className="sr-only">{title}</h2>
    <div className="max-w-[1440px]">{children}</div>
  </div>
);
