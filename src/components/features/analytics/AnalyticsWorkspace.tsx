"use client";

import * as React from "react";
import { AlertCircle } from "lucide-react";
import { RiskDistributionChart } from "@/components/charts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  MetricCard,
  SectionHeader,
  SkeletonCard,
} from "@/components/ui";
import {
  OverviewAuthOrErrorState,
  ProviderProvenanceBanner,
  usePlatformOverview,
} from "@/components/features/overview/usePlatformOverview";

export function AnalyticsWorkspace() {
  const [days, setDays] = React.useState(14);
  const { data, loading, error, errorCode, reload } = usePlatformOverview(days);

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
        error={error ?? "Analytics unavailable"}
        errorCode={errorCode}
        onRetry={() => void reload()}
        returnTo="/analytics"
      />
    );
  }

  return (
    <div className="space-y-6">
      <ProviderProvenanceBanner
        dataMode={data.dataMode}
        providerStatus={data.providerStatus}
        generatedAtIso={data.generatedAtIso}
      />

      <SectionHeader
        title="Operational Analytics"
        subtitle="Aggregated strictly from persisted journeys and deduplicated notification records."
        actions={
          <div className="flex gap-1.5" role="group" aria-label="Date range">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  days === d
                    ? "border-[#FAFAFA] bg-[#FAFAFA] text-[#09090B]"
                    : "border-[#27272A] bg-[#111113] text-[#A1A1AA] hover:text-[#FAFAFA]"
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
        }
      />

      {data.aggregation.sampleSizeNotice && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p>{data.aggregation.sampleSizeNotice}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Unique Alerts"
          value={data.aggregation.notificationSummary.total}
          subtitle={`Deduplicated (${days}d window)`}
        />
        <MetricCard
          label="SNS Emails Sent"
          value={data.aggregation.notificationSummary.sent}
          subtitle="Confirmed SNS Publish"
        />
        <MetricCard
          label="SNS Pending / Failed"
          value={
            data.aggregation.notificationSummary.pending +
            data.aggregation.notificationSummary.failed
          }
          subtitle={`${data.aggregation.notificationSummary.failed} failed`}
        />
        <MetricCard
          label="Disrupted Journeys"
          value={data.aggregation.disruptedJourneysCount}
          subtitle={`of ${data.evaluatedJourneys.length} tracked`}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <RiskDistributionChart
          data={data.aggregation.riskDistribution}
          title="Connection Risk Distribution"
          subtitle="Evaluated connections grouped by risk tier"
        />

        <Card className="border-[#27272A] bg-[#111113]">
          <CardHeader>
            <CardTitle>Alert Volume ({days}d)</CardTitle>
            <CardDescription>
              Unique alerts bucketed by UTC date
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data.aggregation.analyticsSeries.length === 0 ? (
              <EmptyState
                title="No alert history in window"
                description="No deduplicated alerts were recorded within the selected date range."
              />
            ) : (
              <div className="space-y-2">
                {data.aggregation.analyticsSeries.map((bucket) => (
                  <div
                    key={bucket.dateKey}
                    className="flex items-center justify-between rounded border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs tabular-nums"
                  >
                    <span className="font-mono text-[#FAFAFA]">
                      {bucket.dateKey}
                    </span>
                    <span className="text-[#A1A1AA]">
                      {bucket.alerts} total ·{" "}
                      <span className="text-[#EF4444]">
                        {bucket.highOrCritical} high/critical
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
