"use client";

import Link from "next/link";
import { GitBranch } from "lucide-react";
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

export function AlternativesWorkspace() {
  const { data, loading, error, errorCode, reload } = usePlatformOverview(14);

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
        error={error ?? "Alternative route recommendations unavailable"}
        errorCode={errorCode}
        onRetry={() => void reload()}
        returnTo="/alternatives"
      />
    );
  }

  const withRecs = data.evaluatedJourneys.filter((j) => j.recommendation !== null);

  return (
    <div className="space-y-6">
      <ProviderProvenanceBanner
        dataMode={data.dataMode}
        providerStatus={data.providerStatus}
        generatedAtIso={data.generatedAtIso}
      />

      <SectionHeader
        title="Alternative Recovery Routes"
        subtitle="Ranked recovery itineraries generated via recovery-engine.ts, pruning impossible transfer windows."
      />

      {withRecs.length === 0 ? (
        <EmptyState
          title="No at-risk journeys require recovery"
          description="When a tracked journey escalates to MODERATE, HIGH, or CRITICAL connection risk, FogRoute computes ranked alternate routes here."
          action={
            <Link href="/planner">
              <Button size="sm">Explore Planner</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          {withRecs.map((item) => {
            const rec = item.recommendation!;
            return (
              <Card key={item.journey.journeyId} className="border-[#27272A] bg-[#111113]">
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <GitBranch className="h-4 w-4 text-[#FAFAFA]" />
                        Recovery for {item.journey.label}
                      </CardTitle>
                      <CardDescription className="mt-1">
                        Original risk: {rec.originalWorstRisk} ·{" "}
                        {rec.alternatives.length} feasible candidate(s)
                      </CardDescription>
                    </div>
                    <RiskBadge tier={rec.originalWorstRisk} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {!rec.feasibleAlternativesFound || rec.alternatives.length === 0 ? (
                    <p className="rounded-lg border border-[#27272A] bg-[#09090B] p-4 text-xs text-[#A1A1AA]">
                      {rec.fallbackAdvice ??
                        "No feasible alternative routes found within the current departure window."}
                    </p>
                  ) : (
                    rec.alternatives.map((alt) => (
                      <div
                        key={alt.routeId}
                        className="rounded-lg border border-[#27272A] bg-[#09090B] p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-mono text-xs font-semibold text-[#FAFAFA]">
                            {alt.legs.map((l) => l.trainNumber).join(" → ")}
                          </p>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                              {Math.round(alt.totalDurationMinutes)}m ·{" "}
                              {alt.transferCount} transfer(s) · Score{" "}
                              {alt.routeScore}
                            </span>
                            <RiskBadge tier={alt.worstConnectionRisk} />
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-[#A1A1AA]">
                          {alt.whyRecommended}
                        </p>
                        {alt.tradeoffs.length > 0 && (
                          <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-[#71717A]">
                            {alt.tradeoffs.map((t) => (
                              <li key={t}>{t}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
