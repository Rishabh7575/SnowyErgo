"use client";

import * as React from "react";
import { cn } from "@/lib/utils/cn";

export interface MetricCardProps {
  label: string;
  value: string | number;
  subtitle?: string;
  trend?: {
    label: string;
    tone?: "positive" | "warning" | "critical" | "neutral";
  };
  icon?: React.ReactNode;
  className?: string;
}

const TREND_TONES = {
  positive: "text-[#22C55E] bg-[#22C55E]/10 border-[#22C55E]/25",
  warning: "text-[#F59E0B] bg-[#F59E0B]/10 border-[#F59E0B]/25",
  critical: "text-[#EF4444] bg-[#EF4444]/10 border-[#EF4444]/25",
  neutral: "text-[#A1A1AA] bg-[#18181B] border-[#27272A]",
};

export function MetricCard({
  label,
  value,
  subtitle,
  trend,
  icon,
  className,
}: MetricCardProps) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[#27272A] bg-[#111113] p-4 transition-colors duration-150 hover:border-[#3F3F46]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-[11px] font-medium tracking-wider text-[#71717A] uppercase">
          {label}
        </span>
        {icon && (
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B] text-[#A1A1AA]">
            {icon}
          </div>
        )}
      </div>

      <div className="mt-2.5 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tracking-tight text-[#FAFAFA] tabular-nums">
          {value}
        </span>
        {trend && (
          <span
            className={cn(
              "inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium",
              TREND_TONES[trend.tone ?? "neutral"],
            )}
          >
            {trend.label}
          </span>
        )}
      </div>

      {subtitle && (
        <p className="mt-1.5 text-xs text-[#71717A] tabular-nums">
          {subtitle}
        </p>
      )}
    </div>
  );
}
