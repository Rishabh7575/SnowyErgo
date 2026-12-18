import type {
  DelayClassification,
  NormalizedTrainRunningObservation,
  Station,
  Train,
  TrainPositionPrecision,
} from "@/lib/types";
import { addMinutesToIso } from "@/lib/utils/timezone";

export interface PropagatedStopTiming {
  stationCode: string;
  stopSequence: number;
  scheduledArrivalIso?: string;
  expectedArrivalIso?: string;
  scheduledDepartureIso?: string;
  expectedDepartureIso?: string;
  delayMinutes: number | null;
  delayClassification: DelayClassification;
  isCancelled: boolean;
  isDiverted: boolean;
}

export interface CorridorTrainAssessment {
  trainId: string;
  trainNumber: string;
  corridorId: string;
  positionPrecision: TrainPositionPrecision;
  lastReportedStationCode: string | null;
  nextStationCode: string | null;
  delayClassification: DelayClassification;
  effectiveDelayMinutes: number | null;
  isCancelled: boolean;
  isDiverted: boolean;
  diversionReason: string | null;
  freshnessAgeMinutes: number | null;
  isStale: boolean;
  stops: PropagatedStopTiming[];
  sourceProvider: string;
  isSimulated: boolean;
  explanation: string;
}

const DEFAULT_STALE_MINUTES = 30;

/**
 * Pure corridor intelligence engine that projects a train observation onto
 * route topology & station master without fabricating GPS locations or
 * overwriting newer observations with older ones.
 */
