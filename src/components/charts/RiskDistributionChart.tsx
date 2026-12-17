"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { RiskTier } from "@/lib/types";
import { FOGROUTE_COLORS } from "@/lib/design/tokens";
import { ChartCard, CustomChartTooltip } from "./ChartCard";

export interface RiskDistributionItem {
  tier: RiskTier;
  count: number;
}

export interface RiskDistributionChartProps {
  data: readonly RiskDistributionItem[];
  title?: string;
  subtitle?: string;
  isSimulated?: boolean;
}

export function RiskDistributionChart({
  data,
  title = "Connection Risk Distribution",
  subtitle = "Active multi-leg transfers grouped by risk tier",
  isSimulated = true,
}: RiskDistributionChartProps) {
  return (
    <ChartCard title={title} subtitle={subtitle} isSimulated={isSimulated}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={[...data]}
          margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="rgba(148,163,184,0.12)"
            vertical={false}
          />
          <XAxis
            dataKey="tier"
            stroke="#94A3B8"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke="#94A3B8"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
          />
          <Tooltip content={<CustomChartTooltip valueSuffix=" connections" />} />
          <Bar dataKey="count" name="Connections" radius={[6, 6, 0, 0]}>
            {data.map((entry) => (
              <Cell
                key={entry.tier}
                fill={FOGROUTE_COLORS.risk[entry.tier]}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
