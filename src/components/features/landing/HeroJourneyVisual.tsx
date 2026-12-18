"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, GitBranch, Pause, Play } from "lucide-react";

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
  fogDensityPercent: number;
}

const CORRIDOR_PRESETS: readonly CorridorPreset[] = [
  {
    id: "pnbe-pryj-ndls",
    label: "PNBE -> NDLS",
    routeHeader: "PNBE -> PRYJ -> NDLS",
    statusTag: "CRITICAL",
    nodes: [
      { role: "Origin", code: "PNBE", name: "Patna Jn", visibility: "260m", dot: "amber" },
      { role: "Hub", code: "PRYJ", name: "Prayagraj Jn", visibility: "110m", dot: "red" },
      { role: "Dest", code: "NDLS", name: "New Delhi", visibility: "140m", dot: "amber" },
    ],
    incoming: {
      train: "FR-22401",
      delay: "+125m",
      sched: "11:00 IST",
      est: "13:05 IST",
    },
    transfer: {
      connectingTrain: "FR-12417",
      bufferLabel: "-95m",
      bufferTone: "red",
      depNote: "Dep 11:50 IST (20m req)",
    },
    recovery: {
      headline: "FR-12393 Direct",
      detail: "0 transfers. Bypasses Prayagraj. Est. 20:45 IST.",
      riskLabel: "LOW RISK",
      riskTone: "green",
    },
    fogDensityPercent: 86,
  },
  {
    id: "pnbe-bsb-ndls",
    label: "PNBE -> BSB -> NDLS",
    routeHeader: "PNBE -> BSB -> NDLS",
    statusTag: "MODERATE",
    nodes: [
      { role: "Origin", code: "PNBE", name: "Patna Jn", visibility: "260m", dot: "amber" },
      { role: "Hub", code: "BSB", name: "Varanasi Jn", visibility: "340m", dot: "amber" },
      { role: "Dest", code: "NDLS", name: "New Delhi", visibility: "140m", dot: "amber" },
    ],
    incoming: {
      train: "FR-14223",
      delay: "+25m",
      sched: "09:25 IST",
      est: "09:50 IST",
    },
    transfer: {
      connectingTrain: "FR-22435",
      bufferLabel: "+5m",
      bufferTone: "amber",
      depNote: "Dep 10:15 IST (20m req)",
    },
    recovery: {
      headline: "FR-12237 -> FR-12003",
      detail: "Via Lucknow with +45m buffer before LKO.",
      riskLabel: "MODERATE",
      riskTone: "amber",
    },
    fogDensityPercent: 58,
  },
  {
    id: "gaya-bsb-ndls",
    label: "GAYA -> NDLS",
    routeHeader: "GAYA -> BSB -> NDLS",
    statusTag: "LOW",
    nodes: [
      { role: "Origin", code: "GAYA", name: "Gaya Jn", visibility: "620m", dot: "green" },
      { role: "Hub", code: "BSB", name: "Varanasi Jn", visibility: "340m", dot: "amber" },
      { role: "Dest", code: "NDLS", name: "New Delhi", visibility: "140m", dot: "amber" },
    ],
    incoming: {
      train: "FR-13005",
      delay: "+15m",
      sched: "09:05 IST",
      est: "09:20 IST",
    },
    transfer: {
      connectingTrain: "FR-22435",
      bufferLabel: "+35m",
      bufferTone: "green",
      depNote: "Dep 10:15 IST (20m req)",
    },
    recovery: {
      headline: "Original Route Safe",
      detail: "Buffer exceeds minimum station transfer by 35m.",
      riskLabel: "LOW RISK",
      riskTone: "green",
    },
    fogDensityPercent: 32,
  },
];

const DOT_HEX = {
  red: "#EF4444",
  amber: "#F59E0B",
  green: "#22C55E",
};

