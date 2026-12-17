import { z } from "zod";
import { SEEDED_CORRIDORS } from "@/lib/data";
import type { TrainDataProvider } from "@/lib/providers/train-data-provider";
import type {
  ConfidenceLevel,
  DataSourceKind,
  FogSeverity,
  Station,
  Train,
  TrainStatusCode,
  TrainType,
  WeatherObservation,
} from "@/lib/types";
import { NotFoundError, ValidationError } from "@/lib/utils/errors";
import {
  diffMinutes,
  formatIstDateTime,
  formatIstTime,
} from "@/lib/utils/timezone";

export const TRAIN_SORT_FIELDS = [
  "departure",
  "arrival",
  "duration",
  "delay",
] as const;
export type TrainSortField = (typeof TRAIN_SORT_FIELDS)[number];

export const trainSearchQuerySchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    origin: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    destination: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
      .optional(),
    corridorId: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    status: z
      .enum([
        "ALL",
        "SCHEDULED",
        "ON_TIME",
        "SLIGHT_DELAY",
        "MODERATE_DELAY",
        "HEAVY_DELAY",
        "FOG_DIVERTED",
        "CANCELLED",
      ])
      .default("ALL"),
    sortBy: z.enum(TRAIN_SORT_FIELDS).default("departure"),
    sortDir: z.enum(["asc", "desc"]).default("asc"),
  })
  .superRefine((data, ctx) => {
    if (data.origin && data.destination && data.origin === data.destination) {
      ctx.addIssue({
        code: "custom",
        path: ["destination"],
        message: "Origin and destination stations must be different.",
      });
    }
  });

export type TrainSearchQueryInput = z.input<typeof trainSearchQuerySchema>;
export type ParsedTrainSearchQuery = z.output<typeof trainSearchQuerySchema>;

export interface TrainSearchResultItem {
  trainId: string;
  trainNumber: string;
  trainName: string;
  trainType: TrainType;
  corridorId: string;
  corridorName: string;
  originCode: string;
  originName: string;
  destinationCode: string;
  destinationName: string;
  scheduledDepartureIso: string;
  estimatedDepartureIso: string;
  scheduledArrivalIso: string;
  estimatedArrivalIso: string;
  scheduledDepartureIst: string;
  estimatedDepartureIst: string;
  scheduledArrivalIst: string;
  estimatedArrivalIst: string;
  durationMinutes: number;
  intermediateStopsCount: number;
  stopCodes: string[];
  statusCode: TrainStatusCode;
  delayMinutes: number;
  worstFogSeverity: FogSeverity;
  freshnessLabel: string;
  observedAtIso: string;
  sourceType: DataSourceKind;
  isSimulated: boolean;
  confidence: ConfidenceLevel;
}

export interface TrainSearchResponseData {
  query: ParsedTrainSearchQuery;
  totalCount: number;
  trains: TrainSearchResultItem[];
  corridors: Array<{ id: string; name: string }>;
  stations: Station[];
}

export type CheckpointState = "PASSED" | "CURRENT" | "UPCOMING";

export interface TrainStopTimelineItem {
  stopSequence: number;
  stationId: string;
  stationCode: string;
  stationName: string;
  zone: string;
  platform: string;
  distanceFromOriginKm: number;
  haltMinutes: number;
  scheduledArrivalIst: string | null;
  estimatedArrivalIst: string | null;
  scheduledDepartureIst: string | null;
  estimatedDepartureIst: string | null;
  arrivalDelayMinutes: number | null;
  departureDelayMinutes: number | null;
  checkpointState: CheckpointState;
  weather: WeatherObservation | null;
}

export interface TrainDetailViewModel {
  train: Train;
  corridorName: string;
  originStation: Station | null;
  destinationStation: Station | null;
  totalDurationMinutes: number;
  scheduledDepartureIst: string;
  scheduledArrivalIst: string;
  estimatedArrivalIst: string;
  lastUpdatedIst: string;
  stationTimeline: TrainStopTimelineItem[];
  corridorIntelligence: {
    worstFogSeverity: FogSeverity;
    affectedStations: Array<{
      stationCode: string;
      stationName: string;
      severity: FogSeverity;
      visibilityMeters: number;
    }>;
    routeStationCodes: string[];
    routeStatus: "normal" | "disrupted" | "high-risk";
  };
  operationalInsights: {
    currentStationCode: string;
    nextStationCode: string;
    delayMinutes: number;
    expectedDestinationArrivalIst: string;
    historicalOnTimeRate: number | null;
    averageWinterDelayMinutes: number | null;
    freshnessAgeMinutes: number;
    confidence: ConfidenceLevel;
    isSimulated: boolean;
    disclaimer: string;
  };
  allStations: Station[];
  weatherObservations: WeatherObservation[];
}

