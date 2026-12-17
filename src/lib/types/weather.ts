import type { DataSourceMetadata } from "./provenance";

export type FogSeverity =
  | "CLEAR"
  | "MIST"
  | "MODERATE_FOG"
  | "DENSE_FOG"
  | "SEVERE_FOG";

export interface FogCondition {
  severity: FogSeverity;
  visibilityMeters: number;
  fogDensityIndex: number;
  expectedDelayMinutesPer100Km: number;
  advisoryLabel: string;
}

export interface WeatherObservation {
  observationId: string;
  stationCode: string;
  corridorId: string;
  observedAtIso: string;
  temperatureC: number;
  dewPointC: number;
  humidityPercent: number;
  windSpeedKmh: number;
  fog: FogCondition;
  metadata: DataSourceMetadata;
}

export interface FogTelemetrySnapshot {
  corridorId: string;
  timestampIso: string;
  visibilityMeters: number;
  severity: FogSeverity;
  temperatureC: number;
  dewPointC: number;
  expectedDelayMultiplier: number;
}
