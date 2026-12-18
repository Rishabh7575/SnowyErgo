import { z } from "zod";
import {
  PROVIDER_SCHEMA_VERSION,
  type NormalizedWeatherObservation,
  type ProviderCapability,
  type ProviderHealth,
  type ProviderObservationKind,
} from "@/lib/types";
import {
  ProviderHttpError,
  providerFetchJson,
  type ProviderFetchOptions,
} from "./http-client";
import type { WeatherDataProvider } from "./provider-contracts";

const DEFAULT_IMD_BASE_URL = "https://api.imd.gov.in";
const DEFAULT_IMD_TOKEN_URL = "https://api.imd.gov.in/api/oauth/token.php";
const IMD_DOCS_URL = "https://api.imd.gov.in/public/api_reference.html";
const DEFAULT_STALE_MINUTES = 90;

export const IMD_ENDPOINTS = {
  token: "/api/oauth/token.php",
  currentWeather: "/api/v1/current_wx",
  awsArgData: "/api/v1/aws_data",
  stationNowcast: "/api/v1/stationnowcast",
  districtWarning: "/api/v1/districtwarning",
  cityForecast: "/api/v1/cityforecast",
} as const;

const imdTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.coerce.number().positive().optional(),
  status: z.string().optional(),
});

const imdCurrentWeatherItemSchema = z
  .object({
    Station_Code: z.string().optional(),
    station_code: z.string().optional(),
    Station_Name: z.string().optional(),
    station_name: z.string().optional(),
    Station: z.string().optional(),
    station: z.string().optional(),
    Date: z.string().optional(),
    Time: z.string().optional(),
    observed_at: z.string().optional(),
    Temperature: z.coerce.number().optional(),
    temperature: z.coerce.number().optional(),
    Today_Max_temp: z.coerce.number().optional(),
    Today_Min_temp: z.coerce.number().optional(),
    Dew_Point: z.coerce.number().optional(),
    dew_point: z.coerce.number().optional(),
    Relative_Humidity: z.coerce.number().optional(),
    humidity: z.coerce.number().optional(),
    Wind_Speed: z.coerce.number().optional(),
    wind_speed: z.coerce.number().optional(),
    Rainfall_24h: z.coerce.number().optional(),
    rainfall: z.coerce.number().optional(),
    /** Numeric measured visibility ONLY — never synthesized from fog text. */
    visibility_m: z.coerce.number().nonnegative().optional(),
    visibility: z.coerce.number().nonnegative().optional(),
    Weather_Description: z.string().optional(),
    weather_desc: z.string().optional(),
  })
  .passthrough();

const imdNowcastItemSchema = z
  .object({
    Obj_id: z.string().optional(),
    Station: z.string().optional(),
    Station_Code: z.string().optional(),
    station_code: z.string().optional(),
    District: z.string().optional(),
    district: z.string().optional(),
    Date: z.string().optional(),
    Time: z.string().optional(),
    Valid_Upto: z.string().optional(),
    Cat5: z.string().optional(),
    Cat10: z.string().optional(),
    color: z.string().optional(),
    warning: z.string().optional(),
    message: z.string().optional(),
  })
  .passthrough();

const imdWarningItemSchema = z
  .object({
    id: z.string().optional(),
    Obj_id: z.string().optional(),
    District: z.string().optional(),
    district: z.string().optional(),
    Date: z.string().optional(),
    Color: z.string().optional(),
    color: z.string().optional(),
    Warning: z.string().optional(),
    warning: z.string().optional(),
    Valid_Upto: z.string().optional(),
  })
  .passthrough();

export interface ImdOfficialWeatherProviderOptions {
  baseUrl?: string;
  tokenUrl?: string;
  apiKey?: string;
  email?: string;
  password?: string;
  defaultStationIds?: readonly string[];
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  nowIso?: () => string;
}

