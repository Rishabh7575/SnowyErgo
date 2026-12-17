"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FOGROUTE_COLORS } from "@/lib/design/tokens";
import { ChartCard, CustomChartTooltip } from "./ChartCard";

export interface CorridorComparisonPoint {
  corridor: string;
  avgDelayMinutes: number;
  disruptedTrains: number;
}

export interface CorridorComparisonChartProps {
  data: readonly CorridorComparisonPoint[];
  title?: string;
  subtitle?: string;
  isSimulated?: boolean;
}

export function CorridorComparisonChart({
  data,
  title = "Corridor Disruption Comparison",
  subtitle = "Average fog delay (min) vs disrupted services per corridor",
  isSimulated = true,
}: CorridorComparisonChartProps) {
  return (
    <ChartCard title={title} subtitle={subtitle} isSimulated={isSimulated}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={[...data]}
          margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="rgba(148,163,184,0.12)"
            vertical={false}
          />
          <XAxis
            dataKey="corridor"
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
          />
          <Tooltip content={<CustomChartTooltip />} />
          <Legend wrapperStyle={{ fontSize: "11px", color: "#94A3B8" }} />
          <Bar
            dataKey="avgDelayMinutes"
            name="Avg Delay (m)"
            fill={FOGROUTE_COLORS.risk.HIGH}
            radius={[5, 5, 0, 0]}
          />
          <Bar
            dataKey="disruptedTrains"
            name="Disrupted Trains"
            fill={FOGROUTE_COLORS.secondaryAccent}
            radius={[5, 5, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
