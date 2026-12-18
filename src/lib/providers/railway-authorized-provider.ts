import { z } from "zod";
import {
  PROVIDER_SCHEMA_VERSION,
  type DelayObservation,
  type Journey,
  type NormalizedTrainRunningObservation,
  type ProviderCapability,
  type ProviderHealth,
  type Station,
  type Train,
  type WeatherObservation,
} from "@/lib/types";
import {
  ProviderHttpError,
  providerFetchJson,
} from "./http-client";
import type { RailwayDataProvider } from "./provider-contracts";
import type { TrainQueryFilter } from "./train-data-provider";

const DEFAULT_STALE_MINUTES = 30;

const externalStopSchema = z.object({
  stationCode: z.string().min(2),
  scheduledArrivalIso: z.string().optional(),
  expectedArrivalIso: z.string().optional(),
  scheduledDepartureIso: z.string().optional(),
  expectedDepartureIso: z.string().optional(),
  arrivalDelayMinutes: z.number().min(0).optional(),
  departureDelayMinutes: z.number().min(0).optional(),
  platform: z.string().optional(),
});

const externalRunningStatusSchema = z.object({
  trainId: z.string().min(1).optional(),
  trainNumber: z.string().min(1),
  corridorId: z.string().optional(),
  statusCode: z.string().min(1),
  delayMinutes: z.number().min(0).nullable().default(null),
  lastReportedStationCode: z.string().optional(),
  nextStationCode: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  isCancelled: z.boolean().default(false),
  isDiverted: z.boolean().default(false),
  diversionReason: z.string().optional(),
  observedAtIso: z.string().min(1),
  sourceRecordId: z.string().optional(),
  stops: z.array(externalStopSchema).default([]),
});

function notConfiguredError(providerName: string, missing: string[]): ProviderHttpError {
  return new ProviderHttpError(
    `${providerName} is not configured; missing: ${missing.join(", ")}`,
    {
      statusCode: 503,
      code: "PROVIDER_NOT_CONFIGURED",
      retryable: false,
    },
  );
}

function classifyEventAction(
  isCancelled: boolean,
  isDiverted: boolean,
  delayMinutes: number | null,
): NormalizedTrainRunningObservation["eventAction"] {
  if (isCancelled) return "CANCELLED";
  if (isDiverted) return "DIVERTED";
  if (delayMinutes !== null && delayMinutes >= 25) return "DELAY";
  if (delayMinutes !== null && delayMinutes === 0) return "ON_TIME";
  return "RECOVERED";
}

function computeFreshnessMinutes(observedIso: string, nowIso: string): number {
  const diff = (Date.parse(nowIso) - Date.parse(observedIso)) / 60_000;
  return Number.isFinite(diff) && diff >= 0 ? Math.round(diff) : 0;
}

export interface CrisPravahOptions {
  baseUrl?: string;
  clientId?: string;
  clientSecret?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  nowIso?: () => string;
}

/**
 * Authorized enterprise adapter contract for CRIS Project Pravah (Indian Railways).
 *
 * Project Pravah is NOT open self-service. No live endpoints are scraped or
 * guessed. Until formal Ministry of Railways / CRIS onboarding credentials
 * are provisioned, this adapter reports `NOT_CONFIGURED` and refuses to fake
 * live responses or fall back to seeded data.
 */
export class CrisPravahRailwayProvider implements RailwayDataProvider {
  public readonly providerId = "cris-pravah";
  public readonly providerName = "CRIS Project Pravah (Official Indian Railways)";
  public readonly domain = "RAILWAY" as const;
  public readonly isSimulated = false;

  private readonly baseUrl?: string;
  private readonly clientId?: string;
  private readonly clientSecret?: string;
  private readonly nowIsoFn: () => string;

  constructor(options: CrisPravahOptions = {}) {
    this.baseUrl = options.baseUrl?.replace(/\/+$/, "");
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.nowIsoFn = options.nowIso ?? (() => new Date().toISOString());
  }

  public getMissingCredentials(): string[] {
    const missing: string[] = [];
    if (!this.baseUrl) missing.push("CRIS_PRAVAH_BASE_URL");
    if (!this.clientId) missing.push("CRIS_PRAVAH_CLIENT_ID");
    if (!this.clientSecret) missing.push("CRIS_PRAVAH_CLIENT_SECRET");
    return missing;
  }

