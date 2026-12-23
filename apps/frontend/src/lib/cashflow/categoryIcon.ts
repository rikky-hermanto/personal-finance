import {
  ArrowLeftRight, Car, Clapperboard, CreditCard, Gift, GraduationCap, HeartPulse, House, Landmark, PawPrint,
  Plane, Receipt, Repeat, Shield, ShoppingBag, ShoppingCart, Sparkles, Tag, TrendingUp, Undo2, Utensils, Wallet,
  type LucideIcon,
} from 'lucide-react';

/** Categories are user-defined, so they match on words. The first match wins: specific words come first. */
const RULES: ReadonlyArray<readonly [RegExp, LucideIcon]> = [
  [/credit card|kartu kredit/, CreditCard],
  [/insurance|asuransi|bpjs/, Shield],
  [/\bvet\b|\bdog\b|\bcat\b|\bpets?\b|hewan/, PawPrint],
  [/loan|mortgage|\bkpr\b|cicilan|debt/, Landmark],
  [/saving interest|salary|freelance|side income|gaji/, Wallet],
  [/stock|crypto|gold|mutual fund|dividend|bond|p2p|invest|deposito|emergency fund|saving|tabungan/, TrendingUp],
  [/transfer|withdraw/, ArrowLeftRight],
  [/refund|cashback/, Undo2],
  [/gift|bonus/, Gift],
  [/subscription|langganan/, Repeat],
  [/grocer/, ShoppingCart],
  [/food|drink|dining|restaurant|makan/, Utensils],
  [/transport|fuel|parking|bensin/, Car],
  [/travel|hotel|flight/, Plane],
  [/bill|utilit|electric|internet/, Receipt],
  [/health|medical|doctor|pharmac/, HeartPulse],
  [/entertain|movie|game/, Clapperboard],
  [/education|course|school/, GraduationCap],
  [/personal care|beauty/, Sparkles],
  [/household|\brent\b|property|\bhome\b/, House],
  [/shopping|belanja/, ShoppingBag],
];

export const categoryIcon = (category: string): LucideIcon => {
  const name = category.toLowerCase();
  return RULES.find(([words]) => words.test(name))?.[1] ?? Tag;
};
