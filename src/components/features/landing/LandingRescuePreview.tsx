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
  DataSourceBadge,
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
        <DataSourceBadge
          sourceType="simulated"
          label="DEMONSTRATION ENVIRONMENT — SIMULATED TRAIN TELEMETRY"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Threatened Connection Card */}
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
              <div className="rounded-lg border border-slate-400/15 bg-[#101827] p-3">
                <p className="text-[10px] text-[#94A3B8] uppercase">
                  Sched. Arrival
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-[#F1F5F9]">
                  {active.scheduledArrivalIst}
                </p>
                <p className="text-[10px] text-[#94A3B8]">
                  {incomingLeg.trainNumber}
                </p>
              </div>
              <div className="rounded-lg border border-slate-400/15 bg-[#101827] p-3">
                <p className="text-[10px] text-[#94A3B8] uppercase">
                  Predicted Arrival
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-amber-300">
                  {active.predictedArrivalIst}
                </p>
                <p className="text-[10px] text-[#94A3B8]">
                  +{incomingLeg.estimatedDelayMinutes}m delay
                </p>
              </div>
              <div className="rounded-lg border border-slate-400/15 bg-[#101827] p-3">
                <p className="text-[10px] text-[#94A3B8] uppercase">
                  Next Departure
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-[#F1F5F9]">
                  {active.connectingDepartureIst}
                </p>
                <p className="text-[10px] text-[#94A3B8]">
                  {outgoingLeg.trainNumber}
                </p>
              </div>
              <div className="rounded-lg border border-slate-400/15 bg-[#101827] p-3">
                <p className="text-[10px] text-[#94A3B8] uppercase">
                  Effective Buffer
                </p>
                <p
                  className={
                    risk.effectiveTransferBufferMinutes < 0
                      ? "mt-1 font-mono text-sm font-semibold text-rose-400"
                      : risk.effectiveTransferBufferMinutes < 15
                        ? "mt-1 font-mono text-sm font-semibold text-amber-300"
                        : "mt-1 font-mono text-sm font-semibold text-emerald-300"
                  }
                >
                  {risk.effectiveTransferBufferMinutes > 0
                    ? `+${risk.effectiveTransferBufferMinutes}m`
                    : `${risk.effectiveTransferBufferMinutes}m`}
                </p>
                <p className="text-[10px] text-[#94A3B8]">
                  Req: {risk.requiredTransferMinutes}m
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-400/15 bg-[#101827]/80 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2 font-medium text-[#F1F5F9]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-[#53B8E8]" />
                  Engine Assessment
                </span>
                <span className="font-mono text-[11px] text-[#94A3B8]">
                  {risk.connectionSuccessProbability !== null
                    ? `${Math.round(risk.connectionSuccessProbability * 100)}% success prob.`
                    : `Heuristic ${risk.heuristicRiskScore}/100`}
                </span>
              </div>
              <p className="mt-1.5 leading-relaxed text-[#94A3B8]">
                {risk.explanation}
              </p>
              <p className="mt-2 font-medium text-[#00C2A8]">
                Action: {risk.recommendedAction}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Recovery Recommendation Card */}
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
            <GitBranch className="h-4 w-4 text-[#00C2A8]" />
          </CardHeader>

          <CardContent className="space-y-3">
            {active.recommendation &&
            active.recommendation.alternatives.length > 0 ? (
              active.recommendation.alternatives.map((alt, idx) => (
                <div
                  key={alt.routeId}
                  className="rounded-xl border border-slate-400/20 bg-[#131F30] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#00C2A8]/20 font-mono text-[11px] font-bold text-[#00C2A8]">
                        {idx + 1}
                      </span>
                      <span className="text-xs font-semibold text-[#F1F5F9]">
                        {alt.legs.map((l) => l.trainNumber).join(" → ")}
                      </span>
                      <span className="text-[11px] text-[#94A3B8]">
                        ({alt.transferCount} transfer
                        {alt.transferCount === 1 ? "" : "s"})
                      </span>
                    </div>
                    <RiskBadge tier={alt.worstConnectionRisk} compact />
                  </div>
                  <p className="mt-1.5 text-xs text-[#94A3B8]">
                    {alt.whyRecommended}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[#94A3B8]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-[#53B8E8]" />
                      Total: {Math.floor(alt.totalDurationMinutes / 60)}h{" "}
                      {alt.totalDurationMinutes % 60}m
                    </span>
                    <span className="font-mono text-[#00C2A8]">
                      Score: {alt.routeScore}/100
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <p className="text-sm font-semibold text-emerald-200">
                    Original Itinerary Protected
                  </p>
                  <p className="mt-1 text-xs text-emerald-200/80">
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