const FOG_SEVERITY_RANK: Record<FogSeverity, number> = {
  CLEAR: 0,
  MIST: 1,
  MODERATE_FOG: 2,
  DENSE_FOG: 3,
  SEVERE_FOG: 4,
};

function getWorstFogForStops(
  stopCodes: readonly string[],
  weatherByCode: Map<string, WeatherObservation>,
): FogSeverity {
  let worst: FogSeverity = "CLEAR";
  for (const code of stopCodes) {
    const wx = weatherByCode.get(code);
    if (wx && FOG_SEVERITY_RANK[wx.fog.severity] > FOG_SEVERITY_RANK[worst]) {
      worst = wx.fog.severity;
    }
  }
  return worst;
}

export async function searchTrains(
  rawInput: TrainSearchQueryInput | Record<string, unknown>,
  provider: TrainDataProvider,
): Promise<TrainSearchResponseData> {
  const parsedResult = trainSearchQuerySchema.safeParse(rawInput);
  if (!parsedResult.success) {
    throw new ValidationError(
      parsedResult.error.issues[0]?.message ?? "Invalid train search query",
      parsedResult.error.issues,
    );
  }
  const query = parsedResult.data;

  const [stations, weatherList, candidateTrains] = await Promise.all([
    provider.listStations(),
    provider.listWeatherObservations(),
    provider.listTrains({
      originCode: query.origin,
      destinationCode: query.destination,
      corridorId: query.corridorId,
    }),
  ]);

  const stationByCode = new Map(stations.map((s) => [s.code, s]));
  const weatherByCode = new Map(weatherList.map((w) => [w.stationCode, w]));
  const corridorById = new Map(SEEDED_CORRIDORS.map((c) => [c.id, c.name]));

  if (query.origin && !stationByCode.has(query.origin)) {
    throw new ValidationError(`Unknown origin station "${query.origin}"`);
  }
  if (query.destination && !stationByCode.has(query.destination)) {
    throw new ValidationError(
      `Unknown destination station "${query.destination}"`,
    );
  }

  const qLower = query.q?.toLowerCase();

  const filtered = candidateTrains.filter((train) => {
    if (query.status !== "ALL" && train.status.statusCode !== query.status) {
      return false;
    }
    if (qLower) {
      const matchesTrain =
        train.trainNumber.toLowerCase().includes(qLower) ||
        train.trainName.toLowerCase().includes(qLower);
      const matchesStop = train.stops.some((stop) => {
        const stn = stationByCode.get(stop.stationCode);
        return (
          stop.stationCode.toLowerCase().includes(qLower) ||
          Boolean(stn?.name.toLowerCase().includes(qLower))
        );
      });
      if (!matchesTrain && !matchesStop) {
        return false;
      }
    }
    return true;
  });

  const items: TrainSearchResultItem[] = filtered.map((train) => {
    const startIdx = query.origin
      ? Math.max(
          0,
          train.stops.findIndex((s) => s.stationCode === query.origin),
        )
      : 0;
    const endIdx = query.destination
      ? train.stops.findIndex((s) => s.stationCode === query.destination)
      : train.stops.length - 1;

    const safeEndIdx = endIdx > startIdx ? endIdx : train.stops.length - 1;
    const originStop = train.stops[startIdx]!;
    const destStop = train.stops[safeEndIdx]!;
    const segmentStops = train.stops.slice(startIdx, safeEndIdx + 1);
    const stopCodes = segmentStops.map((s) => s.stationCode);

    const schedDep =
      originStop.scheduledDepartureIso ?? originStop.scheduledArrivalIso ?? "";
    const estDep =
      originStop.estimatedDepartureIso ?? originStop.estimatedArrivalIso ?? schedDep;
    const schedArr =
      destStop.scheduledArrivalIso ?? destStop.scheduledDepartureIso ?? "";
    const estArr =
      destStop.estimatedArrivalIso ?? destStop.estimatedDepartureIso ?? schedArr;

    const durationMinutes =
      schedDep && estArr ? Math.max(0, Math.round(diffMinutes(estDep, estArr))) : 0;

    return {
      trainId: train.trainId,
      trainNumber: train.trainNumber,
      trainName: train.trainName,
      trainType: train.trainType,
      corridorId: train.corridorId,
      corridorName: corridorById.get(train.corridorId) ?? train.corridorId,
      originCode: originStop.stationCode,
      originName:
        stationByCode.get(originStop.stationCode)?.name ??
        originStop.stationCode,
      destinationCode: destStop.stationCode,
      destinationName:
        stationByCode.get(destStop.stationCode)?.name ?? destStop.stationCode,
      scheduledDepartureIso: schedDep,
      estimatedDepartureIso: estDep,
      scheduledArrivalIso: schedArr,
      estimatedArrivalIso: estArr,
      scheduledDepartureIst: schedDep ? formatIstTime(schedDep) : "—",
      estimatedDepartureIst: estDep ? formatIstTime(estDep) : "—",
      scheduledArrivalIst: schedArr ? formatIstTime(schedArr) : "—",
      estimatedArrivalIst: estArr ? formatIstTime(estArr) : "—",
      durationMinutes,
      intermediateStopsCount: Math.max(0, segmentStops.length - 2),
      stopCodes,
      statusCode: train.status.statusCode,
      delayMinutes:
        destStop.arrivalDelayMinutes ?? train.status.delayMinutes,
      worstFogSeverity: getWorstFogForStops(stopCodes, weatherByCode),
      freshnessLabel: `${train.metadata.freshnessAgeMinutes}m age`,
      observedAtIso: train.metadata.observedAtIso,
      sourceType: train.metadata.sourceType,
      isSimulated: train.metadata.isSimulated,
      confidence: train.metadata.confidence,
    };
  });

  items.sort((a, b) => {
    let cmp = 0;
    switch (query.sortBy) {
      case "departure":
        cmp =
          Date.parse(a.scheduledDepartureIso) -
          Date.parse(b.scheduledDepartureIso);
        break;
      case "arrival":
        cmp =
          Date.parse(a.estimatedArrivalIso) - Date.parse(b.estimatedArrivalIso);
        break;
      case "duration":
        cmp = a.durationMinutes - b.durationMinutes;
        break;
      case "delay":
        cmp = a.delayMinutes - b.delayMinutes;
        break;
    }
    if (cmp === 0) {
      cmp = a.trainNumber.localeCompare(b.trainNumber);
    }
    return query.sortDir === "asc" ? cmp : -cmp;
  });

  return {
    query,
    totalCount: items.length,
    trains: items,
    corridors: SEEDED_CORRIDORS.map((c) => ({ id: c.id, name: c.name })),
    stations,
  };
}

