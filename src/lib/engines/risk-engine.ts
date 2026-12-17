import type {
  ArrivalUncertainty,
  ConnectionRisk,
  DataFreshnessStatus,
  DataSourceMetadata,
  Journey,
  ProbabilityBasis,
  RiskFactor,
  RiskTier,
  WeatherObservation,
} from "@/lib/types";
import type { TrainDataProvider } from "@/lib/providers/train-data-provider";
import { ValidationError } from "@/lib/utils/errors";
import { parseIsoTimestampMs } from "@/lib/utils/timezone";

export interface ConnectionReliabilityInput {
  historicalOnTimeRate?: number;
  averageWinterDelayMinutes?: number;
  fogVulnerability?: number;
}

export interface EvaluateConnectionRiskInput {
  connectionId: string;
  incomingScheduledArrivalIso?: string;
  incomingEstimatedArrivalIso: string;
  outgoingScheduledDepartureIso: string;
  requiredTransferMinutes: number;
  arrivalUncertainty?: ArrivalUncertainty;
  observedAtIso?: string;
  evaluatedAtIso?: string;
  staleThresholdMinutes?: number;
  missingTelemetry?: boolean;
  reliability?: ConnectionReliabilityInput;
  weatherObservation?: WeatherObservation;
  metadata?: DataSourceMetadata;
}

const DEFAULT_STALE_THRESHOLD_MINUTES = 30;
const AGING_THRESHOLD_MINUTES = 15;
const Z_P90_MINUS_P10 = 2.5631031311; // 2 * Phi^-1(0.90)

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Standard normal error function erf(x) using Abramowitz & Stegun formula 7.1.26
 * (max absolute error < 1.5e-7).
 */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * absX);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t -
      0.284496736) *
      t +
      0.254829592) *
      t);
  const y = 1 - poly * Math.exp(-absX * absX);
  return sign * y;
}

function normalCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

function extractBaseStdDevMinutes(
  uncertainty?: ArrivalUncertainty,
): number | null {
  if (!uncertainty) {
    return null;
  }

  if (
    uncertainty.model === "NORMAL" &&
    typeof uncertainty.stdDevMinutes === "number" &&
    Number.isFinite(uncertainty.stdDevMinutes) &&
    uncertainty.stdDevMinutes > 0
  ) {
    return uncertainty.stdDevMinutes;
  }

  if (
    uncertainty.model === "EMPIRICAL_RANGE" &&
    typeof uncertainty.p10Minutes === "number" &&
    typeof uncertainty.p90Minutes === "number" &&
    Number.isFinite(uncertainty.p10Minutes) &&
    Number.isFinite(uncertainty.p90Minutes) &&
    uncertainty.p90Minutes > uncertainty.p10Minutes
  ) {
    return Math.max(4, (uncertainty.p90Minutes - uncertainty.p10Minutes) / Z_P90_MINUS_P10);
  }

  return null;
}

function evaluateFreshness(params: {
  missingTelemetry?: boolean;
  observedAtIso?: string;
  evaluatedAtMs: number;
  staleThresholdMinutes: number;
}): { status: DataFreshnessStatus; ageMinutes: number | null } {
  if (params.missingTelemetry || !params.observedAtIso) {
    return { status: "MISSING", ageMinutes: null };
  }

  const observedAtMs = parseIsoTimestampMs(
    params.observedAtIso,
    "observedAtIso",
  );
  const ageMinutes = Math.max(
    0,
    roundTo((params.evaluatedAtMs - observedAtMs) / 60_000, 2),
  );

  if (ageMinutes <= AGING_THRESHOLD_MINUTES) {
    return { status: "FRESH", ageMinutes };
  }
  if (ageMinutes <= params.staleThresholdMinutes) {
    return { status: "AGING", ageMinutes };
  }
  return { status: "STALE", ageMinutes };
}

function computeHeuristicRiskScore(params: {
  effectiveBuffer: number;
  freshnessStatus: DataFreshnessStatus;
  reliability?: ConnectionReliabilityInput;
  weatherObservation?: WeatherObservation;
}): number {
  let bufferScore: number;
  if (params.effectiveBuffer < 0) {
    bufferScore = clamp(75 + Math.abs(params.effectiveBuffer) * 0.4, 75, 95);
  } else if (params.effectiveBuffer < 10) {
    bufferScore = 68 - params.effectiveBuffer * 1.8; // 50..68
  } else if (params.effectiveBuffer < 25) {
    bufferScore = 48 - ((params.effectiveBuffer - 10) / 15) * 24; // 24..48
  } else if (params.effectiveBuffer < 45) {
    bufferScore = 24 - ((params.effectiveBuffer - 25) / 20) * 16; // 8..24
  } else {
    bufferScore = Math.max(4, 8 - (params.effectiveBuffer - 45) * 0.1);
  }

  const onTimeRate =
    params.reliability?.historicalOnTimeRate !== undefined
      ? clamp(params.reliability.historicalOnTimeRate, 0, 1)
      : 0.75;
  const reliabilityPenalty = (1 - onTimeRate) * 15;

  const fogPenalty = params.weatherObservation
    ? clamp(params.weatherObservation.fog.fogDensityIndex, 0, 1) * 15
    : 0;

  let freshnessPenalty = 0;
  if (params.freshnessStatus === "AGING") {
    freshnessPenalty = 4;
  } else if (params.freshnessStatus === "STALE") {
    freshnessPenalty = 10;
  } else if (params.freshnessStatus === "MISSING") {
    freshnessPenalty = 18;
  }

  return Math.round(
    clamp(bufferScore + reliabilityPenalty + fogPenalty + freshnessPenalty, 0, 100),
  );
}

