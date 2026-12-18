"use client";

import { CloudFog } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataSourceBadge,
  EmptyState,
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
    return "Unavailable";
  }
}

export function WeatherWorkspace() {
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
        error={error ?? "Weather observations unavailable"}
        errorCode={errorCode}
        onRetry={() => void reload()}
        returnTo="/weather"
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
        title="Fog & Weather Intelligence"
        subtitle="Corridor station visibility, fog density, and dewpoint observations with explicit source provenance."
      />

      {data.weather.length === 0 ? (
        <EmptyState
          title="No weather observations available"
          description="No fog or visibility telemetry was returned by the active provider. Missing weather data is never treated as clear visibility."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.weather.map((obs) => (
            <Card key={`${obs.stationCode}-${obs.observedAtIso}`} className="border-[#27272A] bg-[#111113]">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <CloudFog className="h-4 w-4 text-[#FAFAFA]" />
                      {obs.stationCode}
                    </CardTitle>
                    <CardDescription className="mt-0.5 tabular-nums">
                      Observed: {formatIst(obs.observedAtIso)}
                    </CardDescription>
                  </div>
                  <DataSourceBadge
                    sourceType={obs.metadata.sourceType}
                    isSimulated={obs.metadata.isSimulated}
                  />
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#71717A]">Fog Severity</span>
                  <span className="font-mono font-semibold text-[#FAFAFA]">
                    {obs.fog.severity}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#71717A]">Visibility</span>
                  <span className="font-mono text-[#FAFAFA] tabular-nums">
                    {obs.fog.visibilityMeters}m
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#71717A]">Fog Density Index</span>
                  <span className="font-mono text-[#A1A1AA] tabular-nums">
                    {obs.fog.fogDensityIndex.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#71717A]">Expected Delay / 100km</span>
                  <span className="font-mono text-[#F59E0B] tabular-nums">
                    +{obs.fog.expectedDelayMinutesPer100Km}m
                  </span>
                </div>
                <p className="pt-1 text-[11px] text-[#71717A]">
                  {obs.fog.advisoryLabel}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