export async function getTrainDetail(
  trainIdOrNumber: string,
  provider: TrainDataProvider,
): Promise<TrainDetailViewModel> {
  const train = await provider.getTrainById(trainIdOrNumber);
  if (!train) {
    throw new NotFoundError(`Train "${trainIdOrNumber}" was not found`);
  }

  const [stations, weatherObservations] = await Promise.all([
    provider.listStations(),
    provider.listWeatherObservations(),
  ]);

  const stationByCode = new Map(stations.map((s) => [s.code, s]));
  const weatherByCode = new Map(
    weatherObservations.map((w) => [w.stationCode, w]),
  );
  const corridorName =
    SEEDED_CORRIDORS.find((c) => c.id === train.corridorId)?.name ??
    train.corridorId;

  const currentSeqIndex = train.stops.findIndex(
    (s) => s.stationCode === train.status.currentStationCode,
  );

  const stationTimeline: TrainStopTimelineItem[] = train.stops.map(
    (stop, index) => {
      const station = stationByCode.get(stop.stationCode);
      let checkpointState: CheckpointState = "UPCOMING";
      if (currentSeqIndex >= 0) {
        if (index < currentSeqIndex) checkpointState = "PASSED";
        else if (index === currentSeqIndex) checkpointState = "CURRENT";
      }

      return {
        stopSequence: stop.stopSequence,
        stationId: stop.stationId,
        stationCode: stop.stationCode,
        stationName: station?.name ?? stop.stationCode,
        zone: station?.zone ?? "—",
        platform: stop.platform ?? "—",
        distanceFromOriginKm: stop.distanceFromOriginKm,
        haltMinutes: stop.haltMinutes,
        scheduledArrivalIst: stop.scheduledArrivalIso
          ? formatIstTime(stop.scheduledArrivalIso)
          : null,
        estimatedArrivalIst: stop.estimatedArrivalIso
          ? formatIstTime(stop.estimatedArrivalIso)
          : null,
        scheduledDepartureIst: stop.scheduledDepartureIso
          ? formatIstTime(stop.scheduledDepartureIso)
          : null,
        estimatedDepartureIst: stop.estimatedDepartureIso
          ? formatIstTime(stop.estimatedDepartureIso)
          : null,
        arrivalDelayMinutes: stop.arrivalDelayMinutes ?? null,
        departureDelayMinutes: stop.departureDelayMinutes ?? null,
        checkpointState,
        weather: weatherByCode.get(stop.stationCode) ?? null,
      };
    },
  );

  const firstStop = train.stops[0]!;
  const lastStop = train.stops[train.stops.length - 1]!;
  const schedDepIso = firstStop.scheduledDepartureIso ?? "";
  const schedArrIso = lastStop.scheduledArrivalIso ?? "";
  const estArrIso = lastStop.estimatedArrivalIso ?? schedArrIso;
  const totalDurationMinutes =
    schedDepIso && estArrIso
      ? Math.max(0, Math.round(diffMinutes(firstStop.estimatedDepartureIso ?? schedDepIso, estArrIso)))
      : 0;

  const routeStationCodes = train.stops.map((s) => s.stationCode);
  const worstFogSeverity = getWorstFogForStops(routeStationCodes, weatherByCode);

  const affectedStations = routeStationCodes
    .map((code) => {
      const wx = weatherByCode.get(code);
      if (!wx || wx.fog.visibilityMeters >= 500) return null;
      return {
        stationCode: code,
        stationName: stationByCode.get(code)?.name ?? code,
        severity: wx.fog.severity,
        visibilityMeters: wx.fog.visibilityMeters,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const routeStatus: "normal" | "disrupted" | "high-risk" =
    train.status.delayMinutes >= 60 || worstFogSeverity === "SEVERE_FOG"
      ? "high-risk"
      : train.status.delayMinutes >= 25 || worstFogSeverity === "DENSE_FOG"
        ? "disrupted"
        : "normal";

  return {
    train,
    corridorName,
    originStation: stationByCode.get(train.originStationCode) ?? null,
    destinationStation:
      stationByCode.get(train.destinationStationCode) ?? null,
    totalDurationMinutes,
    scheduledDepartureIst: schedDepIso ? formatIstDateTime(schedDepIso) : "—",
    scheduledArrivalIst: schedArrIso ? formatIstDateTime(schedArrIso) : "—",
    estimatedArrivalIst: estArrIso ? formatIstDateTime(estArrIso) : "—",
    lastUpdatedIst: formatIstDateTime(train.status.lastReportedAtIso),
    stationTimeline,
    corridorIntelligence: {
      worstFogSeverity,
      affectedStations,
      routeStationCodes,
      routeStatus,
    },
    operationalInsights: {
      currentStationCode:
        train.status.currentStationCode ?? train.originStationCode,
      nextStationCode:
        train.status.nextStationCode ?? train.destinationStationCode,
      delayMinutes: train.status.delayMinutes,
      expectedDestinationArrivalIst: estArrIso
        ? formatIstDateTime(estArrIso)
        : "—",
      historicalOnTimeRate: train.status.historicalOnTimeRate ?? null,
      averageWinterDelayMinutes:
        train.status.averageWinterDelayMinutes ?? null,
      freshnessAgeMinutes: train.metadata.freshnessAgeMinutes,
      confidence: train.metadata.confidence,
      isSimulated: train.metadata.isSimulated,
      disclaimer:
        train.metadata.disclaimer ??
        "Simulated winter-fog demonstration telemetry.",
    },
    allStations: stations,
    weatherObservations,
  };
}
