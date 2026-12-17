"use client";

import * as React from "react";
import type { DataSourceKind } from "@/lib/types";
import { cn } from "@/lib/utils/cn";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { DataSourceBadge } from "@/components/ui/DataSourceBadge";

export interface ChartCardProps {
  title: string;
  subtitle?: string;
  sourceType?: DataSourceKind;
  isSimulated?: boolean;
  heightClass?: string;
  children: React.ReactNode;
  className?: string;
}

export function ChartCard({
  title,
  subtitle,
  sourceType = "seeded",
  isSimulated = true,
  heightClass = "h-[260px]",
  children,
  className,
}: ChartCardProps) {
  return (
    <Card className={cn("min-w-0 overflow-hidden", className)}>
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
        <div className="min-w-0">
          <CardTitle className="truncate">{title}</CardTitle>
          {subtitle && (
            <CardDescription className="truncate">{subtitle}</CardDescription>
          )}
        </div>
        <DataSourceBadge sourceType={sourceType} isSimulated={isSimulated} />
      </CardHeader>
      <CardContent className="pt-2">
        <div className={cn("w-full min-w-0", heightClass)}>{children}</div>
      </CardContent>
    </Card>
  );
}

export interface TooltipPayloadEntry {
  name?: string;
  value?: number | string;
  color?: string;
  unit?: string;
}

export interface CustomChartTooltipProps {
  active?: boolean;
  label?: string;
  payload?: readonly TooltipPayloadEntry[];
  valueSuffix?: string;
}

export function CustomChartTooltip({
  active,
  label,
  payload,
  valueSuffix = "",
}: CustomChartTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div className="rounded-xl border border-slate-400/20 bg-[#19283A] px-3 py-2 text-xs shadow-xl">
      {label && (
        <p className="mb-1.5 font-semibold text-[#F1F5F9]">{label}</p>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div
            key={`${entry.name ?? "series"}-${idx}`}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-1.5 text-[#94A3B8]">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color ?? "#00C2A8" }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-medium text-[#F1F5F9] tabular-nums">
              {entry.value}
              {entry.unit ?? valueSuffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
