"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  GitBranch,
  ShieldAlert,
} from "lucide-react";
import type { LandingRescueScenario } from "@/lib/services/operations-data";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ElevatedCard,
  RiskBadge,
  Tabs,
} from "@/components/ui";

export function LandingRescuePreview({
  scenarios,
}: {
  scenarios: readonly LandingRescueScenario[];
}) {
  const [selectedId, setSelectedId] = React.useState(scenarios[0]?.id ?? "");
  const active = scenarios.find((s) => s.id === selectedId) ?? scenarios[0];

  if (!active) {
    return null;
  }

  const incomingLeg = active.journey.legs[0]!;
  const outgoingLeg = active.journey.legs[1]!;
  const risk = active.connectionRisk;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={active.id}
          onChange={setSelectedId}
          layoutId="landing-rescue-tabs"
          items={scenarios.map((s) => ({
            id: s.id,
            label: s.tabLabel,
          }))}
        />
        <span className="font-mono text-[11px] text-[#71717A]">
          SIMULATED CORRIDOR TELEMETRY
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">{active.summaryTitle}</CardTitle>
              <CardDescription>
                Evaluated by ConnectionRiskEngine at{" "}
                {active.journey.connections[0]?.transferStationCode} hub
              </CardDescription>
            </div>
            <RiskBadge tier={risk.riskTier} />
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3">
                <p className="text-[10px] text-[#71717A] uppercase">
                  Sched. Arrival
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-[#FAFAFA] tabular-nums">
                  {active.scheduledArrivalIst}
                </p>
                <p className="font-mono text-[10px] text-[#71717A] tabular-nums">
                  {incomingLeg.trainNumber}
                </p>
              </div>
              <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3">
                <p className="text-[10px] text-[#71717A] uppercase">
                  Predicted Arrival
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-[#F59E0B] tabular-nums">
                  {active.predictedArrivalIst}
                </p>
                <p className="font-mono text-[10px] text-[#71717A] tabular-nums">
                  +{incomingLeg.estimatedDelayMinutes}m delay
                </p>
              </div>
              <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3">
                <p className="text-[10px] text-[#71717A] uppercase">
                  Next Departure
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-[#FAFAFA] tabular-nums">
                  {active.connectingDepartureIst}
                </p>
                <p className="font-mono text-[10px] text-[#71717A] tabular-nums">
                  {outgoingLeg.trainNumber}
                </p>
              </div>
              <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3">
                <p className="text-[10px] text-[#71717A] uppercase">
                  Effective Buffer
                </p>
                <p
                  className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                    risk.effectiveTransferBufferMinutes < 0
                      ? "text-[#EF4444]"
                      : risk.effectiveTransferBufferMinutes < 15
                        ? "text-[#F59E0B]"
                        : "text-[#22C55E]"
                  }`}
                >
                  {risk.effectiveTransferBufferMinutes > 0
                    ? `+${risk.effectiveTransferBufferMinutes}m`
                    : `${risk.effectiveTransferBufferMinutes}m`}
                </p>
                <p className="font-mono text-[10px] text-[#71717A] tabular-nums">
                  Req: {risk.requiredTransferMinutes}m
                </p>
              </div>
            </div>

            <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2 font-medium text-[#FAFAFA]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-[#A1A1AA]" />
                  Engine Assessment
                </span>
                <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                  {risk.connectionSuccessProbability !== null
                    ? `${Math.round(risk.connectionSuccessProbability * 100)}% success prob.`
                    : `Heuristic ${risk.heuristicRiskScore}/100`}
                </span>
              </div>
              <p className="mt-1.5 leading-relaxed text-[#A1A1AA]">
                {risk.explanation}
              </p>
              <p className="mt-2 font-medium text-[#FAFAFA]">
                Action: {risk.recommendedAction}
              </p>
            </div>
          </CardContent>
        </Card>

        <ElevatedCard className="lg:col-span-6">
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                {active.recommendation
                  ? "Recommended Recovery Routes"
                  : "No Recovery Switch Needed"}
              </CardTitle>
              <CardDescription>
                {active.recommendation
                  ? "Ranked by deterministic graph search avoiding impossible transfers"
                  : "Transfer buffer comfortably exceeds station minimum"}
              </CardDescription>
            </div>
            <GitBranch className="h-4 w-4 text-[#A1A1AA]" />
          </CardHeader>

          <CardContent className="space-y-3">
            {active.recommendation &&
            active.recommendation.alternatives.length > 0 ? (
              active.recommendation.alternatives.map((alt, idx) => (
                <div
                  key={alt.routeId}
                  className="rounded-md border border-[#27272A] bg-[#111113] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded border border-[#27272A] bg-[#18181B] font-mono text-[11px] font-semibold text-[#FAFAFA] tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#FAFAFA] tabular-nums">
                        {alt.legs.map((l) => l.trainNumber).join(" -> ")}
                      </span>
                      <span className="text-[11px] text-[#71717A] tabular-nums">
                        ({alt.transferCount} transfer
                        {alt.transferCount === 1 ? "" : "s"})
                      </span>
                    </div>
                    <RiskBadge tier={alt.worstConnectionRisk} compact />
                  </div>
                  <p className="mt-1.5 text-xs text-[#A1A1AA]">
                    {alt.whyRecommended}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-4 font-mono text-[11px] text-[#71717A] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-[#A1A1AA]" />
                      Total: {Math.floor(alt.totalDurationMinutes / 60)}h{" "}
                      {alt.totalDurationMinutes % 60}m
                    </span>
                    <span className="text-[#FAFAFA]">
                      Score: {alt.routeScore}/100
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="flex items-start gap-3 rounded-md border border-[#22C55E]/30 bg-[#22C55E]/10 p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#22C55E]" />
                <div>
                  <p className="text-sm font-semibold text-[#FAFAFA]">
                    Original Itinerary Protected
                  </p>
                  <p className="mt-1 text-xs text-[#A1A1AA] tabular-nums">
                    With a +{risk.effectiveTransferBufferMinutes}m effective
                    buffer at {active.journey.connections[0]?.transferStationCode}
                    , this connection remains safe without rerouting.
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Link href="/alternatives">
                <Button
                  variant="outline"
                  size="sm"
                  rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                >
                  Open Recovery Explorer
                </Button>
              </Link>
              <Link href="/dashboard">
                <Button size="sm">Inspect in Console</Button>
              </Link>
            </div>
          </CardContent>
        </ElevatedCard>
      </div>
    </div>
  );
}
