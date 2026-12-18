import {
  getMissingImdCredentials,
  getMissingRailwayCredentials,
  resolveRuntimeMode,
  type ServerEnv,
} from "@/lib/aws/env";
import type {
  ProviderCapability,
  ProviderHealth,
  RuntimeReadinessReport,
} from "@/lib/types";
import { ImdOfficialWeatherProvider } from "./imd-weather-provider";
import type {
  RailwayDataProvider,
  WeatherDataProvider,
} from "./provider-contracts";
import {
  CommercialRailApiProvider,
  CrisPravahRailwayProvider,
} from "./railway-authorized-provider";
import { SeededWinterRailProvider } from "./seeded-winter-rail-provider";

export function getSeededRailwayHealth(): ProviderHealth {
  return {
    providerId: "seeded-winter-rail",
    providerName: "SeededWinterRailProvider (Simulated)",
    domain: "RAILWAY",
    state: "SIMULATED",
    availability: "AVAILABLE",
    isSimulated: true,
    isLiveVerified: false,
    lastSuccessAtIso: null,
    lastFailureAtIso: null,
    lastErrorCode: null,
    consecutiveFailures: 0,
    staleAfterMinutes: 60,
    missingCredentials: [],
    disclaimer:
      "Curated Northern/Eastern India winter-fog demonstration dataset. NOT live Indian Railways telemetry.",
  };
}

export function getSeededWeatherHealth(): ProviderHealth {
  return {
    providerId: "seeded-winter-weather",
    providerName: "SeededWinterWeather (Simulated)",
    domain: "WEATHER",
    state: "SIMULATED",
    availability: "AVAILABLE",
    isSimulated: true,
    isLiveVerified: false,
    lastSuccessAtIso: null,
    lastFailureAtIso: null,
    lastErrorCode: null,
    consecutiveFailures: 0,
    staleAfterMinutes: 90,
    missingCredentials: [],
    disclaimer:
      "Simulated corridor fog and visibility values for local demos only. NOT IMD observations.",
  };
}

export interface ConfiguredProvidersResult {
  runtimeMode: ReturnType<typeof resolveRuntimeMode>;
  railwayProvider: SeededWinterRailProvider | RailwayDataProvider;
  weatherProvider: ImdOfficialWeatherProvider | null;
  readiness: RuntimeReadinessReport;
}

/**
 * Evaluates whether the server environment satisfies strict readiness for
 * LOCAL_DEMO, AWS_STAGING, or AWS_LIVE.
 *
 * AWS_LIVE fails readiness if either railway or weather provider is seeded,
 * missing credentials, or unverified (e.g., CRIS Project Pravah without verified
 * partner endpoint contract).
 */
export function evaluateRuntimeReadiness(env: ServerEnv): RuntimeReadinessReport {
  const runtimeMode = resolveRuntimeMode(env);
  const blockers: string[] = [];

  const missingRailCreds = getMissingRailwayCredentials(env);
  const missingWeatherCreds =
    env.WEATHER_PROVIDER === "imd_official"
      ? getMissingImdCredentials(env)
      : [];

  let railwayReady = false;
  if (env.RAILWAY_PROVIDER === "seeded") {
    if (runtimeMode === "AWS_LIVE") {
      blockers.push(
        "AWS_LIVE forbids RAILWAY_PROVIDER=seeded. Configure cris_pravah or commercial_rail with valid credentials.",
      );
    } else {
      railwayReady = true;
    }
  } else if (env.RAILWAY_PROVIDER === "cris_pravah") {
    if (missingRailCreds.length > 0) {
      blockers.push(
        `CRIS Project Pravah missing credentials: ${missingRailCreds.join(", ")}.`,
      );
    }
    blockers.push(
      "CRIS Project Pravah requires verified partner gateway schema and MoU sign-off before AWS_LIVE.",
    );
  } else if (env.RAILWAY_PROVIDER === "commercial_rail") {
    if (missingRailCreds.length > 0) {
      blockers.push(
        `Commercial railway provider missing credentials: ${missingRailCreds.join(", ")}.`,
      );
    } else {
      railwayReady = true;
    }
  }

  let weatherReady = false;
  if (env.WEATHER_PROVIDER === "seeded") {
    if (runtimeMode === "AWS_LIVE") {
      blockers.push(
        "AWS_LIVE forbids WEATHER_PROVIDER=seeded. Configure WEATHER_PROVIDER=imd_official with IMD API credentials.",
      );
    } else {
      weatherReady = true;
    }
  } else if (env.WEATHER_PROVIDER === "imd_official") {
    if (missingWeatherCreds.length > 0) {
      blockers.push(
        `IMD official weather provider missing credentials: ${missingWeatherCreds.join(", ")}.`,
      );
    } else {
      weatherReady = true;
    }
  }

  return {
    runtimeMode,
    readyForLive:
      runtimeMode === "AWS_LIVE" &&
      blockers.length === 0 &&
      railwayReady &&
      weatherReady,
    railwayProviderId:
      env.RAILWAY_PROVIDER === "cris_pravah"
        ? "cris-pravah"
        : env.RAILWAY_PROVIDER === "commercial_rail"
          ? "commercial-rail-api"
          : "seeded-winter-rail",
    weatherProviderId:
      env.WEATHER_PROVIDER === "imd_official"
        ? "imd-official"
        : "seeded-winter-weather",
    railwayReady,
    weatherReady,
    blockers,
  };
}