function classifyRiskTier(params: {
  effectiveBuffer: number;
  probability: number | null;
  heuristicScore: number;
  freshnessStatus: DataFreshnessStatus;
}): RiskTier {
  if (
    params.effectiveBuffer < 0 ||
    (params.probability !== null && params.probability < 0.25) ||
    params.heuristicScore >= 75
  ) {
    return "CRITICAL";
  }

  if (
    params.effectiveBuffer < 10 ||
    (params.probability !== null && params.probability < 0.55) ||
    params.heuristicScore >= 50
  ) {
    return "HIGH";
  }

  if (
    params.effectiveBuffer < 25 ||
    (params.probability !== null && params.probability < 0.8) ||
    params.heuristicScore >= 25 ||
    params.freshnessStatus === "STALE" ||
    params.freshnessStatus === "MISSING"
  ) {
    return "MODERATE";
  }

  return "LOW";
}

function recommendedActionForTier(
  tier: RiskTier,
  freshness: DataFreshnessStatus,
): string {
  switch (tier) {
    case "CRITICAL":
      return "Switch to an alternative recovery route immediately; this connection is projected to fail.";
    case "HIGH":
      return "Select and stage a backup itinerary now; slight additional fog delay will break the transfer.";
    case "MODERATE":
      return freshness === "STALE" || freshness === "MISSING"
        ? "Verify updated train position before boarding; telemetry uncertainty elevates transfer risk."
        : "Monitor incoming train progress at upcoming halts and keep a backup train identified.";
    case "LOW":
      return "Proceed as planned; transfer buffer comfortably exceeds minimum station requirement.";
  }
}

function defaultMetadata(evaluatedAtIso: string): DataSourceMetadata {
  return {
    sourceId: "risk-engine-direct",
    sourceType: "simulated",
    isSimulated: true,
    providerName: "ConnectionRiskEngine",
    observedAtIso: evaluatedAtIso,
    fetchedAtIso: evaluatedAtIso,
    freshnessAgeMinutes: 0,
    availability: "AVAILABLE",
    confidence: "MEDIUM",
  };
}

/**
 * Evaluates connection risk between an incoming train and a scheduled connecting
 * train. Computes calibrated success probability ONLY when a valid arrival
 * uncertainty distribution and usable telemetry are present; otherwise sets
 * `connectionSuccessProbability = null` and returns a transparent heuristic score.
 */
