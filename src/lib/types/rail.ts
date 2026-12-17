import type { DataSourceMetadata } from "./provenance";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface Station {
  stationId: string;
  code: string;
  name: string;
  state: string;
  zone: string;
  coordinates: GeoPoint;
  fogProne: boolean;
  defaultTransferMinutes: number;
  timezone: "Asia/Kolkata";
  corridorTags: string[];
}

/**
 * Lightweight station shape retained for map component compatibility.
 */
export type StationRef = Pick<
  Station,
  "code" | "name" | "coordinates" | "zone" | "fogProne"
>;

export interface CorridorRef {
  id: string;
  name: string;
  originCode: string;
  destinationCode: string;
  stationCodes: string[];
}

export type TrainType =
  | "RAJDHANI"
  | "VANDE_BHARAT"
  | "SHATABDI"
  | "SUPERFAST"
  | "MAIL_EXPRESS"
  | "INTERCITY";

export type TrainStatusCode =
  | "SCHEDULED"
  | "ON_TIME"
  | "SLIGHT_DELAY"
  | "MODERATE_DELAY"
  | "HEAVY_DELAY"
  | "FOG_DIVERTED"
  | "CANCELLED";

export interface ArrivalUncertainty {
  model: "NORMAL" | "EMPIRICAL_RANGE";
  stdDevMinutes?: number;
  p10Minutes?: number;
  p50Minutes?: number;
  p90Minutes?: number;
}

export interface TrainStop {
  stopSequence: number;
  stationId: string;
  stationCode: string;
  scheduledArrivalIso?: string;
  estimatedArrivalIso?: string;
  scheduledDepartureIso?: string;
  estimatedDepartureIso?: string;
  arrivalDelayMinutes?: number;
  departureDelayMinutes?: number;
  platform?: string;
  haltMinutes: number;
  distanceFromOriginKm: number;
}

export interface TrainStatus {
  trainId: string;
  trainNumber: string;
  statusCode: TrainStatusCode;
  currentStationCode?: string;
  nextStationCode?: string;
  delayMinutes: number;
  uncertainty?: ArrivalUncertainty;
  historicalOnTimeRate?: number;
  averageWinterDelayMinutes?: number;
  lastReportedAtIso: string;
  metadata: DataSourceMetadata;
}

export interface Train {
  trainId: string;
  trainNumber: string;
  trainName: string;
  trainType: TrainType;
  corridorId: string;
  originStationCode: string;
  destinationStationCode: string;
  operatingDays: ("MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN")[];
  stops: TrainStop[];
  reliabilityScore: number;
  defaultFogVulnerability: number;
  status: TrainStatus;
  metadata: DataSourceMetadata;
}
