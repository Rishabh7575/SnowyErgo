import { z } from "zod";
import type { TrainDataProvider } from "@/lib/providers/train-data-provider";
import { evaluateJourneyConnections } from "@/lib/engines/risk-engine";
import type {
  ConfidenceLevel,
  Connection,
  ConnectionRisk,
  DataFreshnessStatus,
  DataSourceMetadata,
  Journey,
  JourneyLeg,
  RiskTier,
  Station,
  Train,
} from "@/lib/types";
import { ValidationError } from "@/lib/utils/errors";
import {
  diffMinutes,
  formatIstDateTime,
  formatIstTime,
  parseIsoTimestampMs,
} from "@/lib/utils/timezone";

export const TIME_PREFERENCE_MODES = ["DEPART_AFTER", "ARRIVE_BY"] as const;
export type TimePreferenceMode = (typeof TIME_PREFERENCE_MODES)[number];

export const journeyPlanInputSchema = z
  .object({
    originCode: z.string().trim().min(2, "Origin station is required").toUpperCase(),
    destinationCode: z
      .string()
      .trim()
      .min(2, "Destination station is required")
      .toUpperCase(),
    journeyDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Journey date must be YYYY-MM-DD")
      .default("2026-12-18"),
    timePreferenceMode: z.enum(TIME_PREFERENCE_MODES).default("DEPART_AFTER"),
    preferredTimeHm: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}$/, "Preferred time must be HH:mm")
      .optional(),
    maxTransfers: z.coerce.number().int().min(0).max(3).default(2),
    maxWaitMinutes: z.coerce.number().int().min(15).max(720).default(360),
    preferredBufferMinutes: z.coerce.number().int().min(0).max(180).default(20),
    viaStationCode: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    maxResults: z.coerce.number().int().min(1).max(12).default(8),
    evaluatedAtIso: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.originCode === data.destinationCode) {
      ctx.addIssue({
        code: "custom",
        path: ["destinationCode"],
        message: "Origin and destination stations must be different.",
      });
    }
    if (
      data.viaStationCode &&
      (data.viaStationCode === data.originCode ||
        data.viaStationCode === data.destinationCode)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["viaStationCode"],
        message:
          "Via station must be different from origin and destination stations.",
      });
    }
  });

export type JourneyPlanInput = z.input<typeof journeyPlanInputSchema>;
export type ParsedJourneyPlanInput = z.output<typeof journeyPlanInputSchema>;

export type ItineraryBadge =
  | "Fastest"
  | "Most Reliable"
  | "Fewest Transfers"
  | "Balanced";

export interface PlannedItinerary {
  itineraryId: string;
  journey: Journey;
  legs: JourneyLeg[];
  connections: Connection[];
  connectionRisks: ConnectionRisk[];
  totalDurationMinutes: number;
  totalWaitingMinutes: number;
  transferCount: number;
  worstRiskTier: RiskTier;
  minEffectiveBufferMinutes: number | null;
  meetsPreferredBuffer: boolean;
  scheduledDepartureIst: string;
  estimatedDepartureIst: string;
  scheduledArrivalIst: string;
  estimatedArrivalIst: string;
  freshnessStatus: DataFreshnessStatus;
  dataConfidence: ConfidenceLevel;
  compositeScore: number;
  badges: ItineraryBadge[];
  recommendationExplanation: string;
  stopSequenceAllLegs: string[];
}

export interface JourneyPlanResult {
  query: ParsedJourneyPlanInput;
  originStation: Station;
  destinationStation: Station;
  viaStation: Station | null;
  itineraries: PlannedItinerary[];
  totalCandidatesEvaluated: number;
  excludedImpossibleCount: number;
  evaluatedAtIso: string;
  metadata: DataSourceMetadata;
}

