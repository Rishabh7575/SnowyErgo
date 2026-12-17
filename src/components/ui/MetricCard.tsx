"use client";

import * as React from "react";
import { motion } from "framer-motion";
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
  positive: "text-emerald-300 bg-emerald-500/10 border-emerald-500/25",
  warning: "text-amber-300 bg-amber-500/10 border-amber-500/25",
  critical: "text-rose-300 bg-rose-500/10 border-rose-500/25",
  neutral: "text-[#94A3B8] bg-slate-800/70 border-slate-400/20",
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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      whileHover={{ y: -2 }}
      className={cn(
        "rounded-xl border border-slate-400/15 bg-[#131F30] p-4 shadow-[0_4px_20px_-4px_rgba(2,6,23,0.45)] transition-colors hover:border-slate-300/25",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium tracking-wide text-[#94A3B8] uppercase">
          {label}
        </span>
        {icon && (
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-400/15 bg-[#19283A] text-[#00C2A8]">
            {icon}
          </div>
        )}
      </div>

      <div className="mt-2.5 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tracking-tight text-[#F1F5F9] tabular-nums">
          {value}
        </span>
        {trend && (
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
              TREND_TONES[trend.tone ?? "neutral"],
            )}
          >
            {trend.label}
          </span>
        )}
      </div>

      {subtitle && (
        <p className="mt-1.5 text-xs text-[#94A3B8]">{subtitle}</p>
      )}
    </motion.div>
  );
}
