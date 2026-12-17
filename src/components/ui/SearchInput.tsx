"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  value: string;
  onChange: (value: string) => void;
  shortcutHint?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search stations, trains, or corridors...",
  shortcutHint,
  className,
  ...props
}: SearchInputProps) {
  return (
    <div className={cn("relative flex items-center", className)}>
      <Search
        className="pointer-events-none absolute left-3 h-4 w-4 text-[#94A3B8]"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-slate-400/20 bg-[#19283A]/80 pr-9 pl-9 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8]/70 transition-colors focus:border-[#00C2A8]/60 focus:bg-[#19283A] focus:outline-none focus:ring-2 focus:ring-[#00C2A8]/25"
        {...props}
      />
      {value.length > 0 ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2.5 rounded p-0.5 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : (
        shortcutHint && (
          <kbd className="pointer-events-none absolute right-2.5 hidden rounded border border-slate-400/20 bg-[#101827] px-1.5 py-0.5 font-mono text-[10px] text-[#94A3B8] sm:inline-block">
            {shortcutHint}
          </kbd>
        )
      )}
    </div>
  );
}