export function assessCorridorTrainState(
  train: Train,
  observation: NormalizedTrainRunningObservation | null,
  stationsByCode: ReadonlyMap<string, Station>,
  options: { evaluatedAtIso?: string; staleThresholdMinutes?: number } = {},
): CorridorTrainAssessment {
  const evaluatedAtMs = Date.parse(
    options.evaluatedAtIso ?? new Date().toISOString(),
  );
  const staleThreshold =
    options.staleThresholdMinutes ?? DEFAULT_STALE_MINUTES;

  if (!observation) {
    return {
      trainId: train.trainId,
      trainNumber: train.trainNumber,
      corridorId: train.corridorId,
      positionPrecision: "UNKNOWN",
      lastReportedStationCode: null,
      nextStationCode: null,
      delayClassification: "MISSING_OR_STALE",
      effectiveDelayMinutes: null,
      isCancelled: false,
      isDiverted: false,
      diversionReason: null,
      freshnessAgeMinutes: null,
      isStale: true,
      stops: train.stops.map((stop) => ({
        stationCode: stop.stationCode,
        stopSequence: stop.stopSequence,
        scheduledArrivalIso: stop.scheduledArrivalIso,
        expectedArrivalIso: undefined,
        scheduledDepartureIso: stop.scheduledDepartureIso,
        expectedDepartureIso: undefined,
        delayMinutes: null,
        delayClassification: "MISSING_OR_STALE",
        isCancelled: false,
        isDiverted: false,
      })),
      sourceProvider: train.metadata.sourceId,
      isSimulated: train.metadata.isSimulated,
      explanation:
        "No current running-status observation is available. FogRoute reports delay as missing rather than assuming on-time operation.",
    };
  }

  const obsMs = Date.parse(observation.provenance.observedAtIso);
  const freshnessAgeMinutes = !Number.isNaN(obsMs) && !Number.isNaN(evaluatedAtMs)
    ? Math.max(0, Math.round((evaluatedAtMs - obsMs) / 60_000))
    : observation.provenance.freshnessAgeMinutes;
  const isStale = freshnessAgeMinutes > staleThreshold;

  const explicitStopMap = new Map(
    observation.stopUpdates.map((s) => [s.stationCode.toUpperCase(), s]),
  );

  // Locate where the last reported station falls along the ordered route
  const reportedIdx = observation.lastReportedStationCode
    ? train.stops.findIndex(
        (s) =>
          s.stationCode.toUpperCase() ===
          observation.lastReportedStationCode!.toUpperCase(),
      )
    : -1;

  const overallDelayClass: DelayClassification = isStale
    ? "MISSING_OR_STALE"
    : observation.delayMinutes === null
      ? "MISSING_OR_STALE"
      : observation.delayClassification;

  const stops: PropagatedStopTiming[] = train.stops.map((stop, idx) => {
    const code = stop.stationCode.toUpperCase();
    const explicit = explicitStopMap.get(code);

    if (observation.isCancelled) {
      return {
        stationCode: code,
        stopSequence: stop.stopSequence,
        scheduledArrivalIso: stop.scheduledArrivalIso,
        expectedArrivalIso: undefined,
        scheduledDepartureIso: stop.scheduledDepartureIso,
        expectedDepartureIso: undefined,
        delayMinutes: null,
        delayClassification: "PROVIDER_REPORTED",
        isCancelled: true,
        isDiverted: false,
      };
    }

    if (explicit) {
      const delayMins =
        explicit.arrivalDelayMinutes ??
        explicit.departureDelayMinutes ??
        observation.delayMinutes;
      return {
        stationCode: code,
        stopSequence: stop.stopSequence,
        scheduledArrivalIso:
          explicit.scheduledArrivalIso ?? stop.scheduledArrivalIso,
        expectedArrivalIso:
          explicit.expectedArrivalIso ??
          (stop.scheduledArrivalIso && delayMins !== null
            ? addMinutesToIso(stop.scheduledArrivalIso, delayMins)
            : undefined),
        scheduledDepartureIso:
          explicit.scheduledDepartureIso ?? stop.scheduledDepartureIso,
        expectedDepartureIso:
          explicit.expectedDepartureIso ??
          (stop.scheduledDepartureIso && delayMins !== null
            ? addMinutesToIso(stop.scheduledDepartureIso, delayMins)
            : undefined),
        delayMinutes: delayMins,
        delayClassification: isStale
          ? "MISSING_OR_STALE"
          : "PROVIDER_REPORTED",
        isCancelled: false,
        isDiverted: observation.isDiverted,
      };
    }

    // Propagate confirmed delay forward ONLY to downstream stops after the last reported station
    const isDownstream = reportedIdx >= 0 ? idx > reportedIdx : true;
    if (isDownstream && observation.delayMinutes !== null && !isStale) {
      return {
        stationCode: code,
        stopSequence: stop.stopSequence,
        scheduledArrivalIso: stop.scheduledArrivalIso,
        expectedArrivalIso: stop.scheduledArrivalIso
          ? addMinutesToIso(stop.scheduledArrivalIso, observation.delayMinutes)
          : undefined,
        scheduledDepartureIso: stop.scheduledDepartureIso,
        expectedDepartureIso: stop.scheduledDepartureIso
          ? addMinutesToIso(
              stop.scheduledDepartureIso,
              observation.delayMinutes,
            )
          : undefined,
        delayMinutes: observation.delayMinutes,
        delayClassification: "ESTIMATED_FROM_OBSERVATIONS",
        isCancelled: false,
        isDiverted: observation.isDiverted,
      };
    }

    return {
      stationCode: code,
      stopSequence: stop.stopSequence,
      scheduledArrivalIso: stop.scheduledArrivalIso,
      expectedArrivalIso: undefined,
      scheduledDepartureIso: stop.scheduledDepartureIso,
      expectedDepartureIso: undefined,
      delayMinutes: null,
      delayClassification: "MISSING_OR_STALE",
      isCancelled: false,
      isDiverted: observation.isDiverted,
    };
  });

  const lastStationName = observation.lastReportedStationCode
    ? stationsByCode.get(observation.lastReportedStationCode.toUpperCase())
        ?.name ?? observation.lastReportedStationCode
    : null;

  const positionNote =
    observation.positionPrecision === "EXACT_GPS"
      ? "GPS coordinates supplied by provider."
      : observation.positionPrecision === "LAST_REPORTED_STATION" && lastStationName
        ? `Last reported station only (${lastStationName}); exact live track position is not supplied.`
        : "Train position precision unknown.";

  const explanation = observation.isCancelled
    ? `Train ${train.trainNumber} is reported CANCELLED by ${observation.provenance.sourceProvider}. Connections relying on this leg are infeasible.`
    : observation.isDiverted
      ? `Train ${train.trainNumber} is reported DIVERTED${observation.diversionReason ? ` (${observation.diversionReason})` : ""}. ${positionNote}`
      : isStale
        ? `Observation is stale (${freshnessAgeMinutes}m old > ${staleThreshold}m threshold). Do not treat timings as current. ${positionNote}`
        : `Reported delay: ${observation.delayMinutes ?? "unknown"}m (${overallDelayClass}). Downstream stops reflect observation-propagated ETAs. ${positionNote}`;

  return {
    trainId: train.trainId,
    trainNumber: train.trainNumber,
    corridorId: observation.corridorId ?? train.corridorId,
    positionPrecision: observation.positionPrecision,
    lastReportedStationCode: observation.lastReportedStationCode ?? null,
    nextStationCode: observation.nextStationCode ?? null,
    delayClassification: overallDelayClass,
    effectiveDelayMinutes: isStale ? null : observation.delayMinutes,
    isCancelled: observation.isCancelled,
    isDiverted: observation.isDiverted,
    diversionReason: observation.diversionReason ?? null,
    freshnessAgeMinutes,
    isStale,
    stops,
    sourceProvider: observation.provenance.sourceProvider,
    isSimulated: observation.provenance.isSimulated,
    explanation,
  };
}
