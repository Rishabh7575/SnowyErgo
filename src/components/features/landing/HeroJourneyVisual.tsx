"use client";

import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  CloudFog,
  GitBranch,
  TrainFront,
} from "lucide-react";
import {
  DataSourceBadge,
  ElevatedCard,
  ProgressIndicator,
  RiskBadge,
} from "@/components/ui";

export function HeroJourneyVisual() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="relative"
    >
      <ElevatedCard className="overflow-hidden p-5 sm:p-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-400/15 pb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-2.5 w-2.5 rounded-full bg-rose-400" />
            <span className="text-xs font-semibold tracking-wide text-[#F1F5F9] uppercase">
              Corridor Monitor • PNBE → NDLS
            </span>
          </div>
          <div className="flex items-center gap-2">
            <DataSourceBadge sourceType="simulated" label="Simulated Scenario" />
            <RiskBadge tier="CRITICAL" compact />
          </div>
        </div>

        {/* Connected Stations Strip */}
        <div className="mt-5 grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-400/15 bg-[#101827] p-3">
            <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
              <span>ORIGIN</span>
              <span className="font-mono text-[#53B8E8]">PNBE</span>
            </div>
            <p className="mt-1 text-sm font-semibold text-[#F1F5F9]">
              Patna Jn
            </p>
            <p className="mt-1 text-[11px] text-amber-300">
              Fog: 260m (Moderate)
            </p>
          </div>

          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3">
            <div className="flex items-center justify-between text-[11px] text-rose-200">
              <span>TRANSFER HUB</span>
              <span className="font-mono font-semibold">PRYJ</span>
            </div>
            <p className="mt-1 text-sm font-semibold text-[#F1F5F9]">
              Prayagraj Jn
            </p>
            <p className="mt-1 flex items-center gap-1 text-[11px] text-rose-300">
              <CloudFog className="h-3 w-3 shrink-0" />
              Dense Fog (110m)
            </p>
          </div>

          <div className="rounded-xl border border-slate-400/15 bg-[#101827] p-3">
            <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
              <span>DESTINATION</span>
              <span className="font-mono text-[#53B8E8]">NDLS</span>
            </div>
            <p className="mt-1 text-sm font-semibold text-[#F1F5F9]">
              New Delhi
            </p>
            <p className="mt-1 text-[11px] text-amber-300">
              Fog: 140m (Dense)
            </p>
          </div>
        </div>

        {/* Incoming Train & Connection Buffer */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-400/15 bg-[#131F30] p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#F1F5F9]">
                <TrainFront className="h-3.5 w-3.5 text-[#53B8E8]" />
                FR-22401 Incoming
              </span>
              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] text-rose-300">
                +125m delay
              </span>
            </div>
            <div className="mt-2.5 flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Sched PRYJ: 11:00 IST</span>
              <span className="font-medium text-rose-300">Est: 13:05 IST</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-400/15 bg-[#131F30] p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#F1F5F9]">
                <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                Transfer Buffer (FR-12417)
              </span>
              <span className="font-mono text-[11px] font-semibold text-rose-400">
                -95m deficit
              </span>
            </div>
            <div className="mt-2.5">
              <ProgressIndicator
                value={8}
                tone="critical"
                label="Connecting dep: 11:50 IST (20m transfer req)"
              />
            </div>
          </div>
        </div>

        {/* Recovery Recommendation Strip */}
        <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-[#00C2A8]/35 bg-[#00C2A8]/10 p-3.5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-[#00C2A8]" />
            <div>
              <p className="text-xs font-semibold text-[#F1F5F9]">
                Recovery Option Ready: FR-12393 Winter Rajdhani (Direct)
              </p>
              <p className="text-[11px] text-[#94A3B8]">
                0 transfers • Eliminates Prayagraj connection risk • Est. NDLS
                20:45 IST
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#00C2A8]">
            LOW RISK <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </ElevatedCard>
    </motion.div>
  );
}
