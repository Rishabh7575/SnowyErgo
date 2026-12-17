"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FOGROUTE_COLORS } from "@/lib/design/tokens";
import { ChartCard, CustomChartTooltip } from "./ChartCard";

export interface JourneyAnalyticsPoint {
  period: string;
  trackedJourneys: number;
  recoveredJourneys: number;
  onTimePercent: number;
}

export interface JourneyAnalyticsChartProps {
  data: readonly JourneyAnalyticsPoint[];
  title?: string;
  subtitle?: string;
  isSimulated?: boolean;
}

export function JourneyAnalyticsChart({
  data,
  title = "Journey Recovery Analytics",
  subtitle = "Tracked journeys, successful recoveries, and corridor on-time %",
  isSimulated = true,
}: JourneyAnalyticsChartProps) {
  return (
    <ChartCard title={title} subtitle={subtitle} isSimulated={isSimulated}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={[...data]}
          margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="rgba(148,163,184,0.12)"
            vertical={false}
          />
          <XAxis
            dataKey="period"
            stroke="#94A3B8"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            yAxisId="left"
            stroke="#94A3B8"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            yAxisId="right"
            orientation="right"
            stroke="#94A3B8"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            domain={[0, 100]}
            unit="%"
          />
          <Tooltip content={<CustomChartTooltip />} />
          <Legend wrapperStyle={{ fontSize: "11px", color: "#94A3B8" }} />
          <Bar
            yAxisId="left"
            dataKey="trackedJourneys"
            name="Tracked"
            fill={FOGROUTE_COLORS.secondaryAccent}
            radius={[4, 4, 0, 0]}
          />
          <Bar
            yAxisId="left"
            dataKey="recoveredJourneys"
            name="Recovered"
            fill={FOGROUTE_COLORS.primaryAccent}
            radius={[4, 4, 0, 0]}
          />
          <Line
            yAxisId="right"
            type="monotone"
            dataKey="onTimePercent"
            name="On-Time %"
            stroke={FOGROUTE_COLORS.risk.MODERATE}
            strokeWidth={2}
            dot={{ r: 3 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
