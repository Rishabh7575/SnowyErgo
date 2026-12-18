"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils/cn";

export interface TabOption {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface TabsProps {
  items: readonly TabOption[];
  value: string;
  onChange: (id: string) => void;
  layoutId?: string;
  className?: string;
}

export function Tabs({
  items,
  value,
  onChange,
  layoutId = "fogroute-tab-indicator",
  className,
}: TabsProps) {
  return (
    <div
      role="tablist"
      className={cn(
        "inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-[#27272A] bg-[#09090B] p-1",
        className,
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              "relative inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA]/40 cursor-pointer",
              active
                ? "text-[#FAFAFA]"
                : "text-[#A1A1AA] hover:text-[#FAFAFA]",
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                className="absolute inset-0 rounded-md border border-[#3F3F46] bg-[#18181B]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {item.icon}
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className="rounded bg-[#09090B] px-1.5 py-0.5 text-[10px] text-[#71717A] tabular-nums">
                  {item.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
