"use client";

import * as React from "react";
import { ArrowRight, GitBranch } from "lucide-react";
import { ElevatedCard } from "@/components/ui";

interface CorridorPreset {
  id: string;
  label: string;
  routeHeader: string;
  statusTag: "CRITICAL" | "MODERATE" | "LOW";
  nodes: [
    { role: string; code: string; name: string; visibility: string; dot: "amber" | "red" | "green" },
    { role: string; code: string; name: string; visibility: string; dot: "amber" | "red" | "green" },
    { role: string; code: string; name: string; visibility: string; dot: "amber" | "red" | "green" },
  ];
  incoming: {
    train: string;
    delay: string;
    sched: string;
    est: string;
  };
  transfer: {
    connectingTrain: string;
    bufferLabel: string;
    bufferTone: "red" | "amber" | "green";
    depNote: string;
  };
  recovery: {
    headline: string;
    detail: string;
    riskLabel: string;
    riskTone: "green" | "amber";
  };
}

const CORRIDOR_PRESETS: readonly CorridorPreset[] = [
  {
    id: "pnbe-pryj-ndls",
    label: "PNBE -> NDLS",
    routeHeader: "PNBE -> PRYJ -> NDLS",
    statusTag: "CRITICAL",
    nodes: [
      { role: "Origin", code: "PNBE", name: "Patna Jn", visibility: "260m fog", dot: "amber" },
      { role: "Transfer Hub", code: "PRYJ", name: "Prayagraj Jn", visibility: "110m dense fog", dot: "red" },
      { role: "Destination", code: "NDLS", name: "New Delhi", visibility: "140m dense fog", dot: "amber" },
    ],
    incoming: {
      train: "FR-22401",
      delay: "+125m",
      sched: "11:00 IST",
      est: "13:05 IST",
    },
    transfer: {
      connectingTrain: "FR-12417",
      bufferLabel: "-95m deficit",
      bufferTone: "red",
      depNote: "Dep 11:50 IST (20m req)",
    },
    recovery: {
      headline: "Switch to FR-12393 Winter Rajdhani (Direct)",
      detail: "0 transfers. Bypasses Prayagraj hub. Est. NDLS 20:45 IST.",
      riskLabel: "LOW RISK",
      riskTone: "green",
    },
  },
  {
    id: "pnbe-bsb-ndls",
    label: "PNBE -> BSB -> NDLS",
    routeHeader: "PNBE -> BSB -> NDLS",
    statusTag: "MODERATE",
    nodes: [
      { role: "Origin", code: "PNBE", name: "Patna Jn", visibility: "260m fog", dot: "amber" },
      { role: "Transfer Hub", code: "BSB", name: "Varanasi Jn", visibility: "340m fog", dot: "amber" },
      { role: "Destination", code: "NDLS", name: "New Delhi", visibility: "140m dense fog", dot: "amber" },
    ],
    incoming: {
      train: "FR-14223",
      delay: "+25m",
      sched: "09:25 IST",
      est: "09:50 IST",
    },
    transfer: {
      connectingTrain: "FR-22435",
      bufferLabel: "+5m buffer",
      bufferTone: "amber",
      depNote: "Dep 10:15 IST (20m req)",
    },
    recovery: {
      headline: "Backup: FR-12237 -> FR-12003 via Lucknow",
      detail: "1 transfer at BSB with +45m effective buffer before LKO.",
      riskLabel: "MODERATE",
      riskTone: "amber",
    },
  },
  {
    id: "gaya-bsb-ndls",
    label: "GAYA -> NDLS",
    routeHeader: "GAYA -> BSB -> NDLS",
    statusTag: "LOW",
    nodes: [
      { role: "Origin", code: "GAYA", name: "Gaya Jn", visibility: "620m mist", dot: "green" },
      { role: "Transfer Hub", code: "BSB", name: "Varanasi Jn", visibility: "340m fog", dot: "amber" },
      { role: "Destination", code: "NDLS", name: "New Delhi", visibility: "140m dense fog", dot: "amber" },
    ],
    incoming: {
      train: "FR-13005",
      delay: "+15m",
      sched: "09:05 IST",
      est: "09:20 IST",
    },
    transfer: {
      connectingTrain: "FR-22435",
      bufferLabel: "+35m buffer",
      bufferTone: "green",
      depNote: "Dep 10:15 IST (20m req)",
    },
    recovery: {
      headline: "Original Itinerary Protected",
      detail: "Buffer exceeds minimum station transfer time by 35m.",
      riskLabel: "LOW RISK",
      riskTone: "green",
    },
  },
];

const DOT_COLOR_HEX = {
  red: "#EF4444",
  amber: "#F59E0B",
  green: "#22C55E",
};

