"use client";

import * as React from "react";
import Link from "next/link";
import { Clock, GitBranch, Route } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  RiskBadge,
  SectionHeader,
  SkeletonCard,
} from "@/components/ui";
import {
  OverviewAuthOrErrorState,
  ProviderProvenanceBanner,
  usePlatformOverview,
} from "@/components/features/overview/usePlatformOverview";

function formatIst(iso: string): string {
  try {
    return `${new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })} IST`;
  } catch {
    return "Invalid timestamp";
  }
}

export function TrackingWorkspace() {
  const { data, loading, error, errorCode, reload } = usePlatformOverview(14);
  const [selectedId, setSelectedId] = React.useState<string>("");

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (error || !data) {
    return (
      <OverviewAuthOrErrorState
        error={error ?? "Tracking data unavailable"}
        errorCode={errorCode}
        onRetry={() => void reload()}
        returnTo="/tracking"
      />
    );
  }

  const active =
    data.evaluatedJourneys.find((j) => j.journey.journeyId === selectedId) ??
    data.evaluatedJourneys[0] ??
    null;

  return (
    <div className="space-y-6">
      <ProviderProvenanceBanner
        dataMode={data.dataMode}
        providerStatus={data.providerStatus}
        generatedAtIso={data.generatedAtIso}
      />

      <SectionHeader
        title="Journey Tracking"
        subtitle="Ordered journey legs, transfer windows, telemetry freshness, and risk-engine status."
      />

      {!active ? (
        <EmptyState
          title="No journeys available to track"
          description="Save an itinerary in the Journey Planner to inspect legs, transfer buffers, and live risk updates."
          action={
            <Link href="/planner">
              <Button size="sm">Plan Journey</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {data.evaluatedJourneys.map((item) => {
              const selected = item.journey.journeyId === active.journey.journeyId;
              return (
                <button
                  key={item.journey.journeyId}
                  type="button"
                  onClick={() => setSelectedId(item.journey.journeyId)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    selected
                      ? "border-[#FAFAFA] bg-[#FAFAFA] text-[#09090B]"
                      : "border-[#27272A] bg-[#111113] text-[#A1A1AA] hover:border-[#3F3F46] hover:text-[#FAFAFA]"
                  }`}
                >
                  {item.journey.originCode} → {item.journey.destinationCode}
                </button>
              );
            })}
          </div>

          <Card className="border-[#27272A] bg-[#111113]">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Route className="h-4 w-4 text-[#FAFAFA]" />
                    {active.journey.label}
                  </CardTitle>
                  <CardDescription className="mt-1 tabular-nums">
                    Travel date: {active.journey.travelDateIst} · Updated:{" "}
                    {formatIst(active.journey.updatedAtIso)}
                  </CardDescription>
                </div>
                {active.worstRisk === "UNKNOWN" ? (
                  <span className="rounded-md border border-[#3F3F46] bg-[#18181B] px-2 py-0.5 text-xs text-[#A1A1AA]">
                    Unknown (Missing Data)
                  </span>
                ) : (
                  <RiskBadge tier={active.worstRisk} />
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {active.journey.legs.map((leg, idx) => {
                const riskAfter = active.connectionRisks[idx];
                const connAfter = active.journey.connections[idx];
                return (
                  <div key={leg.legId} className="space-y-3">
                    <div className="rounded-lg border border-[#27272A] bg-[#09090B] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-xs font-semibold text-[#FAFAFA]">
                          Leg {idx + 1}: {leg.trainNumber} — {leg.trainName}
                        </p>
                        <span className="rounded border border-[#27272A] bg-[#18181B] px-2 py-0.5 font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                          {leg.statusCode} · +{leg.estimatedDelayMinutes}m{" "}
                          {leg.metadata.isSimulated ? "(Sim)" : ""}
                        </span>
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                        <div>
                          <p className="text-[#71717A]">
                            Origin ({leg.originCode})
                          </p>
                          <p className="mt-0.5 font-mono text-[#FAFAFA] tabular-nums">
                            Est: {formatIst(leg.estimatedDepartureIso)}
                          </p>
                          <p className="font-mono text-[11px] text-[#71717A] tabular-nums">
                            Sched: {formatIst(leg.scheduledDepartureIso)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#71717A]">
                            Destination ({leg.destinationCode})
                          </p>
                          <p className="mt-0.5 font-mono text-[#FAFAFA] tabular-nums">
                            Est: {formatIst(leg.estimatedArrivalIso)}
                          </p>
                          <p className="font-mono text-[11px] text-[#71717A] tabular-nums">
                            Sched: {formatIst(leg.scheduledArrivalIso)}
                          </p>
                        </div>
                      </div>
                    </div>

                    {connAfter && riskAfter && (
                      <div className="ml-4 flex flex-col justify-between gap-2 rounded-lg border border-[#27272A] bg-[#18181B] p-3 text-xs sm:flex-row sm:items-center">
                        <div className="flex items-start gap-2">
                          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
                          <div>
                            <p className="font-medium text-[#FAFAFA]">
                              Transfer at {connAfter.transferWindow.transferStationName}{" "}
                              ({connAfter.transferStationCode})
                            </p>
                            <p className="text-[11px] text-[#A1A1AA] tabular-nums">
                              Effective buffer: {riskAfter.effectiveTransferBufferMinutes}m ·
                              Freshness: {riskAfter.dataFreshnessStatus}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <RiskBadge tier={riskAfter.riskTier} />
                          {riskAfter.riskTier !== "LOW" && (
                            <Link href="/alternatives">
                              <Button
                                variant="secondary"
                                size="sm"
                                leftIcon={<GitBranch className="h-3 w-3" />}
                              >
                                Alternatives
                              </Button>
                            </Link>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