export function evaluateConnectionRisk(
  input: EvaluateConnectionRiskInput,
): ConnectionRisk {
  if (!input.connectionId || input.connectionId.trim().length === 0) {
    throw new ValidationError("connectionId is required for risk evaluation");
  }
  if (
    !Number.isFinite(input.requiredTransferMinutes) ||
    input.requiredTransferMinutes < 0
  ) {
    throw new ValidationError(
      "requiredTransferMinutes must be a non-negative finite number",
    );
  }

  const incomingEstMs = parseIsoTimestampMs(
    input.incomingEstimatedArrivalIso,
    "incomingEstimatedArrivalIso",
  );
  const outgoingSchedMs = parseIsoTimestampMs(
    input.outgoingScheduledDepartureIso,
    "outgoingScheduledDepartureIso",
  );
  const evaluatedAtIso = input.evaluatedAtIso ?? new Date().toISOString();
  const evaluatedAtMs = parseIsoTimestampMs(evaluatedAtIso, "evaluatedAtIso");

  const staleThresholdMinutes =
    input.staleThresholdMinutes ?? DEFAULT_STALE_THRESHOLD_MINUTES;
  if (
    !Number.isFinite(staleThresholdMinutes) ||
    staleThresholdMinutes <= 0
  ) {
    throw new ValidationError(
      "staleThresholdMinutes must be a positive finite number",
    );
  }

  const rawEstimatedWaitMinutes = (outgoingSchedMs - incomingEstMs) / 60_000;
  const effectiveTransferBufferMinutes = roundTo(
    rawEstimatedWaitMinutes - input.requiredTransferMinutes,
    2,
  );

  let scheduledBufferMinutes = effectiveTransferBufferMinutes;
  if (input.incomingScheduledArrivalIso) {
    const incomingSchedMs = parseIsoTimestampMs(
      input.incomingScheduledArrivalIso,
      "incomingScheduledArrivalIso",
    );
    scheduledBufferMinutes = roundTo(
      (outgoingSchedMs - incomingSchedMs) / 60_000 - input.requiredTransferMinutes,
      2,
    );
  }

  const freshness = evaluateFreshness({
    missingTelemetry: input.missingTelemetry,
    observedAtIso: input.observedAtIso,
    evaluatedAtMs,
    staleThresholdMinutes,
  });

  const baseStdDev = extractBaseStdDevMinutes(input.arrivalUncertainty);
  let probabilityBasis: ProbabilityBasis = "HEURISTIC_SCORE_ONLY";
  let connectionSuccessProbability: number | null = null;
  let heuristicRiskScore: number;
  let effectiveSigma: number | null = null;

  if (baseStdDev !== null && freshness.status !== "MISSING") {
    let sigmaMultiplier = 1;
    let extraDriftMinutes = 0;
    if (freshness.status === "AGING") {
      sigmaMultiplier = 1.15;
    } else if (freshness.status === "STALE" && freshness.ageMinutes !== null) {
      sigmaMultiplier = 1.35;
      extraDriftMinutes = Math.min(
        15,
        (freshness.ageMinutes - staleThresholdMinutes) * 0.25,
      );
    }

    effectiveSigma = roundTo(baseStdDev * sigmaMultiplier + extraDriftMinutes, 2);
    const zScore = effectiveTransferBufferMinutes / effectiveSigma;
    connectionSuccessProbability = roundTo(clamp(normalCdf(zScore), 0, 1), 4);
    probabilityBasis = "UNCERTAINTY_DISTRIBUTION";
    heuristicRiskScore = clamp(
      Math.round((1 - connectionSuccessProbability) * 100),
      0,
      100,
    );
  } else {
    heuristicRiskScore = computeHeuristicRiskScore({
      effectiveBuffer: effectiveTransferBufferMinutes,
      freshnessStatus: freshness.status,
      reliability: input.reliability,
      weatherObservation: input.weatherObservation,
    });
  }

  const riskTier = classifyRiskTier({
    effectiveBuffer: effectiveTransferBufferMinutes,
    probability: connectionSuccessProbability,
    heuristicScore: heuristicRiskScore,
    freshnessStatus: freshness.status,
  });

  const factors: RiskFactor[] = [];

  if (effectiveTransferBufferMinutes < 0) {
    factors.push({
      code: "BUFFER_DEFICIT",
      label: "Negative Effective Buffer",
      impact: "SEVERE",
      weight: 0.6,
      detail: `Incoming train misses minimum ${input.requiredTransferMinutes}m transfer window by ${Math.abs(effectiveTransferBufferMinutes)}m.`,
    });
  } else if (effectiveTransferBufferMinutes < 15) {
    factors.push({
      code: "TIGHT_TRANSFER",
      label: "Tight Transfer Margin",
      impact: "WARNING",
      weight: 0.45,
      detail: `Only ${effectiveTransferBufferMinutes}m effective buffer remains above the ${input.requiredTransferMinutes}m transfer requirement.`,
    });
  } else {
    factors.push({
      code: "HEALTHY_BUFFER",
      label: "Adequate Transfer Cushion",
      impact: "POSITIVE",
      weight: 0.4,
      detail: `${effectiveTransferBufferMinutes}m effective buffer above the ${input.requiredTransferMinutes}m transfer requirement.`,
    });
  }

  if (freshness.status === "MISSING") {
    factors.push({
      code: "TELEMETRY_MISSING",
      label: "Missing Telemetry",
      impact: "SEVERE",
      weight: 0.25,
      detail: "Live delay telemetry is unavailable; calibrated probability omitted.",
    });
  } else if (freshness.status === "STALE") {
    factors.push({
      code: "TELEMETRY_STALE",
      label: "Stale Telemetry",
      impact: "WARNING",
      weight: 0.2,
      detail: `Last telemetry report is ${freshness.ageMinutes}m old (stale threshold ${staleThresholdMinutes}m).`,
    });
  }

  if (input.weatherObservation && input.weatherObservation.fog.fogDensityIndex >= 0.5) {
    factors.push({
      code: "CORRIDOR_FOG",
      label: "Dense Hub Fog",
      impact:
        input.weatherObservation.fog.fogDensityIndex >= 0.75
          ? "SEVERE"
          : "WARNING",
      weight: 0.2,
      detail: `${input.weatherObservation.fog.advisoryLabel} (${input.weatherObservation.fog.visibilityMeters}m visibility at ${input.weatherObservation.stationCode}).`,
    });
  }

  const reliabilityIndex =
    input.reliability?.historicalOnTimeRate !== undefined
      ? roundTo(clamp(input.reliability.historicalOnTimeRate, 0, 1), 2)
      : null;

  if (reliabilityIndex !== null && reliabilityIndex < 0.7) {
    factors.push({
      code: "LOW_RELIABILITY",
      label: "Low Winter On-Time History",
      impact: "WARNING",
      weight: 0.15,
      detail: `Historical on-time reliability is ${Math.round(reliabilityIndex * 100)}%.`,
    });
  }

  const probabilitySummary =
    connectionSuccessProbability !== null
      ? `Calibrated connection success probability is ${Math.round(connectionSuccessProbability * 100)}% (sigma=${effectiveSigma}m).`
      : `Calibrated probability is withheld (${probabilityBasis === "HEURISTIC_SCORE_ONLY" ? "no usable uncertainty distribution or telemetry missing" : ""}); heuristic risk score is ${heuristicRiskScore}/100.`;

  const explanation =
    effectiveTransferBufferMinutes < 0
      ? `CRITICAL: Effective transfer buffer is ${effectiveTransferBufferMinutes}m (requires ${input.requiredTransferMinutes}m). ${probabilitySummary}`
      : `${riskTier} risk with ${effectiveTransferBufferMinutes}m effective transfer buffer (scheduled buffer ${scheduledBufferMinutes}m). ${probabilitySummary}`;

  return {
    connectionId: input.connectionId,
    riskTier,
    scheduledBufferMinutes,
    requiredTransferMinutes: input.requiredTransferMinutes,
    effectiveTransferBufferMinutes,
    probabilityBasis,
    connectionSuccessProbability,
    heuristicRiskScore,
    dataFreshnessStatus: freshness.status,
    freshnessAgeMinutes: freshness.ageMinutes,
    reliabilityIndex,
    factors,
    explanation,
    recommendedAction: recommendedActionForTier(riskTier, freshness.status),
    evaluatedAtIso,
    metadata: input.metadata ?? defaultMetadata(evaluatedAtIso),
  };
}

