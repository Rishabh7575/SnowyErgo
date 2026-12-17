"use client";

import * as React from "react";
import { MapPin, X } from "lucide-react";
import type { Station } from "@/lib/types";
import { cn } from "@/lib/utils/cn";

export interface StationAutocompleteProps {
  label: string;
  stations: readonly Station[];
  value: string;
  onChange: (stationCode: string) => void;
  placeholder?: string;
  id?: string;
}

export function StationAutocomplete({
  label,
  stations,
  value,
  onChange,
  placeholder = "Any station (e.g. PNBE, Delhi)",
  id,
}: StationAutocompleteProps) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const listboxId = `${inputId}-listbox`;

  const selectedStation = React.useMemo(
    () => stations.find((s) => s.code === value) ?? null,
    [stations, value],
  );

  const selectedLabel = selectedStation
    ? `${selectedStation.code} — ${selectedStation.name}`
    : "";

  const [queryText, setQueryText] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [highlightedIndex, setHighlightedIndex] = React.useState(0);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setQueryText("");
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const inputText = open ? queryText : selectedLabel;

  const filtered = React.useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q || q === selectedLabel.toLowerCase()) {
      return stations;
    }
    return stations.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.state.toLowerCase().includes(q),
    );
  }, [stations, queryText, selectedLabel]);

  function selectStation(station: Station) {
    onChange(station.code);
    setQueryText("");
    setOpen(false);
  }

  function clearSelection() {
    onChange("");
    setQueryText("");
    setHighlightedIndex(0);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setQueryText(selectedLabel);
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      const target = filtered[highlightedIndex];
      if (target) {
        e.preventDefault();
        selectStation(target);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      setQueryText("");
    }
  }

  return (
    <div ref={containerRef} className="relative flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="text-xs font-medium text-[#94A3B8]"
      >
        {label}
      </label>
      <div className="relative flex items-center">
        <MapPin
          className="pointer-events-none absolute left-3 h-4 w-4 text-[#53B8E8]"
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={
            open && filtered[highlightedIndex]
              ? `${listboxId}-${filtered[highlightedIndex]!.code}`
              : undefined
          }
          value={inputText}
          onFocus={() => {
            setQueryText(selectedLabel);
            setOpen(true);
            setHighlightedIndex(0);
          }}
          onChange={(e) => {
            setQueryText(e.target.value);
            if (e.target.value.trim() === "") {
              onChange("");
            }
            setOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="h-10 w-full rounded-lg border border-slate-400/20 bg-[#19283A] pr-8 pl-9 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8]/65 focus:border-[#00C2A8]/60 focus:outline-none focus:ring-2 focus:ring-[#00C2A8]/25"
        />
        {(inputText.length > 0 || value.length > 0) && (
          <button
            type="button"
            onClick={clearSelection}
            aria-label={`Clear ${label}`}
            className="absolute right-2 rounded p-1 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute top-full right-0 left-0 z-40 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-slate-400/20 bg-[#19283A] p-1 shadow-2xl"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-xs text-[#94A3B8]">
              No matching stations in corridor dataset
            </li>
          ) : (
            filtered.map((station, idx) => {
              const active = idx === highlightedIndex;
              const selected = station.code === value;
              return (
                <li
                  key={station.code}
                  id={`${listboxId}-${station.code}`}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectStation(station);
                  }}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-3 py-2 text-xs cursor-pointer",
                    active
                      ? "bg-[#131F30] text-[#F1F5F9]"
                      : "text-[#94A3B8] hover:bg-[#131F30]/60",
                  )}
                >
                  <div>
                    <span className="font-semibold text-[#F1F5F9]">
                      {station.name}
                    </span>
                    <span className="ml-2 text-[11px] text-[#94A3B8]">
                      {station.state} ({station.zone})
                    </span>
                  </div>
                  <span className="rounded bg-[#101827] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#53B8E8]">
                    {station.code}
                  </span>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