export function HeroJourneyVisual() {
  const [presetId, setPresetId] = React.useState(CORRIDOR_PRESETS[0]!.id);
  const [viewMode, setViewMode] = React.useState<"current" | "recovered">(
    "current",
  );
  const [isPlaying, setIsPlaying] = React.useState(true);
  const prefersReducedMotion = useReducedMotion();

  const preset =
    CORRIDOR_PRESETS.find((p) => p.id === presetId) ?? CORRIDOR_PRESETS[0]!;
  const isRecovered = viewMode === "recovered";
  const displayTag = isRecovered ? "LOW" : preset.statusTag;
  const shouldAnimate = isPlaying && !prefersReducedMotion;

  const trackStroke = isRecovered
    ? "#22C55E"
    : DOT_HEX[preset.nodes[1].dot];

  return (
    <div className="relative space-y-3">
      {/* Top Bar: Preset Switcher & Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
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
                className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer tabular-nums ${
                  active
                    ? "border-[#3F3F46] bg-[#18181B] text-[#FAFAFA]"
                    : "border-transparent text-[#71717A] hover:text-[#A1A1AA]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="inline-flex rounded-md border border-[#27272A] bg-[#111113] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("current")}
            className={`rounded px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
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
            className={`rounded px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
              viewMode === "recovered"
                ? "bg-[#18181B] text-[#FAFAFA]"
                : "text-[#71717A] hover:text-[#A1A1AA]"
            }`}
          >
            Recovered Route
          </button>
        </div>
      </div>

      {/* Main Animated Foggy Corridor Viewport + Layered Telemetry Cards */}
      <div className="relative lg:pb-12 lg:pr-4">
        {/* Square/Rectangular Corridor Viewport */}
        <div className="relative h-[300px] w-full overflow-hidden rounded-lg border border-[#27272A] bg-[#0B0B0E] sm:h-[340px]">
          {/* Top-left telemetry pill */}
          <div className="absolute top-3 left-3 z-20 flex items-center gap-2 rounded-md border border-[#27272A] bg-[#111113]/90 px-2.5 py-1 backdrop-blur-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                displayTag === "CRITICAL"
                  ? "bg-[#EF4444] animate-pulse"
                  : displayTag === "MODERATE"
                    ? "bg-[#F59E0B]"
                    : "bg-[#22C55E]"
              }`}
            />
            <span className="font-mono text-[11px] font-medium text-[#FAFAFA] tabular-nums">
              {preset.routeHeader}
            </span>
          </div>

          {/* Play / Pause Button */}
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={
              isPlaying ? "Pause corridor animation" : "Play corridor animation"
            }
            className="absolute bottom-3 left-1/2 z-20 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B]/90 text-[#FAFAFA] transition-colors hover:border-[#3F3F46] cursor-pointer sm:bottom-4"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
          </button>

          {/* Animated SVG Corridor Scene */}
          <svg
            viewBox="0 0 640 340"
            className="h-full w-full"
            preserveAspectRatio="xMidYMid slice"
            aria-hidden="true"
          >
            <defs>
              <pattern
                id="corridor-grid"
                width="32"
                height="32"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke="#18181B"
                  strokeWidth="1"
                />
              </pattern>
              <linearGradient id="fog-zone-grad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#18181B" stopOpacity="0" />
                <stop offset="35%" stopColor="#3F3F46" stopOpacity="0.38" />
                <stop offset="65%" stopColor="#52525B" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#18181B" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="headlight-cone" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#FAFAFA" stopOpacity="0.4" />
                <stop offset="100%" stopColor="#FAFAFA" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Background Grid */}
            <rect width="640" height="340" fill="url(#corridor-grid)" />

            {/* Subtle Rail Sleeper Ties */}
            <g stroke="#27272A" strokeWidth="1.5" opacity="0.65">
              <line x1="40" y1="184" x2="600" y2="184" />
              <line x1="40" y1="194" x2="600" y2="194" />
              <line x1="160" y1="184" x2="260" y2="132" strokeDasharray="3 4" />
              <line x1="260" y1="132" x2="430" y2="132" strokeDasharray="3 4" />
              <line x1="430" y1="132" x2="540" y2="184" strokeDasharray="3 4" />
            </g>

            {/* Primary Track & Alternate Recovery Track */}
            <path
              d="M 60 189 L 580 189"
              fill="none"
              stroke={isRecovered ? "#27272A" : trackStroke}
              strokeWidth="2.5"
              strokeDasharray={isRecovered ? "4 4" : undefined}
              opacity={isRecovered ? 0.5 : 0.9}
            />
            <path
              d="M 160 189 C 210 189, 220 132, 270 132 L 420 132 C 470 132, 480 189, 540 189"
              fill="none"
              stroke={isRecovered ? "#22C55E" : "#27272A"}
              strokeWidth={isRecovered ? "2.5" : "1.5"}
              opacity={isRecovered ? 0.95 : 0.6}
            />

            {/* Foggy Square Zone over Central Hub */}
            <rect
              x="215"
              y="108"
              width="210"
              height="128"
              rx="8"
              fill="url(#fog-zone-grad)"
              stroke="#27272A"
              strokeDasharray="4 4"
            />
            <text
              x="320"
              y="124"
              textAnchor="middle"
              fill="#71717A"
              fontSize="9"
              fontFamily="monospace"
            >
              DENSE FOG ZONE ({preset.nodes[1].visibility})
            </text>

            {/* Drifting Translucent Fog Layers */}
            <motion.g
              animate={
                shouldAnimate ? { x: [-18, 22, -18] } : { x: 0 }
              }
              transition={{
                duration: 7,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            >
              <rect
                x="220"
                y="144"
                width="165"
                height="24"
                rx="12"
                fill="#A1A1AA"
                opacity="0.12"
              />
              <rect
                x="255"
                y="174"
                width="150"
                height="28"
                rx="14"
                fill="#D4D4D8"
                opacity="0.1"
              />
            </motion.g>

            {/* Station Nodes */}
            {[
              { x: 100, y: 189, node: preset.nodes[0] },
              { x: 320, y: 189, node: preset.nodes[1] },
              { x: 540, y: 189, node: preset.nodes[2] },
            ].map(({ x, y, node }) => (
              <g key={node.code}>
                <circle
                  cx={x}
                  cy={y}
                  r="6"
                  fill="#09090B"
                  stroke={isRecovered ? "#22C55E" : DOT_HEX[node.dot]}
                  strokeWidth="2.5"
                />
                <text
                  x={x}
                  y={y + 22}
                  textAnchor="middle"
                  fill="#FAFAFA"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="monospace"
                >
                  {node.code}
                </text>
                <text
                  x={x}
                  y={y + 34}
                  textAnchor="middle"
                  fill="#71717A"
                  fontSize="9"
                >
                  {node.name}
                </text>
              </g>
            ))}

            {/* Animated Train Emerging Through Fog */}
            <motion.g
              initial={{ x: 75, y: 180 }}
              animate={
                shouldAnimate
                  ? isRecovered
                    ? {
                        x: [75, 195, 310, 425, 515],
                        y: [180, 145, 123, 145, 180],
                      }
                    : {
                        x: [75, 250, 290, 505],
                        y: [180, 180, 180, 180],
                      }
                  : { x: isRecovered ? 310 : 265, y: isRecovered ? 123 : 180 }
              }
              transition={
                shouldAnimate
                  ? {
                      duration: 6.5,
                      repeat: Infinity,
                      ease: "easeInOut",
                    }
                  : { duration: 0.35 }
              }
            >
              {/* Headlight Cone */}
              <polygon points="56,9 112,-2 112,20" fill="url(#headlight-cone)" />
              {/* Train Consist */}
              <rect
                x="0"
                y="2"
                width="24"
                height="14"
                rx="3"
                fill="#18181B"
                stroke="#3F3F46"
              />
              <rect
                x="27"
                y="2"
                width="30"
                height="14"
                rx="3"
                fill="#FAFAFA"
              />
              <rect
                x="48"
                y="5"
                width="6"
                height="8"
                rx="1"
                fill={isRecovered ? "#22C55E" : trackStroke}
              />
              {/* Train Tag */}
              <rect
                x="2"
                y="-18"
                width="54"
                height="14"
                rx="3"
                fill="#111113"
                stroke={isRecovered ? "#22C55E" : trackStroke}
                strokeWidth="1"
              />
              <text
                x="29"
                y="-8"
                textAnchor="middle"
                fill="#FAFAFA"
                fontSize="8"
                fontFamily="monospace"
              >
                {isRecovered ? "FR-12393" : preset.incoming.train}
              </text>
            </motion.g>
          </svg>
        </div>

        {/* Floating Telemetry Cards (Overlap on desktop/tablet, stack cleanly on mobile) */}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 lg:mt-0">
          {/* Card 1: Top-Right Transfer Buffer */}
          <div className="rounded-lg border border-[#27272A] bg-[#111113]/95 p-3.5 shadow-2xl backdrop-blur-sm lg:absolute lg:-top-3 lg:-right-2 lg:z-30 lg:w-52">
            <div className="flex items-center justify-between text-[10px] tracking-wider text-[#71717A] uppercase">
              <span>Transfer Buffer</span>
              <span className="font-mono tabular-nums">
                {preset.transfer.connectingTrain}
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span
                className={`font-mono text-2xl font-semibold tabular-nums ${
                  isRecovered
                    ? "text-[#22C55E]"
                    : preset.transfer.bufferTone === "red"
                      ? "text-[#EF4444]"
                      : preset.transfer.bufferTone === "amber"
                        ? "text-[#F59E0B]"
                        : "text-[#22C55E]"
                }`}
              >
                {isRecovered ? "Bypassed" : preset.transfer.bufferLabel}
              </span>
              {!isRecovered && (
                <span className="text-[11px] text-[#71717A]">margin</span>
              )}
            </div>
            <p className="mt-1 font-mono text-[11px] text-[#A1A1AA] tabular-nums">
              {preset.transfer.depNote}
            </p>
          </div>

          {/* Card 2: Bottom-Left Visibility & Delay */}
          <div className="rounded-lg border border-[#27272A] bg-[#111113]/95 p-3.5 shadow-2xl backdrop-blur-sm lg:absolute lg:bottom-0 lg:-left-4 lg:z-30 lg:w-56">
            <div className="flex items-center justify-between text-[10px] tracking-wider text-[#71717A] uppercase">
              <span>Fog &amp; Delay</span>
              <span className="font-mono text-[#F59E0B] tabular-nums">
                {preset.incoming.delay}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[#27272A] bg-[#09090B] font-mono text-[11px] font-semibold text-[#FAFAFA] tabular-nums">
                {preset.nodes[1].visibility}
              </div>
              <div className="min-w-0 text-[11px] tabular-nums">
                <p className="truncate font-medium text-[#FAFAFA]">
                  {preset.nodes[1].name} ({preset.nodes[1].code})
                </p>
                <p className="text-[#71717A]">
                  Est {preset.incoming.est} (Sched {preset.incoming.sched})
                </p>
              </div>
            </div>
          </div>

          {/* Card 3: Bottom-Right Recovery Route */}
          <div className="rounded-lg border border-[#27272A] bg-[#18181B]/95 p-3.5 shadow-2xl backdrop-blur-sm lg:absolute lg:right-2 lg:bottom-0 lg:z-30 lg:w-64">
            <div className="flex items-center justify-between gap-2 text-[10px] tracking-wider text-[#71717A] uppercase">
              <span className="inline-flex items-center gap-1">
                <GitBranch className="h-3 w-3 text-[#A1A1AA]" />
                Recovery Option
              </span>
              <span
                className={`inline-flex items-center gap-1 font-mono font-semibold tabular-nums ${
                  preset.recovery.riskTone === "green"
                    ? "text-[#22C55E]"
                    : "text-[#F59E0B]"
                }`}
              >
                {preset.recovery.riskLabel}
                <ArrowRight className="h-2.5 w-2.5" />
              </span>
            </div>
            <p className="mt-1.5 font-mono text-xs font-semibold text-[#FAFAFA] tabular-nums">
              {preset.recovery.headline}
            </p>
            <p className="mt-0.5 text-[11px] text-[#A1A1AA] tabular-nums">
              {preset.recovery.detail}
            </p>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-[#71717A]">
        Running on simulated corridor scenarios. Timings shown in IST.
      </p>
    </div>
  );
}
