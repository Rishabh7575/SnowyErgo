import {
  SEEDED_CORRIDORS,
  SEEDED_REFERENCE_TIME_ISO,
  SEEDED_SIMULATION_DISCLAIMER,
} from "@/lib/data";
import {
  evaluateJourneyConnections,
  recommendAlternativeRoutes,
} from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import type {
  AlertNotification,
  ConnectionRisk,
  CorridorRef,
  Journey,
  RecoveryRecommendation,
  RiskTier,
  Station,
  Train,
  WeatherObservation,
} from "@/lib/types";
import { formatIstDateTime, formatIstTime } from "@/lib/utils/timezone";

export interface LandingRescueScenario {
  id: string;
  tabLabel: string;
  summaryTitle: string;
  journey: Journey;
  connectionRisk: ConnectionRisk;
  recommendation: RecoveryRecommendation | null;
  scheduledArrivalIst: string;
  predictedArrivalIst: string;
  connectingDepartureIst: string;
}

export interface TrainOperationRow {
  trainId: string;
  trainNumber: string;
  trainName: string;
  trainType: Train["trainType"];
  corridorId: string;
  statusCode: Train["status"]["statusCode"];
  currentStationCode: string;
  nextStationCode: string;
  destinationCode: string;
  scheduledArrivalIso: string;
  estimatedArrivalIso: string;
  scheduledArrivalIst: string;
  estimatedArrivalIst: string;
  delayMinutes: number;
  isSimulated: boolean;
  sourceType: Train["metadata"]["sourceType"];
}

export interface JourneySummaryRow {
  journey: Journey;
  worstRisk: RiskTier;
  connectionCount: number;
  minEffectiveBufferMinutes: number | null;
  updatedAtIst: string;
  risks: ConnectionRisk[];
}

export interface DashboardCommandData {
  referenceTimeIso: string;
  referenceTimeIst: string;
  disclaimer: string;
  summary: {
    monitoringStatus: "SIMULATED";
    freshnessLabel: string;
    activeJourneysCount: number;
    monitoredTrainsCount: number;
    atRiskConnectionsCount: number;
    activeDisruptionsCount: number;
  };
  stations: Station[];
  corridors: CorridorRef[];
  weather: WeatherObservation[];
  trainRows: TrainOperationRow[];
  journeyRows: JourneySummaryRow[];
  riskDistribution: Array<{ tier: RiskTier; count: number }>;
  corridorComparison: Array<{
    corridor: string;
    avgDelayMinutes: number;
    disruptedTrains: number;
  }>;
  stationDelayDistribution: Array<{
    station: string;
    visibilityMeters: number;
    expectedDelayPer100Km: number;
  }>;
  historicalDelayTrend: Array<{
    label: string;
    delayMinutes: number;
    baselineMinutes: number;
  }>;
  notifications: AlertNotification[];
}

const RISK_ORDER: Record<RiskTier, number> = {
  LOW: 0,
  MODERATE: 1,
  HIGH: 2,
  CRITICAL: 3,
};

function maxRiskTier(risks: readonly ConnectionRisk[]): RiskTier {
  let worst: RiskTier = "LOW";
  for (const r of risks) {
    if (RISK_ORDER[r.riskTier] > RISK_ORDER[worst]) {
      worst = r.riskTier;
    }
  }
  return worst;
}

export async function getLandingRescueScenarios(): Promise<
  LandingRescueScenario[]
