import type { ReactNode } from 'react';

interface CardGridProps {
  children: ReactNode;
}

/** Three columns, then two, then one, by the width of the page area rather than the window: both side panels fold. */
export const CardGrid = ({ children }: CardGridProps) => (
  <div className="[container-type:inline-size]">
    <ul className="grid grid-cols-1 gap-x-4 gap-y-8 [@container_(min-width:560px)]:grid-cols-2 [@container_(min-width:840px)]:grid-cols-3">
      {children}
    </ul>
  </div>
);
