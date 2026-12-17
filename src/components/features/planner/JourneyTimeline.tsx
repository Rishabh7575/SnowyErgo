"use client";

import * as React from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Footprints,
  MapPin,
  TrainFront,
} from "lucide-react";
import type { Connection, ConnectionRisk, JourneyLeg } from "@/lib/types";
import { formatIstTime } from "@/lib/utils/timezone";
import { DataSourceBadge, RiskBadge } from "@/components/ui";

export interface JourneyTimelineProps {
  legs: readonly JourneyLeg[];
  connections: readonly Connection[];
  connectionRisks: readonly ConnectionRisk[];
}

export function JourneyTimeline({
  legs,
  connections,
  connectionRisks,
}: JourneyTimelineProps) {
  const [expandedLegIds, setExpandedLegIds] = React.useState<Set<string>>(
    () => new Set(legs[0] ? [legs[0].legId] : []),
  );

  function toggleLeg(legId: string) {
    setExpandedLegIds((prev) => {
      const next = new Set(prev);
      if (next.has(legId)) next.delete(legId);
      else next.add(legId);
      return next;
    });
  }

  return (
    <div className="space-y-4">
      {/* Horizontal Summary Strip (Desktop) / Vertical (Mobile) */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-stretch">
        {legs.map((leg, idx) => {
          const connection = connections[idx];
          const risk = connectionRisks[idx];
          const expanded = expandedLegIds.has(leg.legId);

          return (
            <React.Fragment key={leg.legId}>
              {/* Leg Node */}
              <div className="flex-1 rounded-xl border border-slate-400/20 bg-[#101827] p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <TrainFront className="h-4 w-4 text-[#53B8E8]" />
                      <span className="font-mono text-xs font-semibold text-[#53B8E8]">
                        {leg.trainNumber}
                      </span>
                      <span className="text-[11px] text-[#94A3B8]">
                        Leg {idx + 1}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-[#F1F5F9]">
                      {leg.originCode} → {leg.destinationCode}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleLeg(leg.legId)}
                    aria-expanded={expanded}
                    aria-label={`Toggle details for ${leg.trainNumber}`}
                    className="rounded-lg border border-slate-400/15 bg-[#19283A] p-1 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                  >
                    {expanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                <div className="mt-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="block text-[10px] text-[#94A3B8]">
                      Departs
                    </span>
                    <span className="font-mono text-[#F1F5F9]">
                      {formatIstTime(leg.scheduledDepartureIso)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] text-[#94A3B8]">
                      Projected Arr
                    </span>
                    <span className="font-mono text-amber-300">
                      {formatIstTime(leg.estimatedArrivalIso)}
                    </span>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-3 space-y-1.5 border-t border-slate-400/15 pt-2.5 text-[11px] text-[#94A3B8]">
                    <p className="font-medium text-[#F1F5F9]">
                      {leg.trainName}
                    </p>
                    <p>
                      Sched Arrival:{" "}
                      <span className="font-mono text-[#F1F5F9]">
                        {formatIstTime(leg.scheduledArrivalIso)}
                      </span>{" "}
                      • Delay:{" "}
                      <span className="font-mono text-amber-300">
                        +{leg.estimatedDelayMinutes}m
                      </span>
                    </p>
                    <div className="pt-0.5">
                      <DataSourceBadge
                        sourceType={leg.metadata.sourceType}
                        isSimulated={leg.metadata.isSimulated}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Transfer Connector Node */}
              {connection && risk && (
                <div className="flex flex-col justify-center rounded-xl border border-slate-400/15 bg-[#19283A]/70 p-3 lg:w-52 lg:shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#F1F5F9]">
                      <MapPin className="h-3.5 w-3.5 text-[#00C2A8]" />
                      {connection.transferStationCode}
                    </span>
                    <RiskBadge tier={risk.riskTier} compact />
                  </div>
                  <div className="mt-2 space-y-1 text-[11px] text-[#94A3B8]">
                    <p className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1">
                        <Footprints className="h-3 w-3" />
                        Min transfer
                      </span>
                      <span className="font-mono text-[#F1F5F9]">
                        {risk.requiredTransferMinutes}m
                      </span>
                    </p>
                    <p className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Eff. buffer
                      </span>
                      <span
                        className={
                          risk.effectiveTransferBufferMinutes < 10
                            ? "font-mono font-semibold text-amber-300"
                            : "font-mono font-semibold text-emerald-300"
                        }
                      >
                        +{Math.round(risk.effectiveTransferBufferMinutes)}m
                      </span>
                    </p>
                  </div>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
