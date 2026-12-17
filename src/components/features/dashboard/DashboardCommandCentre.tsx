"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CloudFog,
  Compass,
  GitBranch,
  MapPin,
  Route,
  ShieldAlert,
  TrainFront,
} from "lucide-react";
import { FOG_SEVERITY_STYLES } from "@/lib/design/tokens";
import type {
  DashboardCommandData,
  TrainOperationRow,
} from "@/lib/services/operations-data";
import {
  CorridorComparisonChart,
  DelayTrendChart,
  FogVisibilityChart,
  RiskDistributionChart,
} from "@/components/charts";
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
  DataTable,
  ElevatedCard,
  MetricCard,
  ProgressIndicator,
  RiskBadge,
  SearchInput,
  SectionHeader,
  Select,
  StatusIndicator,
  type DataTableColumn,
} from "@/components/ui";

const STATUS_BADGE_MAP: Record<
  TrainOperationRow["statusCode"],
  { label: string; className: string }
> = {
  ON_TIME: {
    label: "On Time (Sim)",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  SCHEDULED: {
    label: "Scheduled (Sim)",
    className: "border-slate-400/30 bg-slate-800 text-slate-300",
  },
  SLIGHT_DELAY: {
    label: "Slight Delay (Sim)",
    className: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  },
  MODERATE_DELAY: {
    label: "Moderate Delay (Sim)",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  HEAVY_DELAY: {
    label: "Heavy Delay (Sim)",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  },
  FOG_DIVERTED: {
    label: "Fog Diverted (Sim)",
    className: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  },
  CANCELLED: {
    label: "Cancelled (Sim)",
    className: "border-rose-500/40 bg-rose-500/20 text-rose-200",
  },
};

export function DashboardCommandCentre({
  data,
}: {
  data: DashboardCommandData;
}) {
  const [selectedStationCode, setSelectedStationCode] =
    React.useState<string>("PRYJ");
  const [trainSearch, setTrainSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");

  const selectedStation =
    data.stations.find((s) => s.code === selectedStationCode) ??
    data.stations[0];
  const selectedWeather = data.weather.find(
    (w) => w.stationCode === selectedStationCode,
  );
  const stationTrains = React.useMemo(
    () =>
      data.trainRows.filter(
        (t) =>
          t.currentStationCode === selectedStationCode ||
          t.nextStationCode === selectedStationCode ||
          t.destinationCode === selectedStationCode,
      ),
    [data.trainRows, selectedStationCode],
  );

  const corridorSegments: CorridorSegment[] = React.useMemo(
    () =>
      data.corridors.map((cor) => ({
        id: cor.id,
        label: cor.name,
        stationCodes: cor.stationCodes,
        status:
          cor.id === "cor-gangetic-trunk"
            ? "high-risk"
            : cor.id === "cor-awadh-diversion"
              ? "disrupted"
              : "normal",
      })),
    [data.corridors],
  );

  const filteredTrains = React.useMemo(() => {
    const query = trainSearch.trim().toLowerCase();
    return data.trainRows.filter((row) => {
      if (statusFilter === "DELAYED" && row.delayMinutes < 30) return false;
      if (statusFilter === "HEAVY" && row.delayMinutes < 60) return false;
      if (statusFilter === "ON_TIME" && row.delayMinutes >= 30) return false;

      if (!query) return true;
      return (
        row.trainNumber.toLowerCase().includes(query) ||
        row.trainName.toLowerCase().includes(query) ||
        row.nextStationCode.toLowerCase().includes(query) ||
        row.currentStationCode.toLowerCase().includes(query) ||
        row.destinationCode.toLowerCase().includes(query)
      );
    });
  }, [data.trainRows, trainSearch, statusFilter]);

  const trainColumns: readonly DataTableColumn<TrainOperationRow>[] = [
    {
      key: "trainNumber",
      header: "Train ID",
      sortValue: (r) => r.trainNumber,
      render: (r) => (
        <Link
          href={`/trains/${encodeURIComponent(r.trainId)}`}
          className="font-mono text-xs font-semibold text-[#53B8E8] hover:underline"
        >
          {r.trainNumber}
        </Link>
      ),
    },
    {
      key: "trainName",
      header: "Train Name",
      sortValue: (r) => r.trainName,
      render: (r) => (
        <div className="min-w-[180px]">
          <Link
            href={`/trains/${encodeURIComponent(r.trainId)}`}
            className="font-medium text-[#F1F5F9] hover:text-[#00C2A8]"
          >
            {r.trainName}
          </Link>
          <p className="text-[11px] text-[#94A3B8]">
            {r.trainType} • Dest {r.destinationCode}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Simulated Status",
      sortValue: (r) => r.statusCode,
      render: (r) => {
        const meta = STATUS_BADGE_MAP[r.statusCode];
        return (
          <span
            className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${meta.className}`}
          >
            {meta.label}
          </span>
        );
      },
    },
    {
      key: "nextStation",
      header: "Next Station",
      sortValue: (r) => r.nextStationCode,
      render: (r) => (
        <span className="font-mono text-xs text-[#F1F5F9]">
          {r.nextStationCode}
        </span>
      ),
    },
    {
      key: "schedArrival",
      header: "Sched. Arrival",
      sortValue: (r) => r.scheduledArrivalIso,
      render: (r) => (
        <span className="font-mono text-xs text-[#94A3B8]">
          {r.scheduledArrivalIst}
        </span>
      ),
    },
    {
      key: "estArrival",
      header: "Est. Arrival",
      sortValue: (r) => r.estimatedArrivalIso,
      render: (r) => (
        <span className="font-mono text-xs text-[#F1F5F9]">
          {r.estimatedArrivalIst}
        </span>
      ),
    },
    {
      key: "delay",
      header: "Delay",
      align: "right",
      sortValue: (r) => r.delayMinutes,
      render: (r) => (
        <span
          className={
            r.delayMinutes >= 60
              ? "font-mono font-semibold text-rose-400"
              : r.delayMinutes >= 30
                ? "font-mono font-semibold text-amber-300"
                : "font-mono text-emerald-300"
          }
        >
          +{r.delayMinutes}m
        </span>
      ),
    },
    {
      key: "source",
      header: "Data Source",
      render: (r) => (
        <DataSourceBadge
          sourceType={r.sourceType}
          isSimulated={r.isSimulated}
        />
      ),
    },
  ];

  const fogChartPoints = data.stationDelayDistribution.map((s) => ({
    timeIst: s.station,
    visibilityMeters: s.visibilityMeters,
  }));

  return (
    <div className="space-y-8">
      {/* Honest Demonstration Environment Banner */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#53B8E8]/30 bg-[#131F30] px-4 py-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <StatusIndicator status="SIMULATED" pulse />
          <span className="text-xs font-semibold tracking-wide text-[#F1F5F9]">
            DEMONSTRATION ENVIRONMENT — SIMULATED TRAIN TELEMETRY
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
          <span>{data.summary.freshnessLabel}</span>
          <DataSourceBadge sourceType="seeded" isSimulated />
        </div>
      </div>

      {/* A. TOP STATUS OVERVIEW */}
      <section aria-label="Operational Status Overview" className="space-y-3">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <MetricCard
            label="Monitoring"
            value="Active"
            subtitle="SeededWinterRailProvider"
            trend={{ label: "Simulated", tone: "neutral" }}
            icon={<Activity className="h-4 w-4" />}
          />
          <MetricCard
            label="Data Freshness"
            value="0m age"
            subtitle={data.referenceTimeIst}
            trend={{ label: "Snapshot", tone: "positive" }}
            icon={<Compass className="h-4 w-4" />}
          />
          <MetricCard
            label="Monitored Journeys"
            value={data.summary.activeJourneysCount}
            subtitle="Multi-leg winter itineraries"
            icon={<Route className="h-4 w-4" />}
          />
          <MetricCard
            label="Trains Monitored"
            value={data.summary.monitoredTrainsCount}
            subtitle="Across 7 corridor hubs"
            icon={<TrainFront className="h-4 w-4" />}
          />
          <MetricCard
            label="At-Risk Connections"
            value={data.summary.atRiskConnectionsCount}
            subtitle="Moderate, High or Critical"
            trend={{
              label:
                data.summary.atRiskConnectionsCount > 0 ? "Action Needed" : "Clear",
              tone:
                data.summary.atRiskConnectionsCount > 0 ? "critical" : "positive",
            }}
            icon={<ShieldAlert className="h-4 w-4" />}
          />
          <MetricCard
            label="Corridor Disruptions"
            value={data.summary.activeDisruptionsCount}
            subtitle="Trains >=30m fog delay"
            trend={{ label: "Dense Fog", tone: "warning" }}
            icon={<CloudFog className="h-4 w-4" />}
          />
        </div>
      </section>

      {/* B. MAIN COMMAND CENTRE (CorridorMap + Station Details + Critical Alerts) */}
      <section aria-label="Main Command Centre" className="space-y-4">
        <SectionHeader
          title="Railway Corridor Command Centre"
          subtitle="Click any station marker or hub pill to inspect fog visibility and corridor service exposure."
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              {data.stations.map((stn) => (
                <button
                  key={stn.code}
                  type="button"
                  onClick={() => setSelectedStationCode(stn.code)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                    selectedStationCode === stn.code
                      ? "border-[#00C2A8]/60 bg-[#00C2A8]/15 text-[#00C2A8]"
                      : "border-slate-400/20 bg-[#19283A] text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  {stn.code}
                </button>
              ))}
            </div>
          }
        />

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Corridor Map + Selected Station Details */}
          <div className="space-y-4 xl:col-span-8 min-w-0">
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle>Northern &amp; Eastern Winter Rail Network</CardTitle>
                  <CardDescription>
                    Station reference coordinates with fog severity &amp; disruption polylines
                  </CardDescription>
                </div>
                <DataSourceBadge sourceType="seeded" isSimulated />
              </CardHeader>
              <CardContent>
                <CorridorMap
                  stations={data.stations}
                  segments={corridorSegments}
                  weatherObservations={data.weather}
                  heightClass="h-[420px]"
                  onSelectStation={setSelectedStationCode}
                />
              </CardContent>
            </Card>

            {/* Selected Station Details Strip */}
            {selectedStation && (
              <ElevatedCard className="p-4">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#53B8E8]/30 bg-[#53B8E8]/10 text-[#53B8E8]">
                      <MapPin className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#F1F5F9]">
                          {selectedStation.name} ({selectedStation.code})
                        </h3>
                        {selectedWeather && (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              FOG_SEVERITY_STYLES[selectedWeather.fog.severity]
                                .badgeClass
                            }`}
                          >
                            {
                              FOG_SEVERITY_STYLES[selectedWeather.fog.severity]
                                .label
                            }
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#94A3B8]">
                        {selectedStation.state} • Zone {selectedStation.zone} •
                        Default transfer {selectedStation.defaultTransferMinutes}m
                      </p>
                    </div>
                  </div>

                  {selectedWeather && (
                    <div className="grid grid-cols-3 gap-4 rounded-lg border border-slate-400/15 bg-[#101827] px-3.5 py-2 text-xs">
                      <div>
                        <span className="block text-[10px] text-[#94A3B8]">
                          Visibility
                        </span>
                        <span className="font-mono font-semibold text-[#F1F5F9]">
                          {selectedWeather.fog.visibilityMeters}m
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#94A3B8]">
                          Temp / Dew
                        </span>
                        <span className="font-mono font-semibold text-[#F1F5F9]">
                          {selectedWeather.temperatureC}° /{" "}
                          {selectedWeather.dewPointC}°
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#94A3B8]">
                          Active Trains
                        </span>
                        <span className="font-mono font-semibold text-[#00C2A8]">
                          {stationTrains.length}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </ElevatedCard>
            )}
          </div>

          {/* Critical Alerts Panel */}
          <Card className="flex flex-col xl:col-span-4 min-w-0">
            <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-slate-400/15 pb-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-rose-400" />
                  Critical &amp; At-Risk Alerts
                </CardTitle>
                <CardDescription>
                  Actionable connection threats requiring recovery
                </CardDescription>
              </div>
              <Link href="/notifications">
                <Button variant="ghost" size="sm">
                  All
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="flex-1 space-y-3 pt-4">
              {data.notifications.map((alert) => (
                <div
                  key={alert.notificationId}
                  className="rounded-xl border border-slate-400/15 bg-[#101827] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <RiskBadge tier={alert.riskTier} compact />
                    <span className="font-mono text-[10px] text-[#94A3B8]">
                      {alert.journeyId}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#F1F5F9]">
                    {alert.title}
                  </p>
                  <p className="text-[11px] leading-relaxed text-[#94A3B8]">
                    {alert.message}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Link
                      href={`/alternatives?journeyId=${encodeURIComponent(alert.journeyId)}`}
                    >
                      <Button
                        size="sm"
                        leftIcon={<GitBranch className="h-3 w-3" />}
                      >
                        View Recovery
                      </Button>
                    </Link>
                    <Link
                      href={`/tracking?journeyId=${encodeURIComponent(alert.journeyId)}`}
                    >
                      <Button variant="ghost" size="sm">
                        Track
                      </Button>
                    </Link>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* C. JOURNEY RISK OVERVIEW */}
      <section aria-label="Journey Risk Overview" className="space-y-4">
        <SectionHeader
          title="Journey Risk Overview"
          subtitle="Evaluated connections across LOW, MODERATE, HIGH, and CRITICAL tiers"
        />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 min-w-0">
            <RiskDistributionChart data={data.riskDistribution} />
          </div>
          <div className="grid grid-cols-2 gap-4 lg:col-span-5">
            {data.riskDistribution.map((item) => (
              <Card key={item.tier} className="flex flex-col justify-between p-4">
                <div className="flex items-center justify-between">
                  <RiskBadge tier={item.tier} compact />
                  <span className="font-mono text-2xl font-semibold text-[#F1F5F9]">
                    {item.count}
                  </span>
                </div>
                <p className="mt-3 text-xs text-[#94A3B8]">
                  {item.tier === "CRITICAL"
                    ? "Immediate reroute required"
                    : item.tier === "HIGH"
                      ? "Stage backup itinerary"
                      : item.tier === "MODERATE"
                        ? "Monitor incoming delay"
                        : "Buffer within safe margin"}
                </p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* D. TRAIN OPERATIONS */}
      <section aria-label="Train Operations" className="space-y-4">
        <SectionHeader
          title="Train Operations"
          subtitle="Simulated winter corridor schedules, next-station tracking, and delay telemetry"
          actions={
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <SearchInput
                value={trainSearch}
                onChange={setTrainSearch}
                placeholder="Filter by train ID, name, or station..."
                className="w-full sm:w-64"
              />
              <Select
                aria-label="Filter trains by delay status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: "ALL", label: "All Statuses" },
                  { value: "ON_TIME", label: "On Time / <30m" },
                  { value: "DELAYED", label: "Delayed (>=30m)" },
                  { value: "HEAVY", label: "Heavy Delay (>=60m)" },
                ]}
              />
            </div>
          }
        />

        <DataTable
          rows={filteredTrains}
          columns={trainColumns}
          rowKey={(r) => r.trainId}
          emptyTitle="No matching trains"
          emptyDescription="Try clearing the search query or switching the delay filter."
        />
      </section>

      {/* E. DISRUPTION INTELLIGENCE */}
      <section aria-label="Disruption Intelligence" className="space-y-4">
        <SectionHeader
          title="Disruption & Fog Intelligence"
          subtitle="Corridor disruption comparison, hub fog severity, and historical demonstration trends"
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <CorridorComparisonChart data={data.corridorComparison} />
          <DelayTrendChart
            data={data.historicalDelayTrend}
            title="Historical Winter Delay Trend (Demo)"
            subtitle="Illustrative overnight fog delay accumulation vs seasonal baseline"
          />
          <FogVisibilityChart
            data={fogChartPoints}
            title="Station Visibility Distribution"
            subtitle="Current simulated visibility (m) across the 7 corridor hubs"
          />

          <Card>
            <CardHeader>
              <CardTitle>Hub Fog Severity Indicators</CardTitle>
              <CardDescription>
                Meteorological fog density index per station
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.weather.map((w) => (
                <ProgressIndicator
                  key={w.stationCode}
                  label={`${w.stationCode} — ${w.fog.visibilityMeters}m (${w.fog.severity.replace("_", " ")})`}
                  value={Math.round(w.fog.fogDensityIndex * 100)}
                  tone={
                    w.fog.fogDensityIndex >= 0.8
                      ? "critical"
                      : w.fog.fogDensityIndex >= 0.5
                        ? "high"
                        : w.fog.fogDensityIndex >= 0.25
                          ? "moderate"
                          : "low"
                  }
                  showValue
                />
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* F. RECENT JOURNEYS & G. RECENT NOTIFICATIONS */}
      <section
        aria-label="Recent Journeys and Notifications"
        className="grid grid-cols-1 gap-6 lg:grid-cols-12"
      >
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Monitored Journeys</CardTitle>
              <CardDescription>
                Saved multi-leg itineraries and current transfer risk
              </CardDescription>
            </div>
            <Link href="/planner">
              <Button variant="outline" size="sm">
                New Journey
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.journeyRows.map((row) => (
              <div
                key={row.journey.journeyId}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-400/15 bg-[#101827] p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#F1F5F9]">
                      {row.journey.originCode} → {row.journey.destinationCode}
                    </span>
                    <RiskBadge tier={row.worstRisk} compact />
                  </div>
                  <p className="text-xs text-[#94A3B8]">{row.journey.label}</p>
                  <p className="text-[11px] text-[#94A3B8]">
                    {row.connectionCount} connection • Updated{" "}
                    {row.updatedAtIst}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href={`/tracking?journeyId=${encodeURIComponent(row.journey.journeyId)}`}
                  >
                    <Button
                      variant="secondary"
                      size="sm"
                      rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                    >
                      View Journey
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#00C2A8]" />
                Recent Notifications
              </CardTitle>
              <CardDescription>
                Generated from active connection risk evaluations
              </CardDescription>
            </div>
            <Link href="/notifications">
              <Button variant="ghost" size="sm">
                View All
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.notifications.map((n) => (
              <Link
                key={n.notificationId}
                href={`/risk?journeyId=${encodeURIComponent(n.journeyId)}`}
                className="block rounded-xl border border-slate-400/15 bg-[#101827] p-3.5 transition-colors hover:border-[#00C2A8]/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <RiskBadge tier={n.riskTier} compact />
                  <span className="text-[11px] text-[#53B8E8]">
                    Inspect Risk →
                  </span>
                </div>
                <p className="mt-2 text-xs font-semibold text-[#F1F5F9]">
                  {n.title}
                </p>
                <p className="mt-1 line-clamp-2 text-[11px] text-[#94A3B8]">
                  {n.recommendedAction}
                </p>
              </Link>
            ))}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
