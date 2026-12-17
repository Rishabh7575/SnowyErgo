"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FOGROUTE_COLORS } from "@/lib/design/tokens";
import { ChartCard, CustomChartTooltip } from "./ChartCard";

export interface FogVisibilityPoint {
  timeIst: string;
  visibilityMeters: number;
}

export interface FogVisibilityChartProps {
  data: readonly FogVisibilityPoint[];
  title?: string;
  subtitle?: string;
  isSimulated?: boolean;
}

export function FogVisibilityChart({
  data,
  title = "Fog Visibility History",
  subtitle = "Station visibility (meters) against 200m dense fog cutoff",
  isSimulated = true,
}: FogVisibilityChartProps) {
  return (
    <ChartCard title={title} subtitle={subtitle} isSimulated={isSimulated}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={[...data]}
          margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
        >
          <defs>
            <linearGradient id="fogVisFill" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="5%"
                stopColor={FOGROUTE_COLORS.primaryAccent}
                stopOpacity={0.32}
              />
              <stop
                offset="95%"
                stopColor={FOGROUTE_COLORS.primaryAccent}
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
            dataKey="timeIst"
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
          <Tooltip content={<CustomChartTooltip valueSuffix=" m" />} />
          <ReferenceLine
            y={200}
            stroke={FOGROUTE_COLORS.risk.HIGH}
            strokeDasharray="4 4"
            label={{
              value: "Dense Fog (200m)",
              position: "insideTopRight",
              fill: FOGROUTE_COLORS.risk.HIGH,
              fontSize: 10,
            }}
          />
          <Area
            type="monotone"
            dataKey="visibilityMeters"
            name="Visibility"
            stroke={FOGROUTE_COLORS.primaryAccent}
            strokeWidth={2}
            fill="url(#fogVisFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
