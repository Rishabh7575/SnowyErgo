"use client";

import { X } from "lucide-react";
import type { PlannedItinerary } from "@/lib/engines";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  RiskBadge,
} from "@/components/ui";

export interface ItineraryComparisonPanelProps {
  itineraries: readonly PlannedItinerary[];
  onRemove: (itineraryId: string) => void;
  onSelect: (itineraryId: string) => void;
}

export function ItineraryComparisonPanel({
  itineraries,
  onRemove,
  onSelect,
}: ItineraryComparisonPanelProps) {
  if (itineraries.length === 0) {
    return null;
  }

  return (
    <Card className="border-[#53B8E8]/30">
      <CardHeader>
        <CardTitle>Side-by-Side Itinerary Comparison ({itineraries.length}/3)</CardTitle>
        <CardDescription>
          Compare transit duration, transfer wait, connection risk, and data
          confidence. Composite scores reflect deterministic ranking heuristics,
          not guaranteed arrival outcomes.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-400/15 text-[#94A3B8]">
                <th className="py-2.5 pr-4 font-medium">Metric</th>
                {itineraries.map((itin) => (
                  <th key={itin.itineraryId} className="px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#53B8E8]">
                        {itin.legs.map((l) => l.trainNumber).join(" → ")}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemove(itin.itineraryId)}
                        aria-label={`Remove ${itin.itineraryId} from comparison`}
                        className="rounded p-0.5 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10">
              <tr>
                <td className="py-2.5 pr-4 text-[#94A3B8]">Total Duration</td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 font-mono font-semibold text-[#F1F5F9]"
                  >
                    {Math.floor(itin.totalDurationMinutes / 60)}h{" "}
                    {itin.totalDurationMinutes % 60}m
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#94A3B8]">Transfers</td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 font-mono text-[#F1F5F9]"
                  >
                    {itin.transferCount}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#94A3B8]">Waiting Time</td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 font-mono text-[#F1F5F9]"
                  >
                    {itin.totalWaitingMinutes}m
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#94A3B8]">Connection Risk</td>
                {itineraries.map((itin) => (
                  <td key={itin.itineraryId} className="px-3 py-2.5">
                    <RiskBadge tier={itin.worstRiskTier} compact />
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#94A3B8]">
                  Est. Final Arrival
                </td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 font-mono text-amber-300"
                  >
                    {itin.estimatedArrivalIst}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#94A3B8]">Data Confidence</td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 text-[#F1F5F9]"
                  >
                    {itin.dataConfidence} ({itin.freshnessStatus})
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#94A3B8]">Action</td>
                {itineraries.map((itin) => (
                  <td key={itin.itineraryId} className="px-3 py-2.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onSelect(itin.itineraryId)}
                    >
                      Inspect
                    </Button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
