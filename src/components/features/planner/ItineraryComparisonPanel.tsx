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
    <Card className="border-[#A1A1AA]/30">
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
              <tr className="border-b border-[#27272A] text-[#A1A1AA]">
                <th className="py-2.5 pr-4 font-medium">Metric</th>
                {itineraries.map((itin) => (
                  <th key={itin.itineraryId} className="px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#A1A1AA]">
                        {itin.legs.map((l) => l.trainNumber).join(" → ")}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemove(itin.itineraryId)}
                        aria-label={`Remove ${itin.itineraryId} from comparison`}
                        className="rounded p-0.5 text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              <tr>
                <td className="py-2.5 pr-4 text-[#A1A1AA]">Total Duration</td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 font-mono font-semibold text-[#FAFAFA]"
                  >
                    {Math.floor(itin.totalDurationMinutes / 60)}h{" "}
                    {itin.totalDurationMinutes % 60}m
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#A1A1AA]">Transfers</td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 font-mono text-[#FAFAFA]"
                  >
                    {itin.transferCount}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#A1A1AA]">Waiting Time</td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 font-mono text-[#FAFAFA]"
                  >
                    {itin.totalWaitingMinutes}m
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#A1A1AA]">Connection Risk</td>
                {itineraries.map((itin) => (
                  <td key={itin.itineraryId} className="px-3 py-2.5">
                    <RiskBadge tier={itin.worstRiskTier} compact />
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#A1A1AA]">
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
                <td className="py-2.5 pr-4 text-[#A1A1AA]">Data Confidence</td>
                {itineraries.map((itin) => (
                  <td
                    key={itin.itineraryId}
                    className="px-3 py-2.5 text-[#FAFAFA]"
                  >
                    {itin.dataConfidence} ({itin.freshnessStatus})
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pr-4 text-[#A1A1AA]">Action</td>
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