export function HeroJourneyVisual() {
  const [presetId, setPresetId] = React.useState(CORRIDOR_PRESETS[0]!.id);
  const [viewMode, setViewMode] = React.useState<"current" | "recovered">(
    "current",
  );

  const preset =
    CORRIDOR_PRESETS.find((p) => p.id === presetId) ?? CORRIDOR_PRESETS[0]!;

  const isRecoveredView = viewMode === "recovered";
  const displayTag = isRecoveredView ? "LOW" : preset.statusTag;

  return (
    <ElevatedCard className="overflow-hidden border-[#27272A] bg-[#111113] p-5 sm:p-6">
      {/* Header + Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#27272A] pb-4">
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2 w-2 rounded-full ${
              displayTag === "CRITICAL"
                ? "bg-[#EF4444] animate-pulse"
                : displayTag === "MODERATE"
                  ? "bg-[#F59E0B]"
                  : "bg-[#22C55E]"
            }`}
          />
          <span className="font-mono text-xs font-medium text-[#FAFAFA] tabular-nums">
            {preset.routeHeader}
          </span>
        </div>

        <span
          className={`rounded border px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
            displayTag === "CRITICAL"
              ? "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]"
              : displayTag === "MODERATE"
                ? "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]"
                : "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]"
          }`}
        >
          {displayTag}
        </span>
      </div>

      {/* Corridor & State Toggle Controls */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Corridor scenario presets"
          className="flex flex-wrap items-center gap-1"
        >
          {CORRIDOR_PRESETS.map((item) => {
            const active = item.id === preset.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPresetId(item.id)}
                className={`rounded px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer tabular-nums ${
                  active
                    ? "bg-[#18181B] text-[#FAFAFA] border border-[#3F3F46]"
                    : "text-[#71717A] hover:text-[#A1A1AA] border border-transparent"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="inline-flex rounded border border-[#27272A] bg-[#09090B] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("current")}
            className={`rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
              viewMode === "current"
                ? "bg-[#18181B] text-[#FAFAFA]"
                : "text-[#71717A] hover:text-[#A1A1AA]"
            }`}
          >
            Current State
          </button>
          <button
            type="button"
            onClick={() => setViewMode("recovered")}
            className={`rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
              viewMode === "recovered"
                ? "bg-[#18181B] text-[#FAFAFA]"
                : "text-[#71717A] hover:text-[#A1A1AA]"
            }`}
          >
            Recovered Route
          </button>
        </div>
      </div>

      {/* Connected SVG Corridor Node Line */}
      <div className="mt-5">
        <div className="relative px-4 py-2">
          <svg
            viewBox="0 0 400 24"
            className="h-6 w-full"
            aria-hidden="true"
            preserveAspectRatio="none"
          >
            <line
              x1="28"
              y1="12"
              x2="200"
              y2="12"
              stroke={
                isRecoveredView
                  ? "#22C55E"
                  : DOT_COLOR_HEX[preset.nodes[1].dot]
              }
              strokeWidth="2"
              strokeDasharray={isRecoveredView ? undefined : "4 4"}
            />
            <line
              x1="200"
              y1="12"
              x2="372"
              y2="12"
              stroke={isRecoveredView ? "#22C55E" : "#3F3F46"}
              strokeWidth="2"
            />
            <circle
              cx="28"
              cy="12"
              r="5"
              fill={
                isRecoveredView
                  ? "#22C55E"
                  : DOT_COLOR_HEX[preset.nodes[0].dot]
              }
            />
            <circle
              cx="200"
              cy="12"
              r="5"
              fill={
                isRecoveredView
                  ? "#22C55E"
                  : DOT_COLOR_HEX[preset.nodes[1].dot]
              }
            />
            <circle
              cx="372"
              cy="12"
              r="5"
              fill={
                isRecoveredView
                  ? "#22C55E"
                  : DOT_COLOR_HEX[preset.nodes[2].dot]
              }
            />
          </svg>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-xs">
          {preset.nodes.map((node) => (
            <div
              key={node.code}
              className="rounded-md border border-[#27272A] bg-[#09090B] p-2.5"
            >
              <div className="flex items-center justify-between text-[10px] text-[#71717A]">
                <span className="uppercase">{node.role}</span>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {node.code}
                </span>
              </div>
              <p className="mt-1 truncate text-xs font-medium text-[#FAFAFA]">
                {node.name}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#71717A] tabular-nums">
                {node.visibility}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Telemetry Readouts */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-medium text-[#FAFAFA] tabular-nums">
              {preset.incoming.train} Incoming
            </span>
            <span className="font-mono text-[11px] text-[#F59E0B] tabular-nums">
              {preset.incoming.delay}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-[#71717A] tabular-nums">
            <span>Sched {preset.incoming.sched}</span>
            <span className="text-[#A1A1AA]">Est {preset.incoming.est}</span>
          </div>
        </div>

        <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-medium text-[#FAFAFA] tabular-nums">
              Transfer {preset.transfer.connectingTrain}
            </span>
            <span
              className={`font-mono text-[11px] font-medium tabular-nums ${
                isRecoveredView
                  ? "text-[#22C55E]"
                  : preset.transfer.bufferTone === "red"
                    ? "text-[#EF4444]"
                    : preset.transfer.bufferTone === "amber"
                      ? "text-[#F59E0B]"
                      : "text-[#22C55E]"
              }`}
            >
              {isRecoveredView ? "Bypassed / Safe" : preset.transfer.bufferLabel}
            </span>
          </div>
          <p className="mt-2 text-[11px] text-[#71717A] tabular-nums">
            {preset.transfer.depNote}
          </p>
        </div>
      </div>

      {/* Recovery Bar */}
      <div className="mt-4 flex flex-col justify-between gap-2.5 rounded-md border border-[#27272A] bg-[#18181B] p-3 sm:flex-row sm:items-center">
        <div className="flex items-start gap-2.5">
          <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-[#A1A1AA]" />
          <div>
            <p className="text-xs font-medium text-[#FAFAFA]">
              {preset.recovery.headline}
            </p>
            <p className="text-[11px] text-[#A1A1AA] tabular-nums">
              {preset.recovery.detail}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium tabular-nums ${
            preset.recovery.riskTone === "green"
              ? "text-[#22C55E]"
              : "text-[#F59E0B]"
          }`}
        >
          {preset.recovery.riskLabel}
          <ArrowRight className="h-3 w-3" />
        </span>
      </div>

      <p className="mt-3 text-[11px] text-[#71717A]">
        Running on simulated corridor scenarios. Timings shown in IST.
      </p>
    </ElevatedCard>
  );
}
