"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CloudFog,
  GitBranch,
  TrainFront,
} from "lucide-react";
import type {
  ConnectionRisk,
  Journey,
  Station,
  Train,
  WeatherObservation,
} from "@/lib/types";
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
  MetricCard,
  ProgressIndicator,
  RiskBadge,
  SectionHeader,
  Tabs,
  useToast,
  type DataTableColumn,
} from "@/components/ui";

export interface PlatformOverviewPreviewProps {
  stations: Station[];
  trains: Train[];
  weather: WeatherObservation[];
  journeys: Journey[];
  risksByJourneyId: Record<string, ConnectionRisk[]>;
}

const CORRIDOR_SEGMENTS: readonly CorridorSegment[] = [
  {
    id: "seg-gangetic",
    label: "Patna - Prayagraj - Kanpur - Delhi (Fog Trunk)",
    stationCodes: ["PNBE", "PRYJ", "CNB", "NDLS"],
    status: "high-risk",
  },
  {
    id: "seg-awadh",
    label: "Varanasi - Lucknow - Kanpur (Alternate Corridor)",
    stationCodes: ["BSB", "LKO", "CNB"],
    status: "disrupted",
  },
  {
    id: "seg-grand-chord",
    label: "Gaya - Varanasi - Prayagraj Link",
    stationCodes: ["GAYA", "BSB", "PRYJ"],
    status: "normal",
  },
];

const DELAY_TREND_SAMPLE = [
  { label: "00:00", delayMinutes: 15, baselineMinutes: 12 },
  { label: "02:00", delayMinutes: 28, baselineMinutes: 18 },
  { label: "04:00", delayMinutes: 54, baselineMinutes: 24 },
  { label: "06:00", delayMinutes: 85, baselineMinutes: 30 },
  { label: "08:00", delayMinutes: 125, baselineMinutes: 34 },
  { label: "10:00", delayMinutes: 98, baselineMinutes: 28 },
];

const FOG_VISIBILITY_SAMPLE = [
  { timeIst: "01:00", visibilityMeters: 420 },
  { timeIst: "03:00", visibilityMeters: 180 },
  { timeIst: "05:00", visibilityMeters: 65 },
  { timeIst: "06:30", visibilityMeters: 42 },
  { timeIst: "08:30", visibilityMeters: 110 },
  { timeIst: "10:30", visibilityMeters: 290 },
];

const CORRIDOR_COMPARISON_SAMPLE = [
  { corridor: "Gangetic Trunk", avgDelayMinutes: 74, disruptedTrains: 4 },
  { corridor: "Awadh Diversion", avgDelayMinutes: 25, disruptedTrains: 2 },
  { corridor: "Grand Chord", avgDelayMinutes: 28, disruptedTrains: 1 },
];

