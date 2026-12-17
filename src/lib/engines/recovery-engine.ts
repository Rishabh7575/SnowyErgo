import type {
  AlternativeRoute,
  Connection,
  ConnectionRisk,
  DataSourceMetadata,
  JourneyLeg,
  RecoveryRecommendation,
  RiskTier,
  Station,
  Train,
  WeatherObservation,
} from "@/lib/types";
import type { TrainDataProvider } from "@/lib/providers/train-data-provider";
import { evaluateConnectionRisk } from "@/lib/engines/risk-engine";
import { ValidationError } from "@/lib/utils/errors";
import { diffMinutes, parseIsoTimestampMs } from "@/lib/utils/timezone";

export interface RecommendAlternativeRoutesInput {
  journeyId?: string;
  originCode: string;
  destinationCode: string;
  earliestDepartureIso: string;
  maxTransfers?: number;
  maxWaitAtTransferMinutes?: number;
  maxResults?: number;
  originalDurationMinutes?: number;
  originalWorstRisk?: RiskTier;
  excludedTrainSequences?: string[][];
  evaluatedAtIso?: string;
}

interface GraphLegEdge {
  train: Train;
  originCode: string;
  destinationCode: string;
  scheduledDepartureIso: string;
  estimatedDepartureIso: string;
  scheduledArrivalIso: string;
  estimatedArrivalIso: string;
  estimatedDelayMinutes: number;
}

const RISK_RANK: Record<RiskTier, number> = {
  LOW: 0,
  MODERATE: 1,
  HIGH: 2,
  CRITICAL: 3,
};

const RISK_SAFETY_POINTS: Record<RiskTier, number> = {
  LOW: 45,
  MODERATE: 30,
  HIGH: 14,
  CRITICAL: 0,
};

const DEFAULT_MAX_TRANSFERS = 2;
const DEFAULT_MAX_WAIT_MINUTES = 360;
const DEFAULT_MAX_RESULTS = 5;

/**
 * Builds a directed graph of station nodes and feasible non-cancelled train-leg
 * edges between all ordered stop pairs (i < j) on each train.
 */
function buildRailGraph(trains: readonly Train[]): Map<string, GraphLegEdge[]> {
  const adjacency = new Map<string, GraphLegEdge[]>();

  for (const train of trains) {
    if (train.status.statusCode === "CANCELLED") {
      continue;
    }

    for (let i = 0; i < train.stops.length; i++) {
      const originStop = train.stops[i];
      if (
        !originStop?.scheduledDepartureIso ||
        !originStop.estimatedDepartureIso
      ) {
        continue;
      }

      for (let j = i + 1; j < train.stops.length; j++) {
        const destStop = train.stops[j];
        if (!destStop?.scheduledArrivalIso || !destStop.estimatedArrivalIso) {
          continue;
        }

        const edge: GraphLegEdge = {
          train,
          originCode: originStop.stationCode,
          destinationCode: destStop.stationCode,
          scheduledDepartureIso: originStop.scheduledDepartureIso,
          estimatedDepartureIso: originStop.estimatedDepartureIso,
          scheduledArrivalIso: destStop.scheduledArrivalIso,
          estimatedArrivalIso: destStop.estimatedArrivalIso,
          estimatedDelayMinutes:
            destStop.arrivalDelayMinutes ?? train.status.delayMinutes,
        };

        const existing = adjacency.get(originStop.stationCode) ?? [];
        existing.push(edge);
        adjacency.set(originStop.stationCode, existing);
      }
    }
  }

  for (const edges of adjacency.values()) {
    edges.sort((a, b) => {
      const depDiff =
        Date.parse(a.estimatedDepartureIso) -
        Date.parse(b.estimatedDepartureIso);
      if (depDiff !== 0) return depDiff;
      return a.train.trainNumber.localeCompare(b.train.trainNumber);
    });
  }

  return adjacency;
}

