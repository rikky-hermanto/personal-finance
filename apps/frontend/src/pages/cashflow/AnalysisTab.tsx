import VarianceExplainerCard from '@/components/analysis/VarianceExplainerCard';
import BucketsCard from '@/components/buckets/BucketsCard';
import { CashflowPage } from '@/components/cashflow/CashflowPage';

const AnalysisTab = () => (
  <CashflowPage title="Spend Pulse">
    <div className="flex flex-wrap items-start gap-6">
      <div className="min-w-0 flex-[1_1_400px]"><BucketsCard /></div>
      <div className="min-w-0 flex-[1_1_400px]"><VarianceExplainerCard /></div>
    </div>
  </CashflowPage>
);

export default AnalysisTab;