> {
  const provider = new SeededWinterRailProvider();
  const referenceIso = provider.getReferenceTimeIso();
  const journeys = await provider.listSampleJourneys();

  const scenarios: LandingRescueScenario[] = [];

  for (const journey of journeys) {
    const risks = await evaluateJourneyConnections(journey, provider, {
      evaluatedAtIso: referenceIso,
    });
    const primaryRisk = risks[0];
    const incomingLeg = journey.legs[0];
    const outgoingLeg = journey.legs[1];
    if (!primaryRisk || !incomingLeg || !outgoingLeg) {
      continue;
    }

    const totalScheduledDuration = Math.round(
      (Date.parse(journey.legs[journey.legs.length - 1]!.scheduledArrivalIso) -
        Date.parse(incomingLeg.scheduledDepartureIso)) /
        60_000,
    );

    const recommendation =
      primaryRisk.riskTier === "LOW"
        ? null
        : await recommendAlternativeRoutes(
            {
              journeyId: journey.journeyId,
              originCode: journey.originCode,
              destinationCode: journey.destinationCode,
              earliestDepartureIso: incomingLeg.scheduledDepartureIso,
              maxTransfers: 2,
              maxResults: 3,
              originalDurationMinutes: totalScheduledDuration,
              originalWorstRisk: primaryRisk.riskTier,
              excludedTrainSequences: [
                journey.legs.map((l) => l.trainNumber),
              ],
              evaluatedAtIso: referenceIso,
            },
            provider,
          );

    const tabLabel =
      primaryRisk.riskTier === "CRITICAL"
        ? "Critical Disruption (PNBE → NDLS)"
        : primaryRisk.riskTier === "LOW"
          ? "Protected Connection (GAYA → NDLS)"
          : "Moderate Fog Delay (PNBE → NDLS)";

    scenarios.push({
      id: journey.journeyId,
      tabLabel,
      summaryTitle: journey.label,
      journey,
      connectionRisk: primaryRisk,
      recommendation,
      scheduledArrivalIst: formatIstTime(incomingLeg.scheduledArrivalIso),
      predictedArrivalIst: formatIstTime(incomingLeg.estimatedArrivalIso),
      connectingDepartureIst: formatIstTime(outgoingLeg.scheduledDepartureIso),
    });
  }

  // Order Critical first so the hero/rescue preview immediately demonstrates recovery
  return scenarios.sort(
    (a, b) =>
      RISK_ORDER[b.connectionRisk.riskTier] -
      RISK_ORDER[a.connectionRisk.riskTier],
  );
}