/**
 * Evaluates all connections in a multi-leg Journey using station transfer defaults,
 * train reliability, and hub weather from a TrainDataProvider.
 */
export async function evaluateJourneyConnections(
  journey: Journey,
  provider: TrainDataProvider,
  options: { evaluatedAtIso?: string; staleThresholdMinutes?: number } = {},
): Promise<ConnectionRisk[]> {
  if (!journey.legs || journey.legs.length === 0) {
    throw new ValidationError("Journey must contain at least one leg");
  }

  const results: ConnectionRisk[] = [];

  for (const connection of journey.connections) {
    const incomingLeg = journey.legs.find(
      (leg) => leg.legId === connection.incomingLegId,
    );
    const outgoingLeg = journey.legs.find(
      (leg) => leg.legId === connection.outgoingLegId,
    );

    if (!incomingLeg || !outgoingLeg) {
      throw new ValidationError(
        `Incomplete journey connection "${connection.connectionId}": missing incoming or outgoing leg`,
      );
    }

    const [train, station, weather] = await Promise.all([
      provider.getTrainById(incomingLeg.trainId),
      provider.getStationByCode(connection.transferStationCode),
      provider.getWeatherByStation(connection.transferStationCode),
    ]);

    const requiredTransferMinutes =
      connection.transferWindow.requiredTransferMinutes ||
      station?.defaultTransferMinutes ||
      20;

    results.push(
      evaluateConnectionRisk({
        connectionId: connection.connectionId,
        incomingScheduledArrivalIso: incomingLeg.scheduledArrivalIso,
        incomingEstimatedArrivalIso: incomingLeg.estimatedArrivalIso,
        outgoingScheduledDepartureIso: outgoingLeg.scheduledDepartureIso,
        requiredTransferMinutes,
        arrivalUncertainty:
          incomingLeg.arrivalUncertainty ?? train?.status.uncertainty,
        observedAtIso: incomingLeg.metadata.observedAtIso,
        evaluatedAtIso: options.evaluatedAtIso ?? journey.updatedAtIso,
        staleThresholdMinutes: options.staleThresholdMinutes,
        missingTelemetry: incomingLeg.metadata.availability === "UNAVAILABLE",
        reliability: train
          ? {
              historicalOnTimeRate:
                train.status.historicalOnTimeRate ?? train.reliabilityScore,
              averageWinterDelayMinutes: train.status.averageWinterDelayMinutes,
              fogVulnerability: train.defaultFogVulnerability,
            }
          : undefined,
        weatherObservation: weather ?? undefined,
        metadata: incomingLeg.metadata,
      }),
    );
  }

  return results;
}