function toJourneyLeg(edge: GraphLegEdge, legIndex: number): JourneyLeg {
  return {
    legId: `alt-leg-${edge.train.trainNumber.toLowerCase()}-${edge.originCode.toLowerCase()}-${edge.destinationCode.toLowerCase()}-${legIndex}`,
    legIndex,
    trainId: edge.train.trainId,
    trainNumber: edge.train.trainNumber,
    trainName: edge.train.trainName,
    originCode: edge.originCode,
    destinationCode: edge.destinationCode,
    scheduledDepartureIso: edge.scheduledDepartureIso,
    estimatedDepartureIso: edge.estimatedDepartureIso,
    scheduledArrivalIso: edge.scheduledArrivalIso,
    estimatedArrivalIso: edge.estimatedArrivalIso,
    estimatedDelayMinutes: edge.estimatedDelayMinutes,
    arrivalUncertainty: edge.train.status.uncertainty,
    corridorId: edge.train.corridorId,
    statusCode: edge.train.status.statusCode,
    metadata: edge.train.metadata,
  };
}

function worstRisk(risks: readonly ConnectionRisk[]): RiskTier {
  let worst: RiskTier = "LOW";
  for (const r of risks) {
    if (RISK_RANK[r.riskTier] > RISK_RANK[worst]) {
      worst = r.riskTier;
    }
  }
  return worst;
}

function computeRouteScore(params: {
  worstConnectionRisk: RiskTier;
  minEffectiveBufferMinutes: number | null;
  totalDurationMinutes: number;
  fastestDurationMinutes: number;
  transferCount: number;
  avgReliability: number;
}): number {
  const safetyBase = RISK_SAFETY_POINTS[params.worstConnectionRisk];
  const bufferBonus =
    params.minEffectiveBufferMinutes === null
      ? 5
      : Math.min(5, Math.max(0, params.minEffectiveBufferMinutes / 12));

  const durationRatio =
    params.totalDurationMinutes > 0
      ? Math.min(1, params.fastestDurationMinutes / params.totalDurationMinutes)
      : 1;
  const durationScore = durationRatio * 30;

  const transferScore =
    params.transferCount === 0
      ? 15
      : params.transferCount === 1
        ? 9
        : params.transferCount === 2
          ? 4
          : 0;

  const reliabilityScore = Math.min(1, Math.max(0, params.avgReliability)) * 10;

  return (
    Math.round(
      (safetyBase + bufferBonus + durationScore + transferScore + reliabilityScore) *
        10,
    ) / 10
  );
}

function buildRouteExplanation(params: {
  legs: readonly JourneyLeg[];
  connections: readonly Connection[];
  worstRisk: RiskTier;
  minBuffer: number | null;
  timeDeltaMinutes: number | null;
}): { whyRecommended: string; tradeoffs: string[] } {
  const tradeoffs: string[] = [];

  if (params.legs.length === 1) {
    const leg = params.legs[0]!;
    if (params.timeDeltaMinutes !== null && params.timeDeltaMinutes > 0) {
      tradeoffs.push(
        `${Math.round(params.timeDeltaMinutes)}m longer than original baseline schedule`,
      );
    }
    return {
      whyRecommended: `Direct 0-transfer service (${leg.trainNumber}) eliminates connection miss risk altogether.`,
      tradeoffs,
    };
  }

  const hubNames = params.connections
    .map((c) => c.transferWindow.transferStationCode)
    .join(" -> ");

  if (params.connections.length > 0) {
    tradeoffs.push(
      `Requires ${params.connections.length} transfer${params.connections.length > 1 ? "s" : ""} (${hubNames})`,
    );
  }
  if (params.timeDeltaMinutes !== null && params.timeDeltaMinutes > 0) {
    tradeoffs.push(
      `+${Math.round(params.timeDeltaMinutes)}m total transit time vs original schedule`,
    );
  }
  if (params.worstRisk === "HIGH") {
    tradeoffs.push("Tight transfer window — monitor incoming train closely");
  }

  return {
    whyRecommended: `${params.worstRisk}-risk recovery via ${hubNames} with ${Math.round(params.minBuffer ?? 0)}m minimum effective transfer buffer.`,
    tradeoffs,
  };
}