export async function getDashboardCommandData(): Promise<DashboardCommandData> {
  const provider = new SeededWinterRailProvider();
  const referenceIso = provider.getReferenceTimeIso();

  const [stations, trains, weather, journeys] = await Promise.all([
    provider.listStations(),
    provider.listTrains(),
    provider.listWeatherObservations(),
    provider.listSampleJourneys(),
  ]);

  const journeyRows: JourneySummaryRow[] = [];
  const allRisks: ConnectionRisk[] = [];
  const notifications: AlertNotification[] = [];

  for (const journey of journeys) {
    const risks = await evaluateJourneyConnections(journey, provider, {
      evaluatedAtIso: referenceIso,
    });
    allRisks.push(...risks);

    const worstRisk = maxRiskTier(risks);
    const minBuffer =
      risks.length > 0
        ? Math.min(...risks.map((r) => r.effectiveTransferBufferMinutes))
        : null;

    journeyRows.push({
      journey,
      worstRisk,
      connectionCount: journey.connections.length,
      minEffectiveBufferMinutes: minBuffer,
      updatedAtIst: formatIstDateTime(journey.updatedAtIso),
      risks,
    });

    for (const risk of risks) {
      if (risk.riskTier === "CRITICAL" || risk.riskTier === "HIGH" || risk.riskTier === "MODERATE") {
        notifications.push({
          notificationId: `ntf-${journey.journeyId}-${risk.connectionId}`,
          userId: journey.userId,
          journeyId: journey.journeyId,
          connectionId: risk.connectionId,
          riskTier: risk.riskTier,
          title:
            risk.riskTier === "CRITICAL"
              ? `Missed Connection Projected (${journey.originCode} → ${journey.destinationCode})`
              : `Tight Transfer Warning (${journey.originCode} → ${journey.destinationCode})`,
          message: risk.explanation,
          recommendedAction: risk.recommendedAction,
          read: false,
          createdAtIso: referenceIso,
          metadata: journey.metadata,
        });
      }
    }
  }

  const counts: Record<RiskTier, number> = {
    LOW: 0,
    MODERATE: 0,
    HIGH: 0,
    CRITICAL: 0,
  };
  for (const risk of allRisks) {
    counts[risk.riskTier] += 1;
  }

  const trainRows: TrainOperationRow[] = trains.map((train) => {
    const destStop = train.stops[train.stops.length - 1];
    const schedArr = destStop?.scheduledArrivalIso ?? referenceIso;
    const estArr = destStop?.estimatedArrivalIso ?? schedArr;

    return {
      trainId: train.trainId,
      trainNumber: train.trainNumber,
      trainName: train.trainName,
      trainType: train.trainType,
      corridorId: train.corridorId,
      statusCode: train.status.statusCode,
      currentStationCode:
        train.status.currentStationCode ?? train.originStationCode,
      nextStationCode:
        train.status.nextStationCode ?? train.destinationStationCode,
      destinationCode: train.destinationStationCode,
      scheduledArrivalIso: schedArr,
      estimatedArrivalIso: estArr,
      scheduledArrivalIst: formatIstTime(schedArr),
      estimatedArrivalIst: formatIstTime(estArr),
      delayMinutes: train.status.delayMinutes,
      isSimulated: train.metadata.isSimulated,
      sourceType: train.metadata.sourceType,
    };
  });

  const corridorComparison = SEEDED_CORRIDORS.map((corridor) => {
    const corTrains = trains.filter((t) => t.corridorId === corridor.id);
    const avgDelay =
      corTrains.length > 0
        ? Math.round(
            corTrains.reduce((sum, t) => sum + t.status.delayMinutes, 0) /
              corTrains.length,
          )
        : 0;
    const disrupted = corTrains.filter(
      (t) => t.status.delayMinutes >= 30,
    ).length;

    return {
      corridor: corridor.name.split(" ")[0] ?? corridor.id,
      avgDelayMinutes: avgDelay,
      disruptedTrains: disrupted,
    };
  });

  const stationDelayDistribution = weather.map((w) => ({
    station: w.stationCode,
    visibilityMeters: w.fog.visibilityMeters,
    expectedDelayPer100Km: w.fog.expectedDelayMinutesPer100Km,
  }));

  const atRiskConnectionsCount = allRisks.filter(
    (r) => r.riskTier !== "LOW",
  ).length;
  const activeDisruptionsCount = trains.filter(
    (t) => t.status.delayMinutes >= 30,
  ).length;

  notifications.sort(
    (a, b) => RISK_ORDER[b.riskTier] - RISK_ORDER[a.riskTier],
  );

  return {
    referenceTimeIso: SEEDED_REFERENCE_TIME_ISO,
    referenceTimeIst: formatIstDateTime(SEEDED_REFERENCE_TIME_ISO),
    disclaimer: SEEDED_SIMULATION_DISCLAIMER,
    summary: {
      monitoringStatus: "SIMULATED",
      freshnessLabel: `Snapshot ${formatIstTime(SEEDED_REFERENCE_TIME_ISO)}`,
      activeJourneysCount: journeys.length,
      monitoredTrainsCount: trains.length,
      atRiskConnectionsCount,
      activeDisruptionsCount,
    },
    stations,
    corridors: [...SEEDED_CORRIDORS],
    weather,
    trainRows,
    journeyRows,
    riskDistribution: [
      { tier: "LOW", count: counts.LOW },
      { tier: "MODERATE", count: counts.MODERATE },
      { tier: "HIGH", count: counts.HIGH },
      { tier: "CRITICAL", count: counts.CRITICAL },
    ],
    corridorComparison,
    stationDelayDistribution,
    historicalDelayTrend: [
      { label: "00:00 IST", delayMinutes: 18, baselineMinutes: 12 },
      { label: "02:00 IST", delayMinutes: 34, baselineMinutes: 18 },
      { label: "04:00 IST", delayMinutes: 62, baselineMinutes: 25 },
      { label: "06:30 IST", delayMinutes: 94, baselineMinutes: 32 },
      { label: "08:30 IST", delayMinutes: 82, baselineMinutes: 30 },
      { label: "10:30 IST", delayMinutes: 48, baselineMinutes: 24 },
    ],
    notifications,
  };
}