interface GraphLegEdge {
  train: Train;
  originCode: string;
  destinationCode: string;
  stopCodesInSegment: string[];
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

const RISK_SAFETY_WEIGHT: Record<RiskTier, number> = {
  LOW: 45,
  MODERATE: 28,
  HIGH: 12,
  CRITICAL: 0,
};

const CONFIDENCE_RANK: Record<ConfidenceLevel, number> = {
  UNVERIFIED: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
};

const FRESHNESS_RANK: Record<DataFreshnessStatus, number> = {
  FRESH: 0,
  AGING: 1,
  STALE: 2,
  MISSING: 3,
};

function isValidIso(iso: string | undefined): iso is string {
  return Boolean(iso && !Number.isNaN(Date.parse(iso)));
}

function buildPlannerGraph(trains: readonly Train[]): Map<string, GraphLegEdge[]> {
  const adjacency = new Map<string, GraphLegEdge[]>();

  for (const train of trains) {
    if (train.status.statusCode === "CANCELLED") {
      continue;
    }

    for (let i = 0; i < train.stops.length; i++) {
      const originStop = train.stops[i];
      if (
        !originStop ||
        !isValidIso(originStop.scheduledDepartureIso)
      ) {
        continue;
      }
      const estDep = isValidIso(originStop.estimatedDepartureIso)
        ? originStop.estimatedDepartureIso
        : originStop.scheduledDepartureIso;

      for (let j = i + 1; j < train.stops.length; j++) {
        const destStop = train.stops[j];
        if (!destStop || !isValidIso(destStop.scheduledArrivalIso)) {
          continue;
        }
        const estArr = isValidIso(destStop.estimatedArrivalIso)
          ? destStop.estimatedArrivalIso
          : destStop.scheduledArrivalIso;

        const segmentStops = train.stops
          .slice(i, j + 1)
          .map((s) => s.stationCode);

        const edge: GraphLegEdge = {
          train,
          originCode: originStop.stationCode,
          destinationCode: destStop.stationCode,
          stopCodesInSegment: segmentStops,
          scheduledDepartureIso: originStop.scheduledDepartureIso,
          estimatedDepartureIso: estDep,
          scheduledArrivalIso: destStop.scheduledArrivalIso,
          estimatedArrivalIso: estArr,
          estimatedDelayMinutes:
            destStop.arrivalDelayMinutes ?? train.status.delayMinutes,
        };

        const list = adjacency.get(originStop.stationCode) ?? [];
        list.push(edge);
        adjacency.set(originStop.stationCode, list);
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
    legId: `plan-leg-${edge.train.trainNumber.toLowerCase()}-${edge.originCode.toLowerCase()}-${edge.destinationCode.toLowerCase()}-${legIndex}`,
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

function buildConnection(
  idx: number,
  prevEdge: GraphLegEdge,
  nextEdge: GraphLegEdge,
  prevLeg: JourneyLeg,
  nextLeg: JourneyLeg,
  transferStation: Station,
): Connection {
  const requiredTransferMinutes = transferStation.defaultTransferMinutes;
  const scheduledBufferMinutes =
    Math.round(
      (diffMinutes(
        prevEdge.scheduledArrivalIso,
        nextEdge.scheduledDepartureIso,
      ) -
        requiredTransferMinutes) *
        100,
    ) / 100;
  const effectiveBufferMinutes =
    Math.round(
      (diffMinutes(
        prevEdge.estimatedArrivalIso,
        nextEdge.scheduledDepartureIso,
      ) -
        requiredTransferMinutes) *
        100,
    ) / 100;

  return {
    connectionId: `plan-conn-${idx}-${prevEdge.train.trainNumber}-${nextEdge.train.trainNumber}`,
    incomingLegId: prevLeg.legId,
    outgoingLegId: nextLeg.legId,
    transferStationCode: transferStation.code,
    transferWindow: {
      transferStationCode: transferStation.code,
      transferStationName: transferStation.name,
      incomingArrivalScheduledIso: prevEdge.scheduledArrivalIso,
      incomingArrivalEstimatedIso: prevEdge.estimatedArrivalIso,
      outgoingDepartureScheduledIso: nextEdge.scheduledDepartureIso,
      outgoingDepartureEstimatedIso: nextEdge.estimatedDepartureIso,
      requiredTransferMinutes,
      scheduledBufferMinutes,
      effectiveBufferMinutes,
      platformChangeLikely: true,
    },
  };
}

function summarizeFreshness(
  risks: readonly ConnectionRisk[],
  legs: readonly JourneyLeg[],
): DataFreshnessStatus {
  if (risks.length === 0) {
    const anyUnavailable = legs.some(
      (l) => l.metadata.availability === "UNAVAILABLE",
    );
    if (anyUnavailable) return "MISSING";
    const maxAge = Math.max(
      ...legs.map((l) => l.metadata.freshnessAgeMinutes),
    );
    if (maxAge > 30) return "STALE";
    if (maxAge > 15) return "AGING";
    return "FRESH";
  }

  let worst: DataFreshnessStatus = "FRESH";
  for (const r of risks) {
    if (FRESHNESS_RANK[r.dataFreshnessStatus] > FRESHNESS_RANK[worst]) {
      worst = r.dataFreshnessStatus;
    }
  }
  return worst;
}

function summarizeConfidence(legs: readonly JourneyLeg[]): ConfidenceLevel {
  let lowest: ConfidenceLevel = "HIGH";
  for (const leg of legs) {
    if (
      CONFIDENCE_RANK[leg.metadata.confidence] < CONFIDENCE_RANK[lowest]
    ) {
      lowest = leg.metadata.confidence;
    }
  }
  return lowest;
}

function assignJustifiedBadges(itineraries: PlannedItinerary[]): void {
  if (itineraries.length === 0) return;

  // Fastest: strictly minimum totalDurationMinutes
  const minDuration = Math.min(
    ...itineraries.map((i) => i.totalDurationMinutes),
  );
  const fastest = itineraries.find(
    (i) => i.totalDurationMinutes === minDuration,
  );
  if (fastest) {
    fastest.badges.push("Fastest");
  }

  // Fewest Transfers: only highlight when there is transfer differentiation or direct train exists
  const minTransfers = Math.min(...itineraries.map((i) => i.transferCount));
  const maxTransfersFound = Math.max(
    ...itineraries.map((i) => i.transferCount),
  );
  if (minTransfers === 0 || maxTransfersFound > minTransfers) {
    const fewest = itineraries.find((i) => i.transferCount === minTransfers);
    if (fewest) {
      fewest.badges.push("Fewest Transfers");
    }
  }

  // Most Reliable: lowest worstRiskTier, then highest probability / lowest heuristic score
  const sortedByReliability = [...itineraries].sort((a, b) => {
    if (RISK_RANK[a.worstRiskTier] !== RISK_RANK[b.worstRiskTier]) {
      return RISK_RANK[a.worstRiskTier] - RISK_RANK[b.worstRiskTier];
    }
    const aMaxHeuristic =
      a.connectionRisks.length > 0
        ? Math.max(...a.connectionRisks.map((r) => r.heuristicRiskScore))
        : 0;
    const bMaxHeuristic =
      b.connectionRisks.length > 0
        ? Math.max(...b.connectionRisks.map((r) => r.heuristicRiskScore))
        : 0;
    if (aMaxHeuristic !== bMaxHeuristic) {
      return aMaxHeuristic - bMaxHeuristic;
    }
    return a.totalDurationMinutes - b.totalDurationMinutes;
  });
  const mostReliable = sortedByReliability[0];
  if (mostReliable && mostReliable.worstRiskTier !== "CRITICAL") {
    mostReliable.badges.push("Most Reliable");
  }

  // Balanced: highest compositeScore when >1 itinerary exists
  if (itineraries.length > 1) {
    const bestOverall = itineraries[0];
    if (bestOverall && !bestOverall.badges.includes("Balanced")) {
      bestOverall.badges.push("Balanced");
    }
  }
}

/**
 * Deterministic multi-leg journey planner backed by TrainDataProvider and
 * ConnectionRiskEngine. Discovers direct and multi-transfer itineraries,
 * prunes impossible transfers, evaluates connection risks, and ranks routes.
 */
export async function planJourneys(
  rawInput: JourneyPlanInput | Record<string, unknown>,
  provider: TrainDataProvider,
): Promise<JourneyPlanResult> {
  const parsed = journeyPlanInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid journey plan input",
      parsed.error.issues,
    );
  }
  const query = parsed.data;

  const [stations, trains] = await Promise.all([
    provider.listStations(),
    provider.listTrains(),
  ]);

  const stationByCode = new Map(stations.map((s) => [s.code, s]));
  const originStation = stationByCode.get(query.originCode);
  const destinationStation = stationByCode.get(query.destinationCode);

  if (!originStation || !destinationStation) {
    throw new ValidationError(
      `Unknown origin "${query.originCode}" or destination "${query.destinationCode}" station`,
    );
  }

  const viaStation = query.viaStationCode
    ? (stationByCode.get(query.viaStationCode) ?? null)
    : null;
  if (query.viaStationCode && !viaStation) {
    throw new ValidationError(`Unknown via station "${query.viaStationCode}"`);
  }

  const evaluatedAtIso =
    query.evaluatedAtIso ??
    ("getReferenceTimeIso" in provider &&
    typeof provider.getReferenceTimeIso === "function"
      ? (provider.getReferenceTimeIso as () => string)()
      : new Date().toISOString());
  parseIsoTimestampMs(evaluatedAtIso, "evaluatedAtIso");

  const preferredTimeMs = query.preferredTimeHm
    ? Date.parse(`${query.journeyDate}T${query.preferredTimeHm}:00+05:30`)
    : null;

  const adjacency = buildPlannerGraph(trains);

  const seenPathKeys = new Set<string>();
  const rawPaths: GraphLegEdge[][] = [];
  let excludedImpossibleCount = 0;

  function dfs(
    currentStation: string,
    visitedStations: Set<string>,
    edges: GraphLegEdge[],
  ): void {
    if (currentStation === query.destinationCode && edges.length > 0) {
      if (query.viaStationCode) {
        const passesVia = edges.some((e) =>
          e.stopCodesInSegment.includes(query.viaStationCode!),
        );
        if (!passesVia) return;
      }

      if (
        query.timePreferenceMode === "ARRIVE_BY" &&
        preferredTimeMs !== null
      ) {
        const finalArrMs = Date.parse(
          edges[edges.length - 1]!.estimatedArrivalIso,
        );
        if (finalArrMs > preferredTimeMs) return;
      }

      const dedupKey = edges
        .map(
          (e) =>
            `${e.train.trainId}:${e.originCode}->${e.destinationCode}`,
        )
        .join("|");
      if (!seenPathKeys.has(dedupKey)) {
        seenPathKeys.add(dedupKey);
        rawPaths.push([...edges]);
      }
      return;
    }

    if (edges.length >= query.maxTransfers + 1) {
      return;
    }

    const outgoing = adjacency.get(currentStation) ?? [];
    for (const nextEdge of outgoing) {
      if (visitedStations.has(nextEdge.destinationCode)) {
        continue;
      }

      const prevEdge = edges[edges.length - 1];
      if (prevEdge) {
        if (prevEdge.train.trainId === nextEdge.train.trainId) {
          continue;
        }
        const transferStation = stationByCode.get(currentStation);
        const minTransfer = transferStation?.defaultTransferMinutes ?? 20;
        const rawWait = diffMinutes(
          prevEdge.estimatedArrivalIso,
          nextEdge.scheduledDepartureIso,
        );

        if (rawWait < minTransfer) {
          excludedImpossibleCount += 1;
          continue;
        }
        if (rawWait > query.maxWaitMinutes) {
          continue;
        }
      } else if (
        query.timePreferenceMode === "DEPART_AFTER" &&
        preferredTimeMs !== null
      ) {
        const depMs = Date.parse(nextEdge.estimatedDepartureIso);
        if (depMs < preferredTimeMs) {
          continue;
        }
      }

      visitedStations.add(nextEdge.destinationCode);
      edges.push(nextEdge);
      dfs(nextEdge.destinationCode, visitedStations, edges);
      edges.pop();
      visitedStations.delete(nextEdge.destinationCode);
    }
  }

  dfs(query.originCode, new Set([query.originCode]), []);

  const evaluatedItineraries: PlannedItinerary[] = [];

  for (const pathEdges of rawPaths) {
    const legs = pathEdges.map((edge, idx) => toJourneyLeg(edge, idx));
    const connections: Connection[] = [];

    for (let i = 0; i < pathEdges.length - 1; i++) {
      const prevEdge = pathEdges[i]!;
      const nextEdge = pathEdges[i + 1]!;
      const transferStation = stationByCode.get(prevEdge.destinationCode);
      if (!transferStation) continue;
      connections.push(
        buildConnection(
          i + 1,
          prevEdge,
          nextEdge,
          legs[i]!,
          legs[i + 1]!,
          transferStation,
        ),
      );
    }

    const itineraryId = `itin-${legs.map((l) => l.trainNumber.toLowerCase()).join("_")}`;
    const journey: Journey = {
      journeyId: itineraryId,
      userId: "planner-preview",
      label: `${query.originCode} to ${query.destinationCode} (${legs.map((l) => l.trainNumber).join(" → ")})`,
      status: "ACTIVE",
      originCode: query.originCode,
      destinationCode: query.destinationCode,
      travelDateIst: query.journeyDate,
      legs,
      connections,
      createdAtIso: evaluatedAtIso,
      updatedAtIso: evaluatedAtIso,
      metadata: legs[0]!.metadata,
    };

    const connectionRisks =
      connections.length > 0
        ? await evaluateJourneyConnections(journey, provider, {
            evaluatedAtIso,
          })
        : [];

    const firstLeg = legs[0]!;
    const lastLeg = legs[legs.length - 1]!;
    const totalDurationMinutes = Math.max(
      0,
      Math.round(
        diffMinutes(firstLeg.estimatedDepartureIso, lastLeg.estimatedArrivalIso),
      ),
    );
    const totalWaitingMinutes = connections.reduce(
      (sum, c) =>
        sum +
        Math.max(
          0,
          Math.round(
            diffMinutes(
              c.transferWindow.incomingArrivalEstimatedIso,
              c.transferWindow.outgoingDepartureScheduledIso,
            ),
          ),
        ),
      0,
    );

    let worstRiskTier: RiskTier = "LOW";
    for (const r of connectionRisks) {
      if (RISK_RANK[r.riskTier] > RISK_RANK[worstRiskTier]) {
        worstRiskTier = r.riskTier;
      }
    }

    const minEffectiveBufferMinutes =
      connectionRisks.length > 0
        ? Math.min(
            ...connectionRisks.map((r) => r.effectiveTransferBufferMinutes),
          )
        : null;

    const meetsPreferredBuffer =
      minEffectiveBufferMinutes === null ||
      minEffectiveBufferMinutes >= query.preferredBufferMinutes;

    const stopSequenceAllLegs: string[] = [];
    for (const edge of pathEdges) {
      for (const code of edge.stopCodesInSegment) {
        if (stopSequenceAllLegs[stopSequenceAllLegs.length - 1] !== code) {
          stopSequenceAllLegs.push(code);
        }
      }
    }

    const avgReliability =
      pathEdges.reduce((sum, e) => sum + e.train.reliabilityScore, 0) /
      pathEdges.length;

    const explanation =
      legs.length === 1
        ? `Direct service ${firstLeg.trainNumber} with 0 transfers; estimated ${firstLeg.estimatedDelayMinutes}m corridor delay.`
        : `${legs.length - 1} transfer${legs.length - 1 > 1 ? "s" : ""} via ${connections.map((c) => c.transferStationCode).join(", ")}; minimum effective buffer ${Math.round(minEffectiveBufferMinutes ?? 0)}m (${meetsPreferredBuffer ? `meets ${query.preferredBufferMinutes}m preference` : `below ${query.preferredBufferMinutes}m preference`}).`;

    evaluatedItineraries.push({
      itineraryId,
      journey,
      legs,
      connections,
      connectionRisks,
      totalDurationMinutes,
      totalWaitingMinutes,
      transferCount: legs.length - 1,
      worstRiskTier,
      minEffectiveBufferMinutes,
      meetsPreferredBuffer,
      scheduledDepartureIst: formatIstTime(firstLeg.scheduledDepartureIso),
      estimatedDepartureIst: formatIstTime(firstLeg.estimatedDepartureIso),
      scheduledArrivalIst: formatIstDateTime(lastLeg.scheduledArrivalIso),
      estimatedArrivalIst: formatIstDateTime(lastLeg.estimatedArrivalIso),
      freshnessStatus: summarizeFreshness(connectionRisks, legs),
      dataConfidence: summarizeConfidence(legs),
      compositeScore: avgReliability, // finalized below once minDuration is known
      badges: [],
      recommendationExplanation: explanation,
      stopSequenceAllLegs,
    });
  }

  if (evaluatedItineraries.length > 0) {
    const fastestDuration = Math.min(
      ...evaluatedItineraries.map((i) => i.totalDurationMinutes),
    );
    for (const itin of evaluatedItineraries) {
      const avgReliability = itin.compositeScore;
      const safetyScore = RISK_SAFETY_WEIGHT[itin.worstRiskTier];
      const bufferBonus = itin.meetsPreferredBuffer ? 8 : 0;
      const durationScore =
        itin.totalDurationMinutes > 0
          ? Math.min(1, fastestDuration / itin.totalDurationMinutes) * 28
          : 28;
      const transferScore =
        itin.transferCount === 0
          ? 12
          : itin.transferCount === 1
            ? 7
            : itin.transferCount === 2
              ? 3
              : 0;
      const reliabilityScore = avgReliability * 7;

      itin.compositeScore =
        Math.round(
          (safetyScore +
            bufferBonus +
            durationScore +
            transferScore +
            reliabilityScore) *
            10,
        ) / 10;
    }

    evaluatedItineraries.sort((a, b) => {
      if (b.compositeScore !== a.compositeScore) {
        return b.compositeScore - a.compositeScore;
      }
      if (RISK_RANK[a.worstRiskTier] !== RISK_RANK[b.worstRiskTier]) {
        return RISK_RANK[a.worstRiskTier] - RISK_RANK[b.worstRiskTier];
      }
      if (a.totalDurationMinutes !== b.totalDurationMinutes) {
        return a.totalDurationMinutes - b.totalDurationMinutes;
      }
      if (a.transferCount !== b.transferCount) {
        return a.transferCount - b.transferCount;
      }
      return a.itineraryId.localeCompare(b.itineraryId);
    });

    assignJustifiedBadges(evaluatedItineraries);
  }

  const sliced = evaluatedItineraries.slice(0, query.maxResults);

  return {
    query,
    originStation,
    destinationStation,
    viaStation,
    itineraries: sliced,
    totalCandidatesEvaluated: rawPaths.length,
    excludedImpossibleCount,
    evaluatedAtIso,
    metadata: {
      sourceId: `${provider.providerId}-planner`,
      sourceType: provider.isSimulated ? "seeded" : "live_api",
      isSimulated: provider.isSimulated,
      providerName: provider.providerName,
      observedAtIso: evaluatedAtIso,
      fetchedAtIso: evaluatedAtIso,
      freshnessAgeMinutes: 0,
      availability: "AVAILABLE",
      confidence: provider.isSimulated ? "MEDIUM" : "HIGH",
      disclaimer:
        "Simulated winter-fog planning graph; not connected to live Indian Railways reservations.",
    },
  };
}