  public get isLiveVerified(): boolean {
    return false;
  }

  public getCapabilities(): ProviderCapability {
    return {
      liveRunningStatus: true,
      schedulesAndRoutes: true,
      cancellationsAndDiversions: true,
      exactGpsPosition: false,
      currentWeather: false,
      measuredVisibility: false,
      stationNowcasts: false,
      districtWarnings: false,
      awsArgTelemetry: false,
      forecasts: false,
      automatedServerPolling: true,
      commercialRedistribution: false,
      isOfficialAuthority: true,
      pollingIntervalMinutes: 15,
      rateLimitNote:
        "Contractually bound by CRIS Project Pravah MoU and partner empanelment SLA.",
    };
  }

  public async getHealth(): Promise<ProviderHealth> {
    const missing = this.getMissingCredentials();
    return {
      providerId: this.providerId,
      providerName: this.providerName,
      domain: "RAILWAY",
      state: missing.length > 0 ? "NOT_CONFIGURED" : "DEGRADED",
      availability: "UNAVAILABLE",
      isSimulated: false,
      isLiveVerified: false,
      lastSuccessAtIso: null,
      lastFailureAtIso: null,
      lastErrorCode: missing.length > 0 ? "PROVIDER_NOT_CONFIGURED" : "UNVERIFIED_ENDPOINT",
      consecutiveFailures: 0,
      staleAfterMinutes: DEFAULT_STALE_MINUTES,
      missingCredentials: missing,
      disclaimer:
        "Requires formal CRIS / Ministry of Railways partner onboarding (Project Pravah). No unauthorized scraping of NTES/IRCTC is implemented.",
      termsReference: "https://www.cris.org.in/",
    };
  }

  private refuseUnverified(): never {
    const missing = this.getMissingCredentials();
    if (missing.length > 0) {
      throw notConfiguredError(this.providerName, missing);
    }
    throw new ProviderHttpError(
      "CRIS Project Pravah endpoint contract must be verified against assigned partner gateway schema before enabling AWS_LIVE.",
      {
        statusCode: 503,
        code: "PROVIDER_NOT_CONFIGURED",
        retryable: false,
      },
    );
  }

  public async getTrainRunningStatus(): Promise<NormalizedTrainRunningObservation | null> {
    return this.refuseUnverified();
  }
  public async listDisruptionObservations(): Promise<NormalizedTrainRunningObservation[]> {
    return this.refuseUnverified();
  }
  public async listStations(): Promise<Station[]> {
    return this.refuseUnverified();
  }
  public async getStationByCode(): Promise<Station | null> {
    return this.refuseUnverified();
  }
  public async listTrains(): Promise<Train[]> {
    return this.refuseUnverified();
  }
  public async getTrainById(): Promise<Train | null> {
    return this.refuseUnverified();
  }
  public async listWeatherObservations(): Promise<WeatherObservation[]> {
    return [];
  }
  public async getWeatherByStation(): Promise<WeatherObservation | null> {
    return null;
  }
  public async listDelayObservations(): Promise<DelayObservation[]> {
    return this.refuseUnverified();
  }
  public async listSampleJourneys(): Promise<Journey[]> {
    return [];
  }
  public async getJourneyById(): Promise<Journey | null> {
    return null;
  }
}

export interface CommercialRailOptions {
  providerName?: string;
  baseUrl?: string;
  apiKey?: string;
  authHeaderName?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  nowIso?: () => string;
}

/**
 * Authorized commercial B2B railway API adapter (paid tier required for
 * commercial server-side polling). Explicitly marks `isOfficialAuthority: false`
 * so downstream UI and consumers never misrepresent third-party aggregator data
 * as official Indian Railways/CRIS telemetry.
 */
export class CommercialRailApiProvider implements RailwayDataProvider {
  public readonly providerId = "commercial-rail-api";
  public readonly providerName: string;
  public readonly domain = "RAILWAY" as const;
  public readonly isSimulated = false;

