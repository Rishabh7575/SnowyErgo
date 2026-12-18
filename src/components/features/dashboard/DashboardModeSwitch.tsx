"use client";

import Link from "next/link";
import { ArrowRight, Bell, Compass, ShieldAlert, Route } from "lucide-react";
import type { DashboardCommandData } from "@/lib/services/operations-data";
import { useAuthSession } from "@/components/features/auth/AuthContext";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  MetricCard,
  RiskBadge,
  SectionHeader,
  SkeletonCard,
} from "@/components/ui";
import { DashboardCommandCentre } from "./DashboardCommandCentre";
import {
  OverviewAuthOrErrorState,
  ProviderProvenanceBanner,
  usePlatformOverview,
} from "@/components/features/overview/usePlatformOverview";

function AwsDashboardView() {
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
        error={error ?? "Overview unavailable"}
        errorCode={errorCode}
        onRetry={() => void reload()}
        returnTo="/dashboard"
      />
    );
  }

  return (
    <div className="space-y-6">
      <ProviderProvenanceBanner
        dataMode={data.dataMode}
        runtimeMode={data.runtimeMode}
        providerHealth={data.providerHealth}
        providerStatus={data.providerStatus}
        generatedAtIso={data.generatedAtIso}
      />

      <SectionHeader
        title="Tracked Journey Command Centre"
        subtitle="Authenticated user journeys, risk summaries, and DynamoDB alert delivery status."
        actions={
          <Link href="/planner">
            <Button size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
              Plan New Journey
            </Button>
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Active Journeys"
          value={data.aggregation.activeJourneysCount}
          subtitle="Persisted in FogRouteJourneys"
          icon={<Route className="h-4 w-4" />}
        />
        <MetricCard
          label="At-Risk Connections"
          value={data.aggregation.atRiskConnectionsCount}
          subtitle="HIGH or CRITICAL risk tier"
          icon={<ShieldAlert className="h-4 w-4" />}
        />
        <MetricCard
          label="Unread Alerts"
          value={data.aggregation.notificationSummary.unread}
          subtitle={`${data.aggregation.notificationSummary.sent} email(s) sent via SNS`}
          icon={<Bell className="h-4 w-4" />}
        />
        <MetricCard
          label="Missing / Stale Data"
          value={data.aggregation.missingOrStaleJourneysCount}
          subtitle="Never treated as zero risk"
          icon={<Compass className="h-4 w-4" />}
        />
      </div>

      {data.evaluatedJourneys.length === 0 ? (
        <EmptyState
          title="No tracked journeys yet"
          description="Plan a multi-leg itinerary and save it to Amazon DynamoDB to enable EventBridge disruption monitoring and risk alerts."
          action={
            <Link href="/planner">
              <Button size="sm">Open Journey Planner</Button>
            </Link>
          }
        />
      ) : (
        <Card className="border-[#27272A] bg-[#111113]">
          <CardHeader>
            <CardTitle>Your Tracked Journeys</CardTitle>
            <CardDescription>
              Evaluated server-side via risk-engine.ts using persisted legs and
              available provider observations.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.evaluatedJourneys.map((item) => (
              <div
                key={item.journey.journeyId}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#27272A] bg-[#09090B] p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#FAFAFA]">
                    {item.journey.label}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-[#71717A] tabular-nums">
                    {item.journey.originCode} → {item.journey.destinationCode} ·{" "}
                    {item.journey.legs.length} leg(s) ·{" "}
                    {item.hasMissingOrStaleData
                      ? "Stale/missing telemetry"
                      : item.minEffectiveBufferMinutes !== null
                        ? `Min buffer ${item.minEffectiveBufferMinutes}m`
                        : "Direct service"}
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  {item.worstRisk === "UNKNOWN" ? (
                    <span className="rounded-md border border-[#3F3F46] bg-[#18181B] px-2 py-0.5 text-[11px] text-[#A1A1AA]">
                      Unknown (Missing Data)
                    </span>
                  ) : (
                    <RiskBadge tier={item.worstRisk} />
                  )}
                  <Link href="/tracking">
                    <Button variant="secondary" size="sm">
                      Track
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function DashboardModeSwitch({
  localData,
}: {
  localData: DashboardCommandData;
}) {
  const auth = useAuthSession();

  if (auth.loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (auth.dataMode === "aws") {
    return <AwsDashboardView />;
  }

  return <DashboardCommandCentre data={localData} />;
}
