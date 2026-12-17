import type {
  ArrivalUncertainty,
  DelayObservation,
  Train,
  TrainStatusCode,
  TrainStop,
  TrainType,
} from "@/lib/types";
import { addMinutesToIso } from "@/lib/utils/timezone";
import {
  createSeededMetadata,
  SEEDED_REFERENCE_TIME_ISO,
} from "@/lib/data/weather";

function ist(timeHm: string, dayOffset = 0): string {
  const day = 18 + dayOffset;
  return new Date(`2026-12-${String(day).padStart(2, "0")}T${timeHm}:00+05:30`).toISOString();
}

interface StopSeed {
  stationCode: string;
  arrHm?: string;
  depHm?: string;
  dayOffset?: number;
  arrDelay?: number;
  depDelay?: number;
  platform: string;
  distanceKm: number;
}

function buildStops(seeds: StopSeed[]): TrainStop[] {
  return seeds.map((s, idx) => {
    const dayOffset = s.dayOffset ?? 0;
    const schedArr = s.arrHm ? ist(s.arrHm, dayOffset) : undefined;
    const schedDep = s.depHm ? ist(s.depHm, dayOffset) : undefined;
    const arrDelay = s.arrDelay ?? 0;
    const depDelay = s.depDelay ?? arrDelay;
    const estArr = schedArr ? addMinutesToIso(schedArr, arrDelay) : undefined;
    const estDep = schedDep ? addMinutesToIso(schedDep, depDelay) : undefined;
    const haltMinutes =
      schedArr && schedDep
        ? Math.max(0, Math.round((Date.parse(schedDep) - Date.parse(schedArr)) / 60_000))
        : 0;

    return {
      stopSequence: idx + 1,
      stationId: `stn-${s.stationCode.toLowerCase()}`,
      stationCode: s.stationCode,
      scheduledArrivalIso: schedArr,
      estimatedArrivalIso: estArr,
      scheduledDepartureIso: schedDep,
      estimatedDepartureIso: estDep,
      arrivalDelayMinutes: schedArr ? arrDelay : undefined,
      departureDelayMinutes: schedDep ? depDelay : undefined,
      platform: s.platform,
      haltMinutes,
      distanceFromOriginKm: s.distanceKm,
    };
  });
}

function makeTrain(params: {
  trainNumber: string;
  trainName: string;
  trainType: TrainType;
  corridorId: string;
  statusCode: TrainStatusCode;
  delayMinutes: number;
  currentStationCode: string;
  nextStationCode?: string;
  reliabilityScore: number;
  defaultFogVulnerability: number;
  historicalOnTimeRate: number;
  averageWinterDelayMinutes: number;
  uncertainty?: ArrivalUncertainty;
  stops: StopSeed[];
}): Train {
  const trainId = `trn-${params.trainNumber.toLowerCase()}`;
  const builtStops = buildStops(params.stops);
  const firstStop = builtStops[0];
  const lastStop = builtStops[builtStops.length - 1];
  const metadata = createSeededMetadata(`seed-train-${params.trainNumber}`);

  return {
    trainId,
    trainNumber: params.trainNumber,
    trainName: params.trainName,
    trainType: params.trainType,
    corridorId: params.corridorId,
    originStationCode: firstStop?.stationCode ?? "",
    destinationStationCode: lastStop?.stationCode ?? "",
    operatingDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
    stops: builtStops,
    reliabilityScore: params.reliabilityScore,
    defaultFogVulnerability: params.defaultFogVulnerability,
    status: {
      trainId,
      trainNumber: params.trainNumber,
      statusCode: params.statusCode,
      currentStationCode: params.currentStationCode,
      nextStationCode: params.nextStationCode,
      delayMinutes: params.delayMinutes,
      uncertainty: params.uncertainty,
      historicalOnTimeRate: params.historicalOnTimeRate,
      averageWinterDelayMinutes: params.averageWinterDelayMinutes,
      lastReportedAtIso: SEEDED_REFERENCE_TIME_ISO,
      metadata,
    },
    metadata,
  };
}

/**
 * Curated winter-fog timetable covering Northern & Eastern Indian hubs.
 * All train numbers and live-like telemetry are synthetic/seeded for demo use.
 */
