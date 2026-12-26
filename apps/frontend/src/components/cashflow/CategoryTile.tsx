import { categoryIcon } from '@/lib/cashflow/categoryIcon';

interface CategoryTileProps {
  category: string;
}

/** Decorative: always shown next to the category's name. */
export const CategoryTile = ({ category }: CategoryTileProps) => {
  const Icon = categoryIcon(category);
  return (
    <span aria-hidden="true" className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-secondary/70 text-foreground">
      <Icon className="h-4 w-4" strokeWidth={1.5} />
    </span>
  );
};