function asArrayPayload(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.data)) return obj.data;
    if (Array.isArray(obj.results)) return obj.results;
    if (Array.isArray(obj.observations)) return obj.observations;
  }
  return [];
}

function parseObservedIso(
  dateStr: string | undefined,
  timeStr: string | undefined,
  explicitIso: string | undefined,
  fallbackIso: string,
): string {
  if (explicitIso && !Number.isNaN(Date.parse(explicitIso))) {
    return new Date(explicitIso).toISOString();
  }
  if (dateStr) {
    const candidate = timeStr
      ? `${dateStr.trim()}T${timeStr.trim()}+05:30`
      : `${dateStr.trim()}T00:00:00+05:30`;
    if (!Number.isNaN(Date.parse(candidate))) {
      return new Date(candidate).toISOString();
    }
  }
  return fallbackIso;
}

function extractFogCategoryFromText(text: string | null): string | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower.includes("very dense fog")) return "VERY_DENSE_FOG_REPORTED";
  if (lower.includes("dense fog")) return "DENSE_FOG_REPORTED";
  if (lower.includes("moderate fog")) return "MODERATE_FOG_REPORTED";
  if (lower.includes("shallow fog")) return "SHALLOW_FOG_REPORTED";
  if (lower.includes("fog")) return "FOG_REPORTED";
  if (lower.includes("mist")) return "MIST_REPORTED";
  return null;
}

function mapWarningLevel(
  raw: string | undefined,
): NormalizedWeatherObservation["warningLevel"] {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (upper.includes("RED")) return "RED";
  if (upper.includes("ORANGE")) return "ORANGE";
  if (upper.includes("YELLOW")) return "YELLOW";
  if (upper.includes("GREEN") || upper.includes("NO WARNING")) return "GREEN";
  return null;
}

function computeFreshnessMinutes(observedIso: string, nowIso: string): number {
  const diff = (Date.parse(nowIso) - Date.parse(observedIso)) / 60_000;
  return Number.isFinite(diff) && diff >= 0 ? Math.round(diff) : 0;
}

/**
 * Official India Meteorological Department (IMD) API Management Platform adapter.
 * Reference: https://api.imd.gov.in/public/api_reference.html
 *
 * Scientific & licensing guarantees:
 * - Dual header authentication (`X-API-KEY` + OAuth `Bearer <JWT>`).
 * - Never synthesizes numeric visibility from humidity, temperature, or text.
 * - Categorical fog/mist advisories remain explicitly `REPORTED` (not `MEASURED`).
 * - Never falls back to seeded weather observations when unconfigured or failing.
 */
export class ImdOfficialWeatherProvider implements WeatherDataProvider {
  public readonly providerId = "imd-official";
  public readonly providerName = "India Meteorological Department (IMD API)";
  public readonly domain = "WEATHER" as const;
  public readonly isSimulated = false;

  private readonly baseUrl: string;
  private readonly tokenUrl: string;
  private readonly apiKey?: string;
  private readonly email?: string;
  private readonly password?: string;
  private readonly timeoutMs?: number;
  private readonly maxRetries?: number;
  private readonly fetchImpl?: typeof fetch;
  private readonly sleepImpl?: (ms: number) => Promise<void>;
  private readonly nowIsoFn: () => string;

  private cachedToken: { value: string; expiresAtMs: number } | null = null;
  private lastSuccessAtIso: string | null = null;
  private lastFailureAtIso: string | null = null;
  private lastErrorCode: string | null = null;
  private consecutiveFailures = 0;

  constructor(options: ImdOfficialWeatherProviderOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_IMD_BASE_URL).replace(/\/+$/, "");
    this.tokenUrl = options.tokenUrl ?? DEFAULT_IMD_TOKEN_URL;
    this.apiKey = options.apiKey;
    this.email = options.email;
    this.password = options.password;
    this.timeoutMs = options.timeoutMs;
    this.maxRetries = options.maxRetries;
    this.fetchImpl = options.fetchImpl;
    this.sleepImpl = options.sleepImpl;
    this.nowIsoFn = options.nowIso ?? (() => new Date().toISOString());
  }

  public getMissingCredentials(): string[] {
    const missing: string[] = [];
    if (!this.apiKey) missing.push("IMD_API_KEY");
    if (!this.email) missing.push("IMD_EMAIL");
    if (!this.password) missing.push("IMD_PASSWORD");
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
      liveRunningStatus: false,
      schedulesAndRoutes: false,
      cancellationsAndDiversions: false,
      exactGpsPosition: false,
      currentWeather: true,
      // Scalar visibility is returned ONLY on specific SYNOP/AWS endpoints, not guaranteed on basic current-weather JSON
      measuredVisibility: true,
      stationNowcasts: true,
      districtWarnings: true,
      awsArgTelemetry: true,
      forecasts: true,
      automatedServerPolling: true,
      commercialRedistribution: false,
      isOfficialAuthority: true,
      pollingIntervalMinutes: 30,
      rateLimitNote:
        "No public rate-limit header published on api.imd.gov.in; poll at >=30m intervals for current weather / warnings with static IP whitelisting.",
    };
  }

  public async getHealth(nowIso?: string): Promise<ProviderHealth> {
    const missing = this.getMissingCredentials();
    const refMs = Date.parse(nowIso ?? this.nowIsoFn());
    const lastSuccessMs = this.lastSuccessAtIso
      ? Date.parse(this.lastSuccessAtIso)
      : Number.NaN;
    const isStale =
      !Number.isNaN(lastSuccessMs) &&
      (refMs - lastSuccessMs) / 60_000 > DEFAULT_STALE_MINUTES;

    if (missing.length > 0) {
      return {
        providerId: this.providerId,
        providerName: this.providerName,
        domain: "WEATHER",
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
          "IMD API credentials and static server IP whitelisting are required. FogRoute will not fabricate weather or visibility observations.",
        termsReference: IMD_DOCS_URL,
      };
    }

    let state: ProviderHealth["state"] = "DEGRADED";
    let availability: ProviderHealth["availability"] = "DEGRADED";
    if (this.consecutiveFailures >= 3) {
      state = "UNAVAILABLE";
      availability = "UNAVAILABLE";
    } else if (this.lastSuccessAtIso && !isStale && this.consecutiveFailures === 0) {
      state = "HEALTHY";
      availability = "AVAILABLE";
    } else if (isStale) {
      state = "DEGRADED";
      availability = "STALE";
    }

    return {
      providerId: this.providerId,
      providerName: this.providerName,
      domain: "WEATHER",
      state,
      availability,
      isSimulated: false,
      isLiveVerified: this.isLiveVerified,
      lastSuccessAtIso: this.lastSuccessAtIso,
      lastFailureAtIso: this.lastFailureAtIso,
      lastErrorCode: this.lastErrorCode,
      consecutiveFailures: this.consecutiveFailures,
      staleAfterMinutes: DEFAULT_STALE_MINUTES,
      missingCredentials: [],
      disclaimer:
        "Attributed to India Meteorological Department (Ministry of Earth Sciences, Govt. of India). Measured visibility is recorded strictly when explicitly supplied by the upstream endpoint.",
      termsReference: IMD_DOCS_URL,
    };
  }

  private assertConfigured(): void {
    const missing = this.getMissingCredentials();
    if (missing.length > 0) {
      throw new ProviderHttpError(
        `IMD official provider not configured; missing: ${missing.join(", ")}`,
        {
          statusCode: 503,
          code: "PROVIDER_NOT_CONFIGURED",
          retryable: false,
        },
      );
    }
  }

  private buildFetchOpts(extra: Partial<ProviderFetchOptions> = {}): ProviderFetchOptions {
    return {
      timeoutMs: this.timeoutMs,
      maxRetries: this.maxRetries,
      fetchImpl: this.fetchImpl,
      sleepImpl: this.sleepImpl,
      ...extra,
    };
  }

  private async getBearerToken(forceRefresh = false): Promise<string> {
    this.assertConfigured();
    const nowMs = Date.parse(this.nowIsoFn());
    if (
      !forceRefresh &&
      this.cachedToken &&
      this.cachedToken.expiresAtMs - 60_000 > nowMs
    ) {
      return this.cachedToken.value;
    }

    // Verified against https://api.imd.gov.in/api/oauth/token.php docs:
    // expects JSON { email, password } + X-API-KEY header.
    const raw = await providerFetchJson(
      this.tokenUrl,
      this.buildFetchOpts({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-KEY": this.apiKey!,
        },
        body: JSON.stringify({
          email: this.email,
          password: this.password,
        }),
      }),
    );

    const parsed = imdTokenResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderHttpError("IMD OAuth token response schema invalid.", {
        statusCode: 502,
        code: "PROVIDER_SCHEMA_ERROR",
        retryable: false,
      });
    }

    const ttlMs = (parsed.data.expires_in ?? 3600) * 1000;
    this.cachedToken = {
      value: parsed.data.access_token,
      expiresAtMs: nowMs + ttlMs,
    };
    return parsed.data.access_token;
  }

  private async authorizedGet(path: string, params?: URLSearchParams): Promise<unknown> {
    this.assertConfigured();
    const qs = params && params.toString() ? `?${params.toString()}` : "";
    const url = `${this.baseUrl}${path}${qs}`;
    try {
      const token = await this.getBearerToken();
      let json: unknown;
      try {
        json = await providerFetchJson(
          url,
          this.buildFetchOpts({
            method: "GET",
            headers: {
              Accept: "application/json",
              "X-API-KEY": this.apiKey!,
              Authorization: `Bearer ${token}`,
            },
          }),
        );
      } catch (innerErr) {
        // Perform at most one token refresh if a previously cached JWT expired server-side (401)
        if (
          innerErr instanceof ProviderHttpError &&
          innerErr.statusCode === 401
        ) {
          this.cachedToken = null;
          const refreshedToken = await this.getBearerToken(true);
          json = await providerFetchJson(
            url,
            this.buildFetchOpts({
              method: "GET",
              headers: {
                Accept: "application/json",
                "X-API-KEY": this.apiKey!,
                Authorization: `Bearer ${refreshedToken}`,
              },
            }),
          );
        } else {
          throw innerErr;
        }
      }
      this.lastSuccessAtIso = this.nowIsoFn();
      this.lastErrorCode = null;
      this.consecutiveFailures = 0;
      return json;
    } catch (err) {
      this.lastFailureAtIso = this.nowIsoFn();
      this.consecutiveFailures += 1;
      this.lastErrorCode =
        err instanceof ProviderHttpError ? err.code : "PROVIDER_UPSTREAM_ERROR";
      if (err instanceof ProviderHttpError && err.code === "PROVIDER_AUTH_ERROR") {
        this.cachedToken = null;
      }
      throw err;
    }
  }

  public async getCurrentObservations(
    stationIds?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]> {
    const params = new URLSearchParams();
    if (stationIds && stationIds.length > 0) {
      params.set("id", stationIds.join(","));
    }
    const raw = await this.authorizedGet(IMD_ENDPOINTS.currentWeather, params);
    return this.normalizeCurrentWeatherPayload(raw, "MEASURED", "current_wx");
  }

  public async getAwsArgObservations(
    stationIds?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]> {
    const params = new URLSearchParams();
    if (stationIds && stationIds.length > 0) {
      params.set("id", stationIds.join(","));
    }
    const raw = await this.authorizedGet(IMD_ENDPOINTS.awsArgData, params);
    return this.normalizeCurrentWeatherPayload(raw, "MEASURED", "aws_data");
  }

  public async getStationNowcasts(
    stationIds?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]> {
    const params = new URLSearchParams();
    if (stationIds && stationIds.length > 0) {
      params.set("id", stationIds.join(","));
    }
    const raw = await this.authorizedGet(IMD_ENDPOINTS.stationNowcast, params);
    const items = asArrayPayload(raw);
    const ingestedAtIso = this.nowIsoFn();
    const out: NormalizedWeatherObservation[] = [];

    for (const entry of items) {
      const parsed = imdNowcastItemSchema.safeParse(entry);
      if (!parsed.success) continue;
      const d = parsed.data;
      const stationId =
        d.Station ?? d.Station_Code ?? d.station_code ?? d.Obj_id ?? d.District ?? d.district;
      if (!stationId) continue;

      const observedAtIso = parseObservedIso(d.Date, d.Time, undefined, ingestedAtIso);
      const description = d.message ?? d.warning ?? null;
      const fogHint = d.Cat10
        ? `IMD_CAT10:${d.Cat10}`
        : d.Cat5
          ? `IMD_CAT5:${d.Cat5}`
          : extractFogCategoryFromText(description);

      out.push({
        observationId: `imd-nowcast-${stationId}-${observedAtIso}`,
        stationId,
        districtName: d.District ?? d.district,
        observationKind: "FORECAST",
        temperatureC: null,
        dewPointC: null,
        humidityPercent: null,
        windSpeedKmh: null,
        rainfallMm24h: null,
        // Categorical nowcast bands (Cat5/Cat10) are NOT numeric visibility measurements
        measuredVisibilityMeters: null,
        reportedFogCategory: fogHint,
        weatherDescription: description,
        warningLevel: mapWarningLevel(d.color ?? d.warning),
        warningSummary: d.warning ?? d.message ?? null,
        validUntilIso: d.Valid_Upto,
        provenance: {
          sourceProvider: this.providerId,
          sourceType: "live_api",
          sourceRecordId: d.Obj_id,
          observedAtIso,
          ingestedAtIso,
          locationRef: stationId,
          dataType: "station_nowcast",
          unit: "category",
          quality: "MEDIUM",
          freshnessAgeMinutes: computeFreshnessMinutes(observedAtIso, ingestedAtIso),
          observationKind: "FORECAST",
          isSimulated: false,
          isLiveVerified: true,
          sourceReferenceUrl: IMD_DOCS_URL,
          schemaVersion: PROVIDER_SCHEMA_VERSION,
          disclaimer:
            "Short-range IMD nowcast; categorical advisories are not measured visibility.",
        },
      });
    }
    return out;
  }

  public async getDistrictWarnings(
    districtCodes?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]> {
    const params = new URLSearchParams();
    if (districtCodes && districtCodes.length > 0) {
      params.set("id", districtCodes.join(","));
    }
    const raw = await this.authorizedGet(IMD_ENDPOINTS.districtWarning, params);
    const items = asArrayPayload(raw);
    const ingestedAtIso = this.nowIsoFn();
    const out: NormalizedWeatherObservation[] = [];

    for (const entry of items) {
      const parsed = imdWarningItemSchema.safeParse(entry);
      if (!parsed.success) continue;
      const d = parsed.data;
      const district = d.District ?? d.district ?? d.Obj_id;
      if (!district) continue;

      const observedAtIso = parseObservedIso(d.Date, undefined, undefined, ingestedAtIso);
      const summary = d.Warning ?? d.warning ?? null;

      out.push({
        observationId: `imd-warn-${district}-${observedAtIso}`,
        stationId: district,
        districtName: district,
        observationKind: "REPORTED",
        temperatureC: null,
        dewPointC: null,
        humidityPercent: null,
        windSpeedKmh: null,
        rainfallMm24h: null,
        measuredVisibilityMeters: null,
        reportedFogCategory: extractFogCategoryFromText(summary),
        weatherDescription: summary,
        warningLevel: mapWarningLevel(d.Color ?? d.color ?? summary ?? undefined),
        warningSummary: summary,
        validUntilIso: d.Valid_Upto,
        provenance: {
          sourceProvider: this.providerId,
          sourceType: "live_api",
          sourceRecordId: d.id,
          observedAtIso,
          ingestedAtIso,
          locationRef: district,
          dataType: "district_warning",
          unit: "alert_level",
          quality: "HIGH",
          freshnessAgeMinutes: computeFreshnessMinutes(observedAtIso, ingestedAtIso),
          observationKind: "REPORTED",
          isSimulated: false,
          isLiveVerified: true,
          sourceReferenceUrl: IMD_DOCS_URL,
          schemaVersion: PROVIDER_SCHEMA_VERSION,
        },
      });
    }
    return out;
  }

  public async getForecasts(
    stationIds?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]> {
    const params = new URLSearchParams();
    if (stationIds && stationIds.length > 0) {
      params.set("id", stationIds.join(","));
    }
    const raw = await this.authorizedGet(IMD_ENDPOINTS.cityForecast, params);
    return this.normalizeCurrentWeatherPayload(raw, "FORECAST", "cityforecast");
  }

  private normalizeCurrentWeatherPayload(
    raw: unknown,
    kind: ProviderObservationKind,
    dataType: string,
  ): NormalizedWeatherObservation[] {
    const items = asArrayPayload(raw);
    const ingestedAtIso = this.nowIsoFn();
    const out: NormalizedWeatherObservation[] = [];

    for (const entry of items) {
      const parsed = imdCurrentWeatherItemSchema.safeParse(entry);
      if (!parsed.success) continue;
      const d = parsed.data;
      const stationId =
        d.Station_Code ??
        d.station_code ??
        d.Station ??
        d.station ??
        d.Station_Name ??
        d.station_name;
      if (!stationId) continue;

      const observedAtIso = parseObservedIso(d.Date, d.Time, d.observed_at, ingestedAtIso);
      const description = d.Weather_Description ?? d.weather_desc ?? null;
      const measuredVisibilityMeters =
        typeof d.visibility_m === "number"
          ? d.visibility_m
          : typeof d.visibility === "number"
            ? d.visibility
            : null;

      out.push({
        observationId: `imd-${dataType}-${stationId}-${observedAtIso}`,
        stationId,
        observationKind: kind,
        temperatureC: d.Temperature ?? d.temperature ?? null,
        dewPointC: d.Dew_Point ?? d.dew_point ?? null,
        humidityPercent: d.Relative_Humidity ?? d.humidity ?? null,
        windSpeedKmh: d.Wind_Speed ?? d.wind_speed ?? null,
        rainfallMm24h: d.Rainfall_24h ?? d.rainfall ?? null,
        measuredVisibilityMeters,
        reportedFogCategory: extractFogCategoryFromText(description),
        weatherDescription: description,
        warningLevel: null,
        warningSummary: null,
        provenance: {
          sourceProvider: this.providerId,
          sourceType: "live_api",
          observedAtIso,
          ingestedAtIso,
          locationRef: stationId,
          dataType,
          unit: measuredVisibilityMeters !== null ? "meters+SI" : "SI",
          quality: kind === "MEASURED" ? "HIGH" : "MEDIUM",
          freshnessAgeMinutes: computeFreshnessMinutes(observedAtIso, ingestedAtIso),
          observationKind: kind,
          isSimulated: false,
          isLiveVerified: true,
          sourceReferenceUrl: IMD_DOCS_URL,
          schemaVersion: PROVIDER_SCHEMA_VERSION,
          disclaimer:
            measuredVisibilityMeters === null
              ? "Numeric visibility was not reported by the upstream IMD endpoint."
              : undefined,
        },
      });
    }

    return out;
  }
}