  private readonly baseUrl?: string;
  private readonly apiKey?: string;
  private readonly authHeaderName: string;
  private readonly timeoutMs?: number;
  private readonly maxRetries?: number;
  private readonly fetchImpl?: typeof fetch;
  private readonly sleepImpl?: (ms: number) => Promise<void>;
  private readonly nowIsoFn: () => string;

  private lastSuccessAtIso: string | null = null;
  private lastFailureAtIso: string | null = null;
  private lastErrorCode: string | null = null;
  private consecutiveFailures = 0;

  constructor(options: CommercialRailOptions = {}) {
    this.providerName =
      options.providerName ?? "Authorized Commercial Rail Aggregator";
    this.baseUrl = options.baseUrl?.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.authHeaderName = options.authHeaderName ?? "X-API-Key";
    this.timeoutMs = options.timeoutMs;
    this.maxRetries = options.maxRetries;
    this.fetchImpl = options.fetchImpl;
    this.sleepImpl = options.sleepImpl;
    this.nowIsoFn = options.nowIso ?? (() => new Date().toISOString());
  }

  public getMissingCredentials(): string[] {
    const missing: string[] = [];
    if (!this.baseUrl) missing.push("RAILWAY_API_BASE_URL");
    if (!this.apiKey) missing.push("RAILWAY_API_KEY");
    return missing;
  }

  public get isLiveVerified(): boolean {
    return (
      this.getMissingCredentials().length === 0 &&
      this.lastSuccessAtIso !== null &&
      this.consecutiveFailures === 0
    );
  }

  public getCapabilities(): ProviderCapability {
    return {
      liveRunningStatus: true,
      schedulesAndRoutes: true,
      cancellationsAndDiversions: true,
      exactGpsPosition: false,
      currentWeather: false,
      measuredVisibility: false,
      stationNowcasts: false,
      districtWarnings: false,
      awsArgTelemetry: false,
      forecasts: false,
      automatedServerPolling: true,
      commercialRedistribution: true,
      isOfficialAuthority: false,
      pollingIntervalMinutes: 15,
      rateLimitNote:
        "Bound by subscribed commercial API tier; free developer tiers prohibit commercial automated polling.",
    };
  }

  public async getHealth(nowIso?: string): Promise<ProviderHealth> {
    const missing = this.getMissingCredentials();
    if (missing.length > 0) {
      return {
        providerId: this.providerId,
        providerName: this.providerName,
        domain: "RAILWAY",
        state: "NOT_CONFIGURED",
        availability: "UNAVAILABLE",
        isSimulated: false,
        isLiveVerified: false,
        lastSuccessAtIso: null,
        lastFailureAtIso: this.lastFailureAtIso,
        lastErrorCode: "PROVIDER_NOT_CONFIGURED",
        consecutiveFailures: this.consecutiveFailures,
        staleAfterMinutes: DEFAULT_STALE_MINUTES,
        missingCredentials: missing,
        disclaimer:
          "Commercial railway API credentials are missing. Not affiliated with CRIS/IRCTC; paid tier required for production polling.",
      };
    }

    const refMs = Date.parse(nowIso ?? this.nowIsoFn());
    const lastSuccessMs = this.lastSuccessAtIso
      ? Date.parse(this.lastSuccessAtIso)
      : Number.NaN;
    const isStale =
      !Number.isNaN(lastSuccessMs) &&
      (refMs - lastSuccessMs) / 60_000 > DEFAULT_STALE_MINUTES;

    const state: ProviderHealth["state"] =
      this.consecutiveFailures >= 3
        ? "UNAVAILABLE"
        : this.lastSuccessAtIso && !isStale && this.consecutiveFailures === 0
          ? "HEALTHY"
          : "DEGRADED";

    return {
      providerId: this.providerId,
      providerName: this.providerName,
      domain: "RAILWAY",
      state,
      availability:
        state === "HEALTHY"
          ? "AVAILABLE"
          : isStale
            ? "STALE"
            : state === "UNAVAILABLE"
              ? "UNAVAILABLE"
              : "DEGRADED",
      isSimulated: false,
      isLiveVerified: this.isLiveVerified,
      lastSuccessAtIso: this.lastSuccessAtIso,
      lastFailureAtIso: this.lastFailureAtIso,
      lastErrorCode: this.lastErrorCode,
      consecutiveFailures: this.consecutiveFailures,
      staleAfterMinutes: DEFAULT_STALE_MINUTES,
      missingCredentials: [],
      disclaimer:
        "Third-party commercial aggregator feed (not official Indian Railways/CRIS/IRCTC authority). Treat ETAs as guidance.",
    };
  }

