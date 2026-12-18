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
        className="pointer-events-none absolute left-3 h-4 w-4 text-[#71717A]"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-md border border-[#27272A] bg-[#18181B] pr-9 pl-9 text-sm text-[#FAFAFA] placeholder:text-[#71717A] transition-colors focus:border-[#3F3F46] focus:outline-none focus:ring-1 focus:ring-[#FAFAFA]/30"
        {...props}
      />
      {value.length > 0 ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2.5 rounded p-0.5 text-[#71717A] hover:text-[#FAFAFA] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : (
        shortcutHint && (
          <kbd className="pointer-events-none absolute right-2.5 hidden rounded border border-[#27272A] bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] text-[#71717A] sm:inline-block">
            {shortcutHint}
          </kbd>
        )
      )}
    </div>
  );
}
