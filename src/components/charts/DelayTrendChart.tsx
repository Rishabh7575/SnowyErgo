"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FOGROUTE_COLORS } from "@/lib/design/tokens";
import { ChartCard, CustomChartTooltip } from "./ChartCard";

export interface DelayTrendPoint {
  label: string;
  delayMinutes: number;
  baselineMinutes?: number;
}

export interface DelayTrendChartProps {
  data: readonly DelayTrendPoint[];
  title?: string;
  subtitle?: string;
  isSimulated?: boolean;
}

export function DelayTrendChart({
  data,
  title = "Train Delay Progression",
  subtitle = "Observed vs baseline winter delay across corridor checkpoints",
  isSimulated = true,
}: DelayTrendChartProps) {
  return (
    <ChartCard title={title} subtitle={subtitle} isSimulated={isSimulated}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={[...data]}
          margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
        >
          <defs>
            <linearGradient id="delayFill" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="5%"
                stopColor={FOGROUTE_COLORS.secondaryAccent}
                stopOpacity={0.35}
              />
              <stop
                offset="95%"
                stopColor={FOGROUTE_COLORS.secondaryAccent}
                stopOpacity={0.02}
              />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="rgba(148,163,184,0.12)"
            vertical={false}
          />
          <XAxis
            dataKey="label"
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
            unit="m"
          />
          <Tooltip content={<CustomChartTooltip valueSuffix=" min" />} />
          <Legend wrapperStyle={{ fontSize: "11px", color: "#94A3B8" }} />
          <Area
            type="monotone"
            dataKey="delayMinutes"
            name="Estimated Delay"
            stroke={FOGROUTE_COLORS.secondaryAccent}
            strokeWidth={2}
            fill="url(#delayFill)"
          />
          <Area
            type="monotone"
            dataKey="baselineMinutes"
            name="Seasonal Baseline"
            stroke={FOGROUTE_COLORS.primaryAccent}
            strokeWidth={1.5}
            strokeDasharray="4 4"
            fill="none"
          />
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