  private async requestJson(path: string): Promise<unknown> {
    const missing = this.getMissingCredentials();
    if (missing.length > 0) {
      throw notConfiguredError(this.providerName, missing);
    }

    try {
      const json = await providerFetchJson(`${this.baseUrl}${path}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          [this.authHeaderName]: this.apiKey!,
        },
        timeoutMs: this.timeoutMs,
        maxRetries: this.maxRetries,
        fetchImpl: this.fetchImpl,
        sleepImpl: this.sleepImpl,
      });
      this.lastSuccessAtIso = this.nowIsoFn();
      this.lastErrorCode = null;
      this.consecutiveFailures = 0;
      return json;
    } catch (err) {
      this.lastFailureAtIso = this.nowIsoFn();
      this.consecutiveFailures += 1;
      this.lastErrorCode =
        err instanceof ProviderHttpError ? err.code : "PROVIDER_UPSTREAM_ERROR";
      throw err;
    }
  }

  public async getTrainRunningStatus(
    trainNumber: string,
    journeyDate?: string,
  ): Promise<NormalizedTrainRunningObservation | null> {
    const qs = journeyDate ? `?date=${encodeURIComponent(journeyDate)}` : "";
    const raw = await this.requestJson(
      `/v1/trains/${encodeURIComponent(trainNumber)}/live${qs}`,
    );
    const parsed = externalRunningStatusSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderHttpError(
        "Commercial railway provider returned invalid running-status schema.",
        {
          statusCode: 502,
          code: "PROVIDER_SCHEMA_ERROR",
          retryable: false,
        },
      );
    }

    const d = parsed.data;
    const ingestedAtIso = this.nowIsoFn();
    const observedAtIso = !Number.isNaN(Date.parse(d.observedAtIso))
      ? new Date(d.observedAtIso).toISOString()
      : ingestedAtIso;
    const hasCoords =
      typeof d.latitude === "number" && typeof d.longitude === "number";

    return {
      trainId: d.trainId ?? `tr-${d.trainNumber}`,
      trainNumber: d.trainNumber,
      corridorId: d.corridorId,
      statusCode: d.statusCode,
      delayMinutes: d.delayMinutes,
      delayClassification:
        d.delayMinutes !== null ? "PROVIDER_REPORTED" : "MISSING_OR_STALE",
      positionPrecision: hasCoords
        ? "EXACT_GPS"
        : d.lastReportedStationCode
          ? "LAST_REPORTED_STATION"
          : "UNKNOWN",
      lastReportedStationCode: d.lastReportedStationCode,
      nextStationCode: d.nextStationCode,
      latitude: hasCoords ? d.latitude : undefined,
      longitude: hasCoords ? d.longitude : undefined,
      isCancelled: d.isCancelled,
      isDiverted: d.isDiverted,
      diversionReason: d.diversionReason,
      eventAction: classifyEventAction(
        d.isCancelled,
        d.isDiverted,
        d.delayMinutes,
      ),
      stopUpdates: d.stops,
      provenance: {
        sourceProvider: this.providerId,
        sourceType: "live_api",
        sourceRecordId: d.sourceRecordId,
        observedAtIso,
        ingestedAtIso,
        locationRef: d.lastReportedStationCode ?? d.trainNumber,
        dataType: "train_running_status",
        unit: "minutes",
        quality: d.delayMinutes !== null ? "MEDIUM" : "LOW",
        freshnessAgeMinutes: computeFreshnessMinutes(observedAtIso, ingestedAtIso),
        observationKind: "REPORTED",
        isSimulated: false,
        isLiveVerified: true,
        schemaVersion: PROVIDER_SCHEMA_VERSION,
        disclaimer:
          "Commercial aggregator report; not an official CRIS/NTES feed.",
      },
    };
  }

  public async listDisruptionObservations(
    filter?: Pick<TrainQueryFilter, "corridorId">,
  ): Promise<NormalizedTrainRunningObservation[]> {
    const qs = filter?.corridorId
      ? `?corridorId=${encodeURIComponent(filter.corridorId)}`
      : "";
    const raw = await this.requestJson(`/v1/disruptions${qs}`);
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown[] }).data)
        ? (raw as { data: unknown[] }).data
        : [];
    const results: NormalizedTrainRunningObservation[] = [];
    const ingestedAtIso = this.nowIsoFn();
    for (const entry of list) {
      const parsed = externalRunningStatusSchema.safeParse(entry);
      if (!parsed.success) continue;
      const d = parsed.data;
      const observedAtIso = !Number.isNaN(Date.parse(d.observedAtIso))
        ? new Date(d.observedAtIso).toISOString()
        : ingestedAtIso;
      const hasCoords =
        typeof d.latitude === "number" && typeof d.longitude === "number";
      results.push({
        trainId: d.trainId ?? `tr-${d.trainNumber}`,
        trainNumber: d.trainNumber,
        corridorId: d.corridorId,
        statusCode: d.statusCode,
        delayMinutes: d.delayMinutes,
        delayClassification:
          d.delayMinutes !== null ? "PROVIDER_REPORTED" : "MISSING_OR_STALE",
        positionPrecision: hasCoords
          ? "EXACT_GPS"
          : d.lastReportedStationCode
            ? "LAST_REPORTED_STATION"
            : "UNKNOWN",
        lastReportedStationCode: d.lastReportedStationCode,
        nextStationCode: d.nextStationCode,
        latitude: hasCoords ? d.latitude : undefined,
        longitude: hasCoords ? d.longitude : undefined,
        isCancelled: d.isCancelled,
        isDiverted: d.isDiverted,
        diversionReason: d.diversionReason,
        eventAction: classifyEventAction(
          d.isCancelled,
          d.isDiverted,
          d.delayMinutes,
        ),
        stopUpdates: d.stops,
        provenance: {
          sourceProvider: this.providerId,
          sourceType: "live_api",
          sourceRecordId: d.sourceRecordId,
          observedAtIso,
          ingestedAtIso,
          locationRef: d.lastReportedStationCode ?? d.trainNumber,
          dataType: "train_disruption",
          unit: "minutes",
          quality: d.delayMinutes !== null ? "MEDIUM" : "LOW",
          freshnessAgeMinutes: computeFreshnessMinutes(observedAtIso, ingestedAtIso),
          observationKind: "REPORTED",
          isSimulated: false,
          isLiveVerified: true,
          schemaVersion: PROVIDER_SCHEMA_VERSION,
        },
      });
    }
    return results;
  }

  public async listStations(): Promise<Station[]> {
    throw new ProviderHttpError(
      "Station master sync endpoint not configured for this commercial aggregator.",
      { statusCode: 501, code: "PROVIDER_NOT_CONFIGURED", retryable: false },
    );
  }
  public async getStationByCode(): Promise<Station | null> {
    throw new ProviderHttpError(
      "Station lookup endpoint not configured for this commercial aggregator.",
      { statusCode: 501, code: "PROVIDER_NOT_CONFIGURED", retryable: false },
    );
  }
  public async listTrains(): Promise<Train[]> {
    throw new ProviderHttpError(
      "Train catalog endpoint not configured for this commercial aggregator.",
      { statusCode: 501, code: "PROVIDER_NOT_CONFIGURED", retryable: false },
    );
  }
  public async getTrainById(): Promise<Train | null> {
    throw new ProviderHttpError(
      "Train detail endpoint not configured for this commercial aggregator.",
      { statusCode: 501, code: "PROVIDER_NOT_CONFIGURED", retryable: false },
    );
  }
  public async listWeatherObservations(): Promise<WeatherObservation[]> {
    return [];
  }
  public async getWeatherByStation(): Promise<WeatherObservation | null> {
    return null;
  }
  public async listDelayObservations(): Promise<DelayObservation[]> {
    return [];
  }
  public async listSampleJourneys(): Promise<Journey[]> {
    return [];
  }
  public async getJourneyById(): Promise<Journey | null> {
    return null;
  }
}