function buildDefaultMetadata(
  provider: TrainDataProvider,
  generatedAtIso: string,
): DataSourceMetadata {
  return {
    sourceId: `${provider.providerId}-recovery`,
    sourceType: provider.isSimulated ? "simulated" : "live_api",
    isSimulated: provider.isSimulated,
    providerName: provider.providerName,
    observedAtIso: generatedAtIso,
    fetchedAtIso: generatedAtIso,
    freshnessAgeMinutes: 0,
    availability: "AVAILABLE",
    confidence: provider.isSimulated ? "MEDIUM" : "HIGH",
  };
}

/**
 * Deterministic directed-graph alternative route recovery engine.
 * Finds feasible multi-leg journeys via `TrainDataProvider`, eliminates impossible
 * transfer windows, evaluates each connection using `evaluateConnectionRisk`, and
 * ranks routes by safety, total duration, transfer count, and reliability.
 */
export async function recommendAlternativeRoutes(
  input: RecommendAlternativeRoutesInput,
  provider: TrainDataProvider,
): Promise<RecoveryRecommendation> {
  const originCode = input.originCode?.trim().toUpperCase();
  const destinationCode = input.destinationCode?.trim().toUpperCase();

  if (!originCode || !destinationCode) {
    throw new ValidationError("originCode and destinationCode are required");
  }
  if (originCode === destinationCode) {
    throw new ValidationError(
      "originCode and destinationCode must be different stations",
    );
  }

  const earliestDepartureMs = parseIsoTimestampMs(
    input.earliestDepartureIso,
    "earliestDepartureIso",
  );
  const evaluatedAtIso = input.evaluatedAtIso ?? new Date().toISOString();
  parseIsoTimestampMs(evaluatedAtIso, "evaluatedAtIso");

  const maxTransfers = input.maxTransfers ?? DEFAULT_MAX_TRANSFERS;
  if (!Number.isInteger(maxTransfers) || maxTransfers < 0 || maxTransfers > 3) {
    throw new ValidationError(
      "maxTransfers must be an integer between 0 and 3",
    );
  }

  const maxWaitMinutes =
    input.maxWaitAtTransferMinutes ?? DEFAULT_MAX_WAIT_MINUTES;
  const maxResults = input.maxResults ?? DEFAULT_MAX_RESULTS;

  const [stations, trains, weatherList] = await Promise.all([
    provider.listStations(),
    provider.listTrains(),
    provider.listWeatherObservations(),
  ]);

  const stationByCode = new Map<string, Station>(
    stations.map((s) => [s.code, s]),
  );
  if (!stationByCode.has(originCode) || !stationByCode.has(destinationCode)) {
    throw new ValidationError(
      `Unknown origin "${originCode}" or destination "${destinationCode}" station`,
    );
  }

  const weatherByStation = new Map<string, WeatherObservation>(
    weatherList.map((w) => [w.stationCode, w]),
  );

  const adjacency = buildRailGraph(trains);
  const excludedKeys = new Set(
    (input.excludedTrainSequences ?? []).map((seq) => seq.join("|")),
  );

  interface CandidatePath {
    edges: GraphLegEdge[];
    connections: Connection[];
    connectionRisks: ConnectionRisk[];
  }

  const candidates: CandidatePath[] = [];

  function dfs(
    currentStation: string,
    visitedStations: Set<string>,
    currentEdges: GraphLegEdge[],
    currentConnections: Connection[],
    currentRisks: ConnectionRisk[],
  ): void {
    if (currentStation === destinationCode && currentEdges.length > 0) {
      const sequenceKey = currentEdges
        .map((e) => e.train.trainNumber)
        .join("|");
      if (!excludedKeys.has(sequenceKey)) {
        candidates.push({
          edges: [...currentEdges],
          connections: [...currentConnections],
          connectionRisks: [...currentRisks],
        });
      }
      return;
    }

    if (currentEdges.length >= maxTransfers + 1) {
      return;
    }

    const outgoingEdges = adjacency.get(currentStation) ?? [];
    for (const nextEdge of outgoingEdges) {
      if (visitedStations.has(nextEdge.destinationCode)) {
        continue;
      }

      const prevEdge = currentEdges[currentEdges.length - 1];
      if (prevEdge) {
        if (prevEdge.train.trainId === nextEdge.train.trainId) {
          continue;
        }

        const transferStation = stationByCode.get(currentStation);
        const requiredTransferMinutes =
          transferStation?.defaultTransferMinutes ?? 20;

        const rawEstimatedWaitMinutes = diffMinutes(
          prevEdge.estimatedArrivalIso,
          nextEdge.scheduledDepartureIso,
        );
        if (rawEstimatedWaitMinutes > maxWaitMinutes) {
          continue;
        }

        const risk = evaluateConnectionRisk({
          connectionId: `alt-conn-${currentEdges.length}-${prevEdge.train.trainNumber}-${nextEdge.train.trainNumber}`,
          incomingScheduledArrivalIso: prevEdge.scheduledArrivalIso,
          incomingEstimatedArrivalIso: prevEdge.estimatedArrivalIso,
          outgoingScheduledDepartureIso: nextEdge.scheduledDepartureIso,
          requiredTransferMinutes,
          arrivalUncertainty: prevEdge.train.status.uncertainty,
          observedAtIso: prevEdge.train.status.lastReportedAtIso,
          evaluatedAtIso,
          missingTelemetry:
            prevEdge.train.metadata.availability === "UNAVAILABLE",
          reliability: {
            historicalOnTimeRate:
              prevEdge.train.status.historicalOnTimeRate ??
              prevEdge.train.reliabilityScore,
            averageWinterDelayMinutes:
              prevEdge.train.status.averageWinterDelayMinutes,
            fogVulnerability: prevEdge.train.defaultFogVulnerability,
          },
          weatherObservation: weatherByStation.get(currentStation),
          metadata: prevEdge.train.metadata,
        });

        // Prune impossible transfer windows
        if (risk.effectiveTransferBufferMinutes < 0) {
          continue;
        }

        const prevLegId = `alt-leg-${prevEdge.train.trainNumber.toLowerCase()}-${prevEdge.originCode.toLowerCase()}-${prevEdge.destinationCode.toLowerCase()}-${currentEdges.length - 1}`;
        const nextLegId = `alt-leg-${nextEdge.train.trainNumber.toLowerCase()}-${nextEdge.originCode.toLowerCase()}-${nextEdge.destinationCode.toLowerCase()}-${currentEdges.length}`;

        const connection: Connection = {
          connectionId: risk.connectionId,
          incomingLegId: prevLegId,
          outgoingLegId: nextLegId,
          transferStationCode: currentStation,
          transferWindow: {
            transferStationCode: currentStation,
            transferStationName: transferStation?.name ?? currentStation,
            incomingArrivalScheduledIso: prevEdge.scheduledArrivalIso,
            incomingArrivalEstimatedIso: prevEdge.estimatedArrivalIso,
            outgoingDepartureScheduledIso: nextEdge.scheduledDepartureIso,
            outgoingDepartureEstimatedIso: nextEdge.estimatedDepartureIso,
            requiredTransferMinutes,
            scheduledBufferMinutes: risk.scheduledBufferMinutes,
            effectiveBufferMinutes: risk.effectiveTransferBufferMinutes,
            platformChangeLikely: true,
          },
        };

        visitedStations.add(nextEdge.destinationCode);
        currentEdges.push(nextEdge);
        currentConnections.push(connection);
        currentRisks.push(risk);

        dfs(
          nextEdge.destinationCode,
          visitedStations,
          currentEdges,
          currentConnections,
          currentRisks,
        );

        currentRisks.pop();
        currentConnections.pop();
        currentEdges.pop();
        visitedStations.delete(nextEdge.destinationCode);
      } else {
        if (Date.parse(nextEdge.estimatedDepartureIso) < earliestDepartureMs) {
          continue;
        }

        visitedStations.add(nextEdge.destinationCode);
        currentEdges.push(nextEdge);

        dfs(
          nextEdge.destinationCode,
          visitedStations,
          currentEdges,
          currentConnections,
          currentRisks,
        );

        currentEdges.pop();
        visitedStations.delete(nextEdge.destinationCode);
      }
    }
  }

  dfs(originCode, new Set([originCode]), [], [], []);

  if (candidates.length === 0) {
    return {
      recommendationId: `rec-${originCode.toLowerCase()}-${destinationCode.toLowerCase()}-none`,
      journeyId: input.journeyId ?? "ad-hoc-search",
      originCode,
      destinationCode,
      generatedAtIso: evaluatedAtIso,
      originalWorstRisk: input.originalWorstRisk ?? "CRITICAL",
      feasibleAlternativesFound: false,
      alternatives: [],
      fallbackAdvice:
        "No feasible rail alternatives meet minimum transfer requirements within the search window. Expand the departure window, allow additional transfers, or check next-day departures.",
      metadata: buildDefaultMetadata(provider, evaluatedAtIso),
    };
  }

  const durations = candidates.map((c) =>
    Math.round(
      diffMinutes(
        c.edges[0]!.estimatedDepartureIso,
        c.edges[c.edges.length - 1]!.estimatedArrivalIso,
      ),
    ),
  );
  const fastestDurationMinutes = Math.min(...durations);

  const scored: AlternativeRoute[] = candidates.map((candidate, idx) => {
    const legs = candidate.edges.map((edge, legIdx) =>
      toJourneyLeg(edge, legIdx),
    );
    const totalDurationMinutes = durations[idx] ?? 0;
    const transferCount = legs.length - 1;
    const worst = worstRisk(candidate.connectionRisks);
    const minBuffer =
      candidate.connectionRisks.length > 0
        ? Math.min(
            ...candidate.connectionRisks.map(
              (r) => r.effectiveTransferBufferMinutes,
            ),
          )
        : null;
    const avgReliability =
      candidate.edges.reduce(
        (sum, e) => sum + e.train.reliabilityScore,
        0,
      ) / candidate.edges.length;

    const timeDeltaVsOriginalMinutes =
      input.originalDurationMinutes !== undefined
        ? Math.round(totalDurationMinutes - input.originalDurationMinutes)
        : null;

    const routeScore = computeRouteScore({
      worstConnectionRisk: worst,
      minEffectiveBufferMinutes: minBuffer,
      totalDurationMinutes,
      fastestDurationMinutes,
      transferCount,
      avgReliability,
    });

    const { whyRecommended, tradeoffs } = buildRouteExplanation({
      legs,
      connections: candidate.connections,
      worstRisk: worst,
      minBuffer,
      timeDeltaMinutes: timeDeltaVsOriginalMinutes,
    });

    const routeId = `route-${legs.map((l) => l.trainNumber.toLowerCase()).join("_")}`;

    return {
      routeId,
      originCode,
      destinationCode,
      legs,
      connections: candidate.connections,
      connectionRisks: candidate.connectionRisks,
      totalDurationMinutes,
      transferCount,
      minEffectiveBufferMinutes: minBuffer,
      worstConnectionRisk: worst,
      routeScore,
      timeDeltaVsOriginalMinutes,
      whyRecommended,
      tradeoffs,
    };
  });

  scored.sort((a, b) => {
    if (b.routeScore !== a.routeScore) {
      return b.routeScore - a.routeScore;
    }
    if (RISK_RANK[a.worstConnectionRisk] !== RISK_RANK[b.worstConnectionRisk]) {
      return RISK_RANK[a.worstConnectionRisk] - RISK_RANK[b.worstConnectionRisk];
    }
    if (a.totalDurationMinutes !== b.totalDurationMinutes) {
      return a.totalDurationMinutes - b.totalDurationMinutes;
    }
    if (a.transferCount !== b.transferCount) {
      return a.transferCount - b.transferCount;
    }
    return a.routeId.localeCompare(b.routeId);
  });

  return {
    recommendationId: `rec-${originCode.toLowerCase()}-${destinationCode.toLowerCase()}-${candidates.length}`,
    journeyId: input.journeyId ?? "ad-hoc-search",
    originCode,
    destinationCode,
    generatedAtIso: evaluatedAtIso,
    originalWorstRisk: input.originalWorstRisk ?? "HIGH",
    feasibleAlternativesFound: true,
    alternatives: scored.slice(0, maxResults),
    fallbackAdvice: null,
    metadata: buildDefaultMetadata(provider, evaluatedAtIso),
  };
}
