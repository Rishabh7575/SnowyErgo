import type {
  AvailabilityStatus,
  ConfidenceLevel,
  DataSourceKind,
} from "./provenance";

export const PROVIDER_SCHEMA_VERSION = "1.0" as const;

/**
 * Explicit operational runtime modes separating local seeded simulation,
 * AWS staging (real persistence + opt-in providers), and AWS live
 * (strictly verified external railway + weather providers; zero silent fallback).
 */
export type AppRuntimeMode = "LOCAL_DEMO" | "AWS_STAGING" | "AWS_LIVE";

/**
 * Epistemic origin of a single observation value.
 * Prevents presenting forecasts, categorical text, or derived models as
 * measured instrument telemetry.
 */
export type ProviderObservationKind =
  | "MEASURED"
  | "REPORTED"
  | "FORECAST"
  | "DERIVED"
  | "SIMULATED";

export type DelayClassification =
  | "PROVIDER_REPORTED"
  | "ESTIMATED_FROM_OBSERVATIONS"
  | "PREDICTED"
  | "MISSING_OR_STALE";

export type TrainPositionPrecision =
  | "EXACT_GPS"
  | "LAST_REPORTED_STATION"
  | "UNKNOWN";

export type ProviderHealthState =
  | "HEALTHY"
  | "DEGRADED"
  | "UNAVAILABLE"
  | "NOT_CONFIGURED"
  | "SIMULATED";

export interface ProviderCapability {
  liveRunningStatus: boolean;
  schedulesAndRoutes: boolean;
  cancellationsAndDiversions: boolean;
  exactGpsPosition: boolean;
  currentWeather: boolean;
  measuredVisibility: boolean;
  stationNowcasts: boolean;
  districtWarnings: boolean;
  awsArgTelemetry: boolean;
  forecasts: boolean;
  automatedServerPolling: boolean;
  commercialRedistribution: boolean;
  isOfficialAuthority: boolean;
  pollingIntervalMinutes: number;
  rateLimitNote: string;
}

export interface ProviderHealth {
  providerId: string;
  providerName: string;
  domain: "RAILWAY" | "WEATHER";
  state: ProviderHealthState;
  availability: AvailabilityStatus;
  isSimulated: boolean;
  isLiveVerified: boolean;
  lastSuccessAtIso: string | null;
  lastFailureAtIso: string | null;
  lastErrorCode: string | null;
  consecutiveFailures: number;
  staleAfterMinutes: number;
  missingCredentials: string[];
  disclaimer: string;
  termsReference?: string;
}

export interface ProviderProvenance {
  sourceProvider: string;
  sourceType: DataSourceKind;
  sourceRecordId?: string;
  observedAtIso: string;
  ingestedAtIso: string;
  locationRef: string;
  dataType: string;
  unit: string;
  quality: ConfidenceLevel;
  freshnessAgeMinutes: number;
  observationKind: ProviderObservationKind;
  isSimulated: boolean;
  isLiveVerified: boolean;
  sourceReferenceUrl?: string;
  schemaVersion: typeof PROVIDER_SCHEMA_VERSION;
  disclaimer?: string;
}

export interface ProviderObservation<TPayload = unknown> {
  observationKey: string;
  payload: TPayload;
  provenance: ProviderProvenance;
}

export interface NormalizedTrainRunningObservation {
  trainId: string;
  trainNumber: string;
  corridorId?: string;
  statusCode: string;
  delayMinutes: number | null;
  delayClassification: DelayClassification;
  positionPrecision: TrainPositionPrecision;
  lastReportedStationCode?: string;
  nextStationCode?: string;
  latitude?: number;
  longitude?: number;
  isCancelled: boolean;
  isDiverted: boolean;
  diversionReason?: string;
  eventAction: "DELAY" | "CANCELLED" | "DIVERTED" | "RECOVERED" | "ON_TIME";
  stopUpdates: Array<{
    stationCode: string;
    scheduledArrivalIso?: string;
    expectedArrivalIso?: string;
    scheduledDepartureIso?: string;
    expectedDepartureIso?: string;
    arrivalDelayMinutes?: number;
    departureDelayMinutes?: number;
    platform?: string;
  }>;
  provenance: ProviderProvenance;
}

export interface NormalizedWeatherObservation {
  observationId: string;
  stationId: string;
  stationCode?: string;
  districtName?: string;
  observationKind: ProviderObservationKind;
  temperatureC: number | null;
  dewPointC: number | null;
  humidityPercent: number | null;
  windSpeedKmh: number | null;
  rainfallMm24h: number | null;
  /**
   * Populated ONLY when the upstream endpoint explicitly supplies numeric
   * measured visibility. Never synthesized from humidity, temperature, or text.
   */
  measuredVisibilityMeters: number | null;
  reportedFogCategory: string | null;
  weatherDescription: string | null;
  warningLevel: "NONE" | "GREEN" | "YELLOW" | "ORANGE" | "RED" | null;
  warningSummary: string | null;
  validUntilIso?: string;
  provenance: ProviderProvenance;
}

export interface RuntimeReadinessReport {
  runtimeMode: AppRuntimeMode;
  readyForLive: boolean;
  railwayProviderId: string;
  weatherProviderId: string;
  railwayReady: boolean;
  weatherReady: boolean;
  blockers: string[];
}
