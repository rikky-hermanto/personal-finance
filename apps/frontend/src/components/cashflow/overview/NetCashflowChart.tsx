import { useState } from 'react';
import { Bar, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CashflowTooltip } from '@/components/FinancialChart';
import type { DashboardCashFlow } from '@/types/Dashboard';

interface NetCashflowChartProps {
  data: DashboardCashFlow[];
  height?: number;
}

const MAX_BAR_WIDTH = 30;
/** Bar width as a share of its month, so long periods stay readable. */
const BAR_SHARE = 0.28;
const MONTHS_IN_YEAR = 12;

/**
 * Income and expense bars side by side, with the net drawn over them.
 * The net has its own scale: on the bars' scale its changes would be too flat to see. There is no axis, so
 * exact values are in the tooltip.
 */
export const NetCashflowChart = ({ data, height = 240 }: NetCashflowChartProps) => {
  const [width, setWidth] = useState(0);
  // A fixed bar size keeps each pair together. Without it, one month is drawn as two bars far apart.
  const barSize = Math.max(1, Math.min(MAX_BAR_WIDTH, (width / Math.max(1, data.length)) * BAR_SHARE));
  // `Oct 26` from the API. The year only matters once a month name can appear twice.
  const tick = (month: string) => (data.length > MONTHS_IN_YEAR ? month : month.split(' ')[0]);

  return (
    <ResponsiveContainer width="100%" height={height} onResize={setWidth}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barGap={2}>
        <XAxis
          dataKey="month"
          tickFormatter={tick}
          tickLine={false}
          axisLine={{ stroke: 'hsl(var(--border))' }}
          tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
        />
        <YAxis yAxisId="money" hide domain={[0, 'dataMax']} />
        <YAxis yAxisId="net" hide domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]} />
        <Tooltip content={<CashflowTooltip />} cursor={{ fill: 'hsl(var(--muted) / 0.3)' }} />
        <Bar yAxisId="money" dataKey="income" name="Income" fill="hsl(var(--success))" fillOpacity={0.85} radius={2} barSize={barSize} isAnimationActive={false} />
        <Bar yAxisId="money" dataKey="expenses" name="Expenses" fill="hsl(var(--destructive))" fillOpacity={0.85} radius={2} barSize={barSize} isAnimationActive={false} />
        <Line
          yAxisId="net"
          type="linear"
          dataKey="net"
          name="Net"
          stroke="hsl(var(--foreground))"
          strokeOpacity={0.55}
          strokeWidth={2}
          dot={{ r: 4, fill: 'hsl(var(--background))', fillOpacity: 1, stroke: 'hsl(var(--foreground))', strokeOpacity: 0.6, strokeWidth: 2 }}
          activeDot={{ r: 5, fill: 'hsl(var(--foreground))', strokeWidth: 0 }}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
};
