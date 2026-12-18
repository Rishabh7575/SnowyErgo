"use client";

import Link from "next/link";
import { ShieldAlert, GitBranch } from "lucide-react";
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

export function RiskWorkspace() {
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
        error={error ?? "Risk intelligence unavailable"}
        errorCode={errorCode}
        onRetry={() => void reload()}
        returnTo="/risk"
      />
    );
  }

  const withConnections = data.evaluatedJourneys.filter(
    (item) => item.connectionRisks.length > 0,
  );

  return (
    <div className="space-y-6">
      <ProviderProvenanceBanner
        dataMode={data.dataMode}
        providerStatus={data.providerStatus}
        generatedAtIso={data.generatedAtIso}
      />

      <SectionHeader
        title="Connection Intelligence"
        subtitle="Per-connection risk assessments computed strictly via risk-engine.ts. Numerical probabilities are withheld whenever uncertainty or telemetry is insufficient."
      />

      {withConnections.length === 0 ? (
        <EmptyState
          title="No connecting journeys evaluated"
          description="Direct journeys carry zero transfer risk. Save a multi-leg connecting journey in the planner to inspect connection risk factors."
          action={
            <Link href="/planner">
              <Button size="sm">Plan Connecting Journey</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          {withConnections.map((item) => (
            <Card key={item.journey.journeyId} className="border-[#27272A] bg-[#111113]">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[#FAFAFA]" />
                      {item.journey.label}
                    </CardTitle>
                    <CardDescription className="mt-1">
                      Overall risk:{" "}
                      {item.worstRisk === "UNKNOWN"
                        ? "Unknown (Missing Data)"
                        : item.worstRisk}{" "}
                      · {item.connectionRisks.length} connection(s)
                    </CardDescription>
                  </div>
                  {item.worstRisk !== "UNKNOWN" && (
                    <RiskBadge tier={item.worstRisk} />
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {item.connectionRisks.map((risk) => {
                  const hasCalibratedProb =
                    risk.probabilityBasis === "UNCERTAINTY_DISTRIBUTION" &&
                    risk.connectionSuccessProbability !== null;
                  return (
                    <div
                      key={risk.connectionId}
                      className="space-y-3 rounded-lg border border-[#27272A] bg-[#09090B] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-xs font-semibold text-[#FAFAFA]">
                          {risk.connectionId}
                        </p>
                        <RiskBadge tier={risk.riskTier} />
                      </div>

                      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-4">
                        <div>
                          <span className="block text-[11px] text-[#71717A]">
                            Effective Buffer
                          </span>
                          <span className="font-mono font-semibold text-[#FAFAFA] tabular-nums">
                            {risk.effectiveTransferBufferMinutes}m
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-[#71717A]">
                            Success Probability
                          </span>
                          <span className="font-mono font-semibold text-[#A1A1AA] tabular-nums">
                            {hasCalibratedProb
                              ? `${Math.round(risk.connectionSuccessProbability! * 100)}%`
                              : "Withheld (heuristic only)"}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-[#71717A]">
                            Heuristic Score
                          </span>
                          <span className="font-mono font-semibold text-[#FAFAFA] tabular-nums">
                            {risk.heuristicRiskScore}/100
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] text-[#71717A]">
                            Telemetry Freshness
                          </span>
                          <span className="font-mono font-semibold text-[#FAFAFA]">
                            {risk.dataFreshnessStatus}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-[#A1A1AA]">
                        {risk.explanation}
                      </p>

                      {risk.factors.length > 0 && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {risk.factors.map((f) => (
                            <div
                              key={f.code}
                              className="rounded border border-[#27272A] bg-[#111113] px-3 py-2 text-[11px]"
                            >
                              <p className="font-medium text-[#FAFAFA]">
                                {f.label}
                              </p>
                              <p className="mt-0.5 text-[#71717A]">{f.detail}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <p className="text-xs font-medium text-[#FAFAFA]">
                          Action: {risk.recommendedAction}
                        </p>
                        {risk.riskTier !== "LOW" && (
                          <Link href="/alternatives">
                            <Button
                              variant="secondary"
                              size="sm"
                              leftIcon={<GitBranch className="h-3.5 w-3.5" />}
                            >
                              View Recovery Routes
                            </Button>
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