export const SEEDED_TRAINS: readonly Train[] = [
  // 1. Heavily disrupted incoming express (causes CRITICAL missed connection at PRYJ)
  makeTrain({
    trainNumber: "FR-22401",
    trainName: "Patna - Prayagraj Winter Express (Sim)",
    trainType: "SUPERFAST",
    corridorId: "cor-gangetic-trunk",
    statusCode: "HEAVY_DELAY",
    delayMinutes: 125,
    currentStationCode: "BSB",
    nextStationCode: "PRYJ",
    reliabilityScore: 0.62,
    defaultFogVulnerability: 0.85,
    historicalOnTimeRate: 0.58,
    averageWinterDelayMinutes: 88,
    uncertainty: { model: "NORMAL", stdDevMinutes: 22 },
    stops: [
      { stationCode: "PNBE", depHm: "05:30", depDelay: 45, platform: "2", distanceKm: 0 },
      { stationCode: "BSB", arrHm: "08:40", depHm: "08:50", arrDelay: 85, depDelay: 85, platform: "4", distanceKm: 230 },
      { stationCode: "PRYJ", arrHm: "11:00", depHm: "11:10", arrDelay: 125, depDelay: 125, platform: "3", distanceKm: 355 },
      { stationCode: "CNB", arrHm: "13:30", depHm: "13:40", arrDelay: 135, depDelay: 135, platform: "5", distanceKm: 550 },
      { stationCode: "NDLS", arrHm: "19:15", arrDelay: 145, platform: "9", distanceKm: 990 },
    ],
  }),

  // 2. Normal-running Prayagraj -> Delhi Shatabdi
  makeTrain({
    trainNumber: "FR-12417",
    trainName: "Prayagraj - New Delhi Morning Shatabdi (Sim)",
    trainType: "SHATABDI",
    corridorId: "cor-gangetic-trunk",
    statusCode: "SLIGHT_DELAY",
    delayMinutes: 10,
    currentStationCode: "PRYJ",
    nextStationCode: "CNB",
    reliabilityScore: 0.88,
    defaultFogVulnerability: 0.42,
    historicalOnTimeRate: 0.84,
    averageWinterDelayMinutes: 18,
    uncertainty: { model: "NORMAL", stdDevMinutes: 10 },
    stops: [
      { stationCode: "PRYJ", depHm: "11:50", depDelay: 10, platform: "1", distanceKm: 0 },
      { stationCode: "CNB", arrHm: "14:05", depHm: "14:15", arrDelay: 15, depDelay: 15, platform: "2", distanceKm: 195 },
      { stationCode: "NDLS", arrHm: "19:30", arrDelay: 20, platform: "12", distanceKm: 635 },
    ],
  }),

  // 3. Direct Patna -> Delhi Rajdhani (moderate fog delay, zero transfers)
  makeTrain({
    trainNumber: "FR-12393",
    trainName: "Patna - New Delhi Winter Rajdhani (Sim)",
    trainType: "RAJDHANI",
    corridorId: "cor-gangetic-trunk",
    statusCode: "MODERATE_DELAY",
    delayMinutes: 35,
    currentStationCode: "PNBE",
    nextStationCode: "PRYJ",
    reliabilityScore: 0.86,
    defaultFogVulnerability: 0.48,
    historicalOnTimeRate: 0.82,
    averageWinterDelayMinutes: 26,
    uncertainty: { model: "NORMAL", stdDevMinutes: 14 },
    stops: [
      { stationCode: "PNBE", depHm: "07:15", depDelay: 15, platform: "1", distanceKm: 0 },
      { stationCode: "PRYJ", arrHm: "12:10", depHm: "12:20", arrDelay: 30, depDelay: 30, platform: "1", distanceKm: 355 },
      { stationCode: "CNB", arrHm: "14:40", depHm: "14:48", arrDelay: 35, depDelay: 35, platform: "1", distanceKm: 550 },
      { stationCode: "NDLS", arrHm: "20:05", arrDelay: 40, platform: "16", distanceKm: 990 },
    ],
  }),

  // 4. Gaya -> Varanasi -> Lucknow Intercity (low delay)
  makeTrain({
    trainNumber: "FR-13005",
    trainName: "Gaya - Varanasi - Lucknow Intercity (Sim)",
    trainType: "INTERCITY",
    corridorId: "cor-grand-chord",
    statusCode: "SLIGHT_DELAY",
    delayMinutes: 15,
    currentStationCode: "GAYA",
    nextStationCode: "BSB",
    reliabilityScore: 0.85,
    defaultFogVulnerability: 0.45,
    historicalOnTimeRate: 0.81,
    averageWinterDelayMinutes: 20,
    uncertainty: { model: "NORMAL", stdDevMinutes: 12 },
    stops: [
      { stationCode: "GAYA", depHm: "06:00", depDelay: 5, platform: "3", distanceKm: 0 },
      { stationCode: "BSB", arrHm: "09:05", depHm: "09:15", arrDelay: 15, depDelay: 15, platform: "5", distanceKm: 215 },
      { stationCode: "LKO", arrHm: "13:25", arrDelay: 20, platform: "4", distanceKm: 515 },
    ],
  }),

  // 5. Varanasi -> Delhi Vande Bharat (fast, low delay)
  makeTrain({
    trainNumber: "FR-22435",
    trainName: "Varanasi - New Delhi Vande Bharat (Sim)",
    trainType: "VANDE_BHARAT",
    corridorId: "cor-gangetic-trunk",
    statusCode: "ON_TIME",
    delayMinutes: 12,
    currentStationCode: "BSB",
    nextStationCode: "PRYJ",
    reliabilityScore: 0.92,
    defaultFogVulnerability: 0.35,
    historicalOnTimeRate: 0.9,
    averageWinterDelayMinutes: 14,
    uncertainty: { model: "NORMAL", stdDevMinutes: 8 },
    stops: [
      { stationCode: "BSB", depHm: "10:15", depDelay: 5, platform: "1", distanceKm: 0 },
      { stationCode: "PRYJ", arrHm: "11:45", depHm: "11:53", arrDelay: 10, depDelay: 10, platform: "2", distanceKm: 125 },
      { stationCode: "CNB", arrHm: "13:55", depHm: "14:02", arrDelay: 12, depDelay: 12, platform: "1", distanceKm: 320 },
      { stationCode: "NDLS", arrHm: "18:20", arrDelay: 15, platform: "15", distanceKm: 760 },
    ],
  }),

  // 6. Patna -> Varanasi Dawn Express
  makeTrain({
    trainNumber: "FR-14223",
    trainName: "Patna - Varanasi Dawn Link (Sim)",
    trainType: "MAIL_EXPRESS",
    corridorId: "cor-awadh-diversion",
    statusCode: "MODERATE_DELAY",
    delayMinutes: 25,
    currentStationCode: "PNBE",
    nextStationCode: "BSB",
    reliabilityScore: 0.78,
    defaultFogVulnerability: 0.6,
    historicalOnTimeRate: 0.74,
    averageWinterDelayMinutes: 30,
    uncertainty: { model: "NORMAL", stdDevMinutes: 10 },
    stops: [
      { stationCode: "PNBE", depHm: "06:45", depDelay: 10, platform: "5", distanceKm: 0 },
      { stationCode: "BSB", arrHm: "09:25", arrDelay: 25, platform: "6", distanceKm: 230 },
    ],
  }),

  // 7. Varanasi -> Lucknow Gomti Express
  makeTrain({
    trainNumber: "FR-12237",
    trainName: "Varanasi - Lucknow Gomti Express (Sim)",
    trainType: "SUPERFAST",
    corridorId: "cor-awadh-diversion",
    statusCode: "ON_TIME",
    delayMinutes: 10,
    currentStationCode: "BSB",
    nextStationCode: "LKO",
    reliabilityScore: 0.87,
    defaultFogVulnerability: 0.4,
    historicalOnTimeRate: 0.85,
    averageWinterDelayMinutes: 16,
    uncertainty: { model: "NORMAL", stdDevMinutes: 9 },
    stops: [
      { stationCode: "BSB", depHm: "10:55", depDelay: 5, platform: "3", distanceKm: 0 },
      { stationCode: "LKO", arrHm: "14:40", arrDelay: 10, platform: "2", distanceKm: 300 },
    ],
  }),

  // 8. Lucknow -> Kanpur -> Delhi Shatabdi
  makeTrain({
    trainNumber: "FR-12003",
    trainName: "Lucknow - New Delhi Swarna Shatabdi (Sim)",
    trainType: "SHATABDI",
    corridorId: "cor-awadh-diversion",
    statusCode: "MODERATE_DELAY",
    delayMinutes: 40,
    currentStationCode: "LKO",
    nextStationCode: "CNB",
    reliabilityScore: 0.84,
    defaultFogVulnerability: 0.55,
    historicalOnTimeRate: 0.79,
    averageWinterDelayMinutes: 32,
    uncertainty: { model: "NORMAL", stdDevMinutes: 15 },
    stops: [
      { stationCode: "LKO", depHm: "15:35", depDelay: 10, platform: "1", distanceKm: 0 },
      { stationCode: "CNB", arrHm: "16:55", depHm: "17:05", arrDelay: 25, depDelay: 25, platform: "3", distanceKm: 75 },
      { stationCode: "NDLS", arrHm: "22:10", arrDelay: 40, platform: "2", distanceKm: 515 },
    ],
  }),

  // 9. Gaya -> Prayagraj -> Kanpur -> Delhi Evening Rajdhani
  makeTrain({
    trainNumber: "FR-12301",
    trainName: "Gaya - New Delhi Evening Rajdhani (Sim)",
    trainType: "RAJDHANI",
    corridorId: "cor-grand-chord",
    statusCode: "MODERATE_DELAY",
    delayMinutes: 45,
    currentStationCode: "GAYA",
    nextStationCode: "PRYJ",
    reliabilityScore: 0.83,
    defaultFogVulnerability: 0.52,
    historicalOnTimeRate: 0.77,
    averageWinterDelayMinutes: 38,
    uncertainty: { model: "NORMAL", stdDevMinutes: 16 },
    stops: [
      { stationCode: "GAYA", depHm: "13:10", depDelay: 10, platform: "1", distanceKm: 0 },
      { stationCode: "PRYJ", arrHm: "17:05", depHm: "17:15", arrDelay: 40, depDelay: 40, platform: "1", distanceKm: 360 },
      { stationCode: "CNB", arrHm: "19:30", depHm: "19:38", arrDelay: 45, depDelay: 45, platform: "1", distanceKm: 555 },
      { stationCode: "NDLS", arrHm: "00:45", dayOffset: 1, arrDelay: 50, platform: "14", distanceKm: 995 },
    ],
  }),

  // 10. Patna -> Gaya -> Prayagraj -> Lucknow Link
  makeTrain({
    trainNumber: "FR-15011",
    trainName: "Patna - Gaya - Lucknow Express (Sim)",
    trainType: "MAIL_EXPRESS",
    corridorId: "cor-grand-chord",
    statusCode: "SLIGHT_DELAY",
    delayMinutes: 25,
    currentStationCode: "PNBE",
    nextStationCode: "GAYA",
    reliabilityScore: 0.76,
    defaultFogVulnerability: 0.58,
    historicalOnTimeRate: 0.72,
    averageWinterDelayMinutes: 29,
    uncertainty: { model: "NORMAL", stdDevMinutes: 12 },
    stops: [
      { stationCode: "PNBE", depHm: "08:00", depDelay: 5, platform: "4", distanceKm: 0 },
      { stationCode: "GAYA", arrHm: "09:50", depHm: "10:00", arrDelay: 12, depDelay: 12, platform: "2", distanceKm: 95 },
      { stationCode: "PRYJ", arrHm: "14:30", depHm: "14:40", arrDelay: 25, depDelay: 25, platform: "6", distanceKm: 455 },
      { stationCode: "LKO", arrHm: "18:30", arrDelay: 25, platform: "5", distanceKm: 655 },
    ],
  }),

  // 11. Kanpur -> New Delhi Evening Express (moderate connection scenario)
  makeTrain({
    trainNumber: "FR-12451",
    trainName: "Kanpur - New Delhi Shram Shakti (Sim)",
    trainType: "SUPERFAST",
    corridorId: "cor-gangetic-trunk",
    statusCode: "MODERATE_DELAY",
    delayMinutes: 50,
    currentStationCode: "CNB",
    nextStationCode: "NDLS",
    reliabilityScore: 0.79,
    defaultFogVulnerability: 0.65,
    historicalOnTimeRate: 0.73,
    averageWinterDelayMinutes: 42,
    uncertainty: { model: "EMPIRICAL_RANGE", p10Minutes: 25, p50Minutes: 50, p90Minutes: 80 },
    stops: [
      { stationCode: "CNB", depHm: "16:15", depDelay: 15, platform: "4", distanceKm: 0 },
      { stationCode: "NDLS", arrHm: "22:00", arrDelay: 50, platform: "7", distanceKm: 440 },
    ],
  }),
];

export const SEEDED_DELAY_OBSERVATIONS: readonly DelayObservation[] =
  SEEDED_TRAINS.map((train) => ({
    observationId: `dly-${train.trainNumber.toLowerCase()}-20261218`,
    trainId: train.trainId,
    trainNumber: train.trainNumber,
    stationCode: train.status.currentStationCode ?? train.originStationCode,
    delayMinutes: train.status.delayMinutes,
    cause: train.status.delayMinutes >= 30 ? "DENSE_FOG" : "CONGESTION",
    observedAtIso: SEEDED_REFERENCE_TIME_ISO,
    uncertainty: train.status.uncertainty,
    metadata: createSeededMetadata(`seed-delay-${train.trainNumber}`),
  }));