export function createConfiguredProviders(
  env: ServerEnv,
): ConfiguredProvidersResult {
  const runtimeMode = resolveRuntimeMode(env);
  const readiness = evaluateRuntimeReadiness(env);

  let railwayProvider: SeededWinterRailProvider | RailwayDataProvider;
  if (env.RAILWAY_PROVIDER === "cris_pravah") {
    railwayProvider = new CrisPravahRailwayProvider({
      baseUrl: env.CRIS_PRAVAH_BASE_URL,
      clientId: env.CRIS_PRAVAH_CLIENT_ID,
      clientSecret: env.CRIS_PRAVAH_CLIENT_SECRET,
      timeoutMs: env.PROVIDER_REQUEST_TIMEOUT_MS,
      maxRetries: env.PROVIDER_MAX_RETRIES,
    });
  } else if (env.RAILWAY_PROVIDER === "commercial_rail") {
    railwayProvider = new CommercialRailApiProvider({
      providerName: env.RAILWAY_COMMERCIAL_PROVIDER_NAME,
      baseUrl: env.RAILWAY_API_BASE_URL,
      apiKey: env.RAILWAY_API_KEY,
      authHeaderName: env.RAILWAY_AUTH_HEADER_NAME,
      timeoutMs: env.PROVIDER_REQUEST_TIMEOUT_MS,
      maxRetries: env.PROVIDER_MAX_RETRIES,
    });
  } else {
    railwayProvider = new SeededWinterRailProvider();
  }

  const weatherProvider: ImdOfficialWeatherProvider | null =
    env.WEATHER_PROVIDER === "imd_official"
      ? new ImdOfficialWeatherProvider({
          baseUrl: env.IMD_API_BASE_URL,
          tokenUrl: env.IMD_OAUTH_TOKEN_URL,
          apiKey: env.IMD_API_KEY,
          clientId: env.IMD_OAUTH_CLIENT_ID,
          clientSecret: env.IMD_OAUTH_CLIENT_SECRET,
          timeoutMs: env.PROVIDER_REQUEST_TIMEOUT_MS,
          maxRetries: env.PROVIDER_MAX_RETRIES,
        })
      : null;

  return {
    runtimeMode,
    railwayProvider,
    weatherProvider,
    readiness,
  };
}

export async function collectProviderHealthSnapshot(
  env: ServerEnv,
): Promise<{
  readiness: RuntimeReadinessReport;
  railway: ProviderHealth;
  weather: ProviderHealth;
  capabilities: {
    railway: ProviderCapability | null;
    weather: ProviderCapability | null;
  };
}> {
  const { railwayProvider, weatherProvider, readiness } =
    createConfiguredProviders(env);

  const railway: ProviderHealth =
    "getHealth" in railwayProvider
      ? await railwayProvider.getHealth()
      : getSeededRailwayHealth();

  const weather: ProviderHealth = weatherProvider
    ? await weatherProvider.getHealth()
    : getSeededWeatherHealth();

  const railCap =
    "getCapabilities" in railwayProvider
      ? railwayProvider.getCapabilities()
      : null;
  const weatherCap = weatherProvider ? weatherProvider.getCapabilities() : null;

  return {
    readiness,
    railway,
    weather,
    capabilities: {
      railway: railCap,
      weather: weatherCap,
    },
  };
}

export type { RailwayDataProvider, WeatherDataProvider };
