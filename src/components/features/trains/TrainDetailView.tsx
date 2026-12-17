"use client";

import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  CloudFog,
  Compass,
  Gauge,
  Route,
  TrainFront,
} from "lucide-react";
import { FOG_SEVERITY_STYLES } from "@/lib/design/tokens";
import type { TrainDetailViewModel } from "@/lib/services/train-search-service";
import {
  CorridorMap,
  type CorridorSegment,
} from "@/components/maps/CorridorMap";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataSourceBadge,
  ElevatedCard,
  MetricCard,
  StatusIndicator,
} from "@/components/ui";

export function TrainDetailView({ detail }: { detail: TrainDetailViewModel }) {
  const {
    train,
    corridorName,
    originStation,
    destinationStation,
    totalDurationMinutes,
    scheduledDepartureIst,
    scheduledArrivalIst,
    estimatedArrivalIst,
    lastUpdatedIst,
    stationTimeline,
    corridorIntelligence,
    operationalInsights,
    allStations,
    weatherObservations,
  } = detail;

  const corridorSegments: CorridorSegment[] = [
    {
      id: `train-route-${train.trainId}`,
      label: `${train.trainNumber} — ${train.trainName}`,
      stationCodes: corridorIntelligence.routeStationCodes,
      status: corridorIntelligence.routeStatus,
    },
  ];

  const worstFogMeta =
    FOG_SEVERITY_STYLES[corridorIntelligence.worstFogSeverity];

  return (
    <div className="space-y-6">
      {/* Top breadcrumb / demo bar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <Link
          href="/trains"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Train Search
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <StatusIndicator status="SIMULATED" />
          <DataSourceBadge
            sourceType={train.metadata.sourceType}
            isSimulated={train.metadata.isSimulated}
          />
        </div>
      </div>

      {/* A. Train Overview Header */}
      <ElevatedCard className="p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-md border border-[#53B8E8]/35 bg-[#53B8E8]/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#53B8E8]">
                {train.trainNumber}
              </span>
              <span className="rounded-md border border-slate-400/20 bg-[#101827] px-2 py-0.5 text-[11px] text-[#94A3B8]">
                {train.trainType}
              </span>
              <span className="text-xs text-[#94A3B8]">{corridorName}</span>
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-[#F1F5F9]">
              {train.trainName}
            </h1>

            <p className="text-xs text-[#94A3B8]">
              {originStation?.name ?? train.originStationCode} (
              {train.originStationCode}) →{" "}
              {destinationStation?.name ?? train.destinationStationCode} (
              {train.destinationStationCode}) • Last updated {lastUpdatedIst}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={`/planner?origin=${encodeURIComponent(train.originStationCode)}&destination=${encodeURIComponent(train.destinationStationCode)}`}
            >
              <Button
                size="sm"
                leftIcon={<Route className="h-3.5 w-3.5" />}
                rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
              >
                Plan Journey on Corridor
              </Button>
            </Link>
          </div>
        </div>
      </ElevatedCard>

      {/* D. Operational Insights KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Current Delay (Sim)"
          value={`+${operationalInsights.delayMinutes}m`}
          subtitle={`Current hub: ${operationalInsights.currentStationCode} → Next: ${operationalInsights.nextStationCode}`}
          trend={{
            label: train.status.statusCode.replace("_", " "),
            tone:
              operationalInsights.delayMinutes >= 60
                ? "critical"
                : operationalInsights.delayMinutes >= 25
                  ? "warning"
                  : "positive",
          }}
          icon={<TrainFront className="h-4 w-4" />}
        />
        <MetricCard
          label="Expected Dest. Arrival"
          value={estimatedArrivalIst.replace("18 Dec 2026, ", "")}
          subtitle={`Scheduled: ${scheduledArrivalIst}`}
          icon={<Clock className="h-4 w-4" />}
        />
        <MetricCard
          label="Journey Duration"
          value={`${Math.floor(totalDurationMinutes / 60)}h ${totalDurationMinutes % 60}m`}
          subtitle={`Departs ${scheduledDepartureIst}`}
          icon={<Compass className="h-4 w-4" />}
        />
        <MetricCard
          label="Freshness & Confidence"
          value={`${operationalInsights.freshnessAgeMinutes}m age`}
          subtitle={`Confidence: ${operationalInsights.confidence} • Winter OTP ${
            operationalInsights.historicalOnTimeRate !== null
              ? `${Math.round(operationalInsights.historicalOnTimeRate * 100)}%`
              : "N/A"
          }`}
          icon={<Gauge className="h-4 w-4" />}
        />
      </div>

      {/* Main Content: B. Station Timeline + C. Corridor Intelligence & Map */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* B. Complete Station Timeline */}
        <Card className="xl:col-span-7">
          <CardHeader>
            <CardTitle>Complete Station Timeline</CardTitle>
            <CardDescription>
              Scheduled vs. simulated estimated timings, checkpoint delays, and
              station fog conditions
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="relative space-y-4 border-l border-slate-400/20 pl-6">
              {stationTimeline.map((stop) => {
                const wxMeta = stop.weather
                  ? FOG_SEVERITY_STYLES[stop.weather.fog.severity]
                  : null;
                const delay =
                  stop.arrivalDelayMinutes ?? stop.departureDelayMinutes ?? 0;

                return (
                  <li key={stop.stationId} className="relative">
                    {/* Node marker */}
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[31px] top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border ${
                        stop.checkpointState === "PASSED"
                          ? "border-emerald-400 bg-emerald-400/20 text-emerald-300"
                          : stop.checkpointState === "CURRENT"
                            ? "border-[#00C2A8] bg-[#00C2A8] shadow-[0_0_12px_rgba(0,194,168,0.6)]"
                            : "border-slate-500 bg-[#101827]"
                      }`}
                    >
                      {stop.checkpointState === "PASSED" && (
                        <CheckCircle2 className="h-2.5 w-2.5" />
                      )}
                    </span>

                    <div className="rounded-xl border border-slate-400/15 bg-[#101827] p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#53B8E8]">
                            {stop.stationCode}
                          </span>
                          <span className="text-sm font-semibold text-[#F1F5F9]">
                            {stop.stationName}
                          </span>
                          <span className="rounded bg-[#19283A] px-1.5 py-0.5 text-[10px] text-[#94A3B8]">
                            {stop.checkpointState}
                          </span>
                        </div>

                        <span
                          className={
                            delay >= 60
                              ? "font-mono text-xs font-semibold text-rose-400"
                              : delay >= 25
                                ? "font-mono text-xs font-semibold text-amber-300"
                                : "font-mono text-xs text-emerald-300"
                          }
                        >
                          +{delay}m
                        </span>
                      </div>

                      <div className="mt-2.5 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                        <div>
                          <span className="block text-[10px] text-[#94A3B8]">
                            Sched. Arr / Dep
                          </span>
                          <span className="font-mono text-[#F1F5F9]">
                            {stop.scheduledArrivalIst ?? "—"} /{" "}
                            {stop.scheduledDepartureIst ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-[#94A3B8]">
                            Est. Arr / Dep
                          </span>
                          <span className="font-mono text-amber-300">
                            {stop.estimatedArrivalIst ?? "—"} /{" "}
                            {stop.estimatedDepartureIst ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-[#94A3B8]">
                            Platform / Halt
                          </span>
                          <span className="font-mono text-[#94A3B8]">
                            PF {stop.platform} • {stop.haltMinutes}m
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-[#94A3B8]">
                            Distance
                          </span>
                          <span className="font-mono text-[#94A3B8]">
                            {stop.distanceFromOriginKm} km
                          </span>
                        </div>
                      </div>

                      {stop.weather && wxMeta && (
                        <div className="mt-2.5 flex items-center justify-between border-t border-slate-400/10 pt-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 text-[#94A3B8]">
                            <CloudFog className="h-3.5 w-3.5 text-[#53B8E8]" />
                            Station Fog: {wxMeta.label} (
                            {stop.weather.fog.visibilityMeters}m)
                          </span>
                          <span className="text-[#94A3B8]">
                            {stop.weather.temperatureC}°C / Dew{" "}
                            {stop.weather.dewPointC}°C
                          </span>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>

        {/* C. Corridor Intelligence & Route Map */}
        <div className="space-y-6 xl:col-span-5">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Selected Train Corridor Map</CardTitle>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${worstFogMeta.badgeClass}`}
                >
                  {worstFogMeta.label}
                </span>
              </div>
              <CardDescription>
                Approximate station-to-station route visualization (not live GPS)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <CorridorMap
                stations={allStations}
                segments={corridorSegments}
                weatherObservations={weatherObservations}
                heightClass="h-[340px]"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Corridor Fog &amp; Disruption Summary</CardTitle>
              <CardDescription>
                Stations along {train.trainNumber} with visibility under 500m
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {corridorIntelligence.affectedStations.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">
                  No dense fog advisories reported along this train&apos;s stops.
                </p>
              ) : (
                corridorIntelligence.affectedStations.map((stn) => {
                  const style = FOG_SEVERITY_STYLES[stn.severity];
                  return (
                    <div
                      key={stn.stationCode}
                      className="flex items-center justify-between rounded-lg border border-slate-400/15 bg-[#101827] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#F1F5F9]">
                          {stn.stationName}
                        </span>{" "}
                        <span className="font-mono text-[#53B8E8]">
                          ({stn.stationCode})
                        </span>
                      </div>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${style.badgeClass}`}
                      >
                        {stn.visibilityMeters}m • {style.label}
                      </span>
                    </div>
                  );
                })
              )}

              <p className="rounded-lg border border-slate-400/15 bg-[#101827]/70 p-2.5 text-[11px] text-[#94A3B8]">
                {operationalInsights.disclaimer}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