export function PlatformOverviewPreview({
  stations,
  trains,
  weather,
  journeys,
  risksByJourneyId,
}: PlatformOverviewPreviewProps) {
  const { pushToast } = useToast();
  const [activeTab, setActiveTab] = React.useState("corridor");

  const allRisks = React.useMemo(
    () => Object.values(risksByJourneyId).flat(),
    [risksByJourneyId],
  );

  const riskDistribution = React.useMemo(() => {
    const counts = { LOW: 0, MODERATE: 0, HIGH: 0, CRITICAL: 0 };
    for (const r of allRisks) {
      counts[r.riskTier] += 1;
    }
    return [
      { tier: "LOW" as const, count: counts.LOW },
      { tier: "MODERATE" as const, count: counts.MODERATE },
      { tier: "HIGH" as const, count: counts.HIGH },
      { tier: "CRITICAL" as const, count: counts.CRITICAL },
    ];
  }, [allRisks]);

  const disruptedCount = trains.filter(
    (t) => t.status.delayMinutes >= 30,
  ).length;
  const denseFogHubs = weather.filter(
    (w) => w.fog.visibilityMeters < 200,
  ).length;

  const journeyColumns: readonly DataTableColumn<Journey>[] = [
    {
      key: "label",
      header: "Journey",
      sortValue: (row) => row.label,
      render: (row) => (
        <div className="min-w-[200px]">
          <p className="font-medium text-[#F1F5F9]">{row.label}</p>
          <p className="text-[11px] text-[#94A3B8]">
            {row.originCode} → {row.destinationCode} • {row.legs.length} legs
          </p>
        </div>
      ),
    },
    {
      key: "buffer",
      header: "Effective Buffer",
      align: "right",
      sortValue: (row) =>
        risksByJourneyId[row.journeyId]?.[0]?.effectiveTransferBufferMinutes ??
        0,
      render: (row) => {
        const risk = risksByJourneyId[row.journeyId]?.[0];
        const buf = risk?.effectiveTransferBufferMinutes ?? 0;
        return (
          <span
            className={
              buf < 0
                ? "font-mono font-semibold text-rose-400"
                : "font-mono text-[#F1F5F9]"
            }
          >
            {buf > 0 ? `+${buf}m` : `${buf}m`}
          </span>
        );
      },
    },
    {
      key: "risk",
      header: "Connection Risk",
      sortValue: (row) =>
        risksByJourneyId[row.journeyId]?.[0]?.heuristicRiskScore ?? 0,
      render: (row) => {
        const risk = risksByJourneyId[row.journeyId]?.[0];
        return <RiskBadge tier={risk?.riskTier ?? "LOW"} />;
      },
    },
    {
      key: "probability",
      header: "Success Prob.",
      align: "right",
      render: (row) => {
        const risk = risksByJourneyId[row.journeyId]?.[0];
        if (!risk || risk.connectionSuccessProbability === null) {
          return <span className="text-[#94A3B8]">Heuristic only</span>;
        }
        return (
          <span className="font-mono text-[#F1F5F9]">
            {Math.round(risk.connectionSuccessProbability * 100)}%
          </span>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Winter Corridor Operations"
        subtitle="Real-time UI shell preview backed by Phase 1 seeded winter-fog datasets and intelligence engines."
        badge={<DataSourceBadge sourceType="seeded" isSimulated />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                pushToast({
                  title: "Seeded Telemetry Active",
                  description:
                    "Displaying deterministic Northern/Eastern India winter corridor scenarios.",
                  tone: "info",
                })
              }
            >
              Inspect Data Mode
            </Button>
            <Link href="/planner">
              <Button size="sm" leftIcon={<GitBranch className="h-3.5 w-3.5" />}>
                Plan Journey
              </Button>
            </Link>
          </div>
        }
      />

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Corridor Trains"
          value={trains.length}
          subtitle={`${disruptedCount} experiencing >=30m fog delay`}
          trend={{ label: "Seeded Schedule", tone: "neutral" }}
          icon={<TrainFront className="h-4 w-4" />}
        />
        <MetricCard
          label="Dense Fog Hubs"
          value={`${denseFogHubs}/${stations.length}`}
          subtitle="Visibility below 200m threshold"
          trend={{ label: "CNB 42m Severe", tone: "critical" }}
          icon={<CloudFog className="h-4 w-4" />}
        />
        <MetricCard
          label="Critical Transfers"
          value={riskDistribution.find((d) => d.tier === "CRITICAL")?.count ?? 0}
          subtitle="Evaluated via ConnectionRiskEngine"
          trend={{ label: "Recovery Ready", tone: "warning" }}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <MetricCard
          label="Recovery Coverage"
          value="100%"
          subtitle="Direct & multi-leg graph paths available"
          trend={{ label: "Deterministic", tone: "positive" }}
          icon={<Activity className="h-4 w-4" />}
        />
      </div>

      {/* View switcher */}
      <Tabs
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { id: "corridor", label: "Corridor Map & Risk" },
          { id: "analytics", label: "Delay & Fog Charts" },
        ]}
      />

      {activeTab === "corridor" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Card className="xl:col-span-7 min-w-0">
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle>Northern &amp; Eastern Corridor Network</CardTitle>
                <CardDescription>
                  Interactive station visibility &amp; corridor disruption overlay
                </CardDescription>
              </div>
              <DataSourceBadge sourceType="seeded" isSimulated />
            </CardHeader>
            <CardContent>
              <CorridorMap
                stations={stations}
                segments={CORRIDOR_SEGMENTS}
                weatherObservations={weather}
              />
            </CardContent>
          </Card>

          <div className="space-y-6 xl:col-span-5 min-w-0">
            <RiskDistributionChart data={riskDistribution} />

            <Card>
              <CardHeader>
                <CardTitle>Hub Fog Severity Index</CardTitle>
                <CardDescription>
                  Worst-affected stations along Patna–Delhi trunk
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {weather.slice(0, 4).map((w) => (
                  <ProgressIndicator
                    key={w.stationCode}
                    label={`${w.stationCode} — ${w.fog.visibilityMeters}m visibility`}
                    value={Math.round(w.fog.fogDensityIndex * 100)}
                    tone={
                      w.fog.fogDensityIndex >= 0.8
                        ? "critical"
                        : w.fog.fogDensityIndex >= 0.5
                          ? "high"
                          : "moderate"
                    }
                    showValue
                  />
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <DelayTrendChart data={DELAY_TREND_SAMPLE} />
          <FogVisibilityChart data={FOG_VISIBILITY_SAMPLE} />
          <CorridorComparisonChart data={CORRIDOR_COMPARISON_SAMPLE} />
        </div>
      )}

      {/* Sample Journeys Table */}
      <div className="space-y-3">
        <SectionHeader
          title="Evaluated Demonstration Journeys"
          subtitle="Multi-leg itineraries scored by ConnectionRiskEngine"
        />
        <DataTable
          rows={journeys}
          columns={journeyColumns}
          rowKey={(row) => row.journeyId}
        />
      </div>
    </div>
  );
}
