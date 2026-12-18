import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import type { ScheduledEvent } from "aws-lambda";
import {
  ImdOfficialWeatherProvider,
  ProviderHttpError,
  type WeatherDataProvider,
} from "../../src/lib/providers";
import {
  PROVIDER_SCHEMA_VERSION,
  type NormalizedWeatherObservation,
} from "../../src/lib/types";
import { logStructured, sanitizeErrorMessage } from "../shared/logger";

const SERVICE = "WeatherDataIngestion";
const OBSERVATION_TTL_SECONDS = 14 * 24 * 60 * 60;

export interface WeatherIngestionDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  observationsTable: string;
  providerHealthTable: string;
  provider: WeatherDataProvider;
  stationIds?: readonly string[];
  nowIso?: () => string;
}

function getDefaultDeps(): WeatherIngestionDeps {
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION;
  const stationIds = (process.env.IMD_STATION_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    docClient: DynamoDBDocumentClient.from(new DynamoDBClient({ region })),
    observationsTable:
      process.env.PROVIDER_OBSERVATIONS_TABLE ?? "FogRouteProviderObservations",
    providerHealthTable:
      process.env.PROVIDER_HEALTH_TABLE ?? "FogRouteProviderHealth",
    provider: new ImdOfficialWeatherProvider({
      baseUrl: process.env.IMD_API_BASE_URL,
      tokenUrl: process.env.IMD_OAUTH_TOKEN_URL,
      apiKey: process.env.IMD_API_KEY,
      clientId: process.env.IMD_OAUTH_CLIENT_ID,
      clientSecret: process.env.IMD_OAUTH_CLIENT_SECRET,
      timeoutMs: Number(process.env.PROVIDER_REQUEST_TIMEOUT_MS ?? 8000),
      maxRetries: Number(process.env.PROVIDER_MAX_RETRIES ?? 2),
    }),
    stationIds: stationIds.length > 0 ? stationIds : undefined,
  };
}

async function persistHealth(
  deps: WeatherIngestionDeps,
  nowIso: string,
): Promise<void> {
  const health = await deps.provider.getHealth(nowIso);
  await deps.docClient.send(
    new PutCommand({
      TableName: deps.providerHealthTable,
      Item: {
        providerId: health.providerId,
        domain: health.domain,
        providerName: health.providerName,
        state: health.state,
        availability: health.availability,
        isSimulated: health.isSimulated,
        isLiveVerified: health.isLiveVerified,
        lastSuccessAtIso: health.lastSuccessAtIso,
        lastFailureAtIso: health.lastFailureAtIso,
        lastErrorCode: health.lastErrorCode,
        consecutiveFailures: health.consecutiveFailures,
        staleAfterMinutes: health.staleAfterMinutes,
        missingCredentials: health.missingCredentials,
        updatedAtIso: nowIso,
        schemaVersion: PROVIDER_SCHEMA_VERSION,
      },
    }),
  );
}

export function createWeatherIngestionHandler(deps: WeatherIngestionDeps) {
  return async function weatherDataIngestion(_event: ScheduledEvent) {
    const nowIso = deps.nowIso ? deps.nowIso() : new Date().toISOString();
    const nowEpoch = Math.floor(Date.parse(nowIso) / 1000);

    const healthBefore = await deps.provider.getHealth(nowIso);
    if (healthBefore.state === "NOT_CONFIGURED") {
      await persistHealth(deps, nowIso);
      logStructured("WARN", SERVICE, "Weather provider not configured; skipping poll", {
        providerId: deps.provider.providerId,
        missingCredentials: healthBefore.missingCredentials,
      });
      return {
        status: "SKIPPED_NOT_CONFIGURED" as const,
        observationsStored: 0,
        duplicatesSkipped: 0,
      };
    }

    let combined: NormalizedWeatherObservation[] = [];
    try {
      const [current, nowcasts, warnings] = await Promise.all([
        deps.provider.getCurrentObservations(deps.stationIds),
        deps.provider.getStationNowcasts(deps.stationIds),
        deps.provider.getDistrictWarnings(),
      ]);
      combined = [...current, ...nowcasts, ...warnings];
    } catch (err) {
      await persistHealth(deps, nowIso);
      logStructured("ERROR", SERVICE, "Weather ingestion sweep failed", {
        providerId: deps.provider.providerId,
        code: err instanceof ProviderHttpError ? err.code : "PROVIDER_UPSTREAM_ERROR",
        error: sanitizeErrorMessage(err),
      });
      throw err;
    }

    let observationsStored = 0;
    let duplicatesSkipped = 0;

    for (const obs of combined) {
      const observationKey = `weather#${obs.provenance.dataType}#${obs.stationId}`;
      try {
        await deps.docClient.send(
          new PutCommand({
            TableName: deps.observationsTable,
            Item: {
              observationKey,
              observedAtIso: obs.provenance.observedAtIso,
              stationCode: obs.stationCode ?? obs.stationId,
              domain: "WEATHER",
              observationKind: obs.observationKind,
              temperatureC: obs.temperatureC,
              dewPointC: obs.dewPointC,
              humidityPercent: obs.humidityPercent,
              windSpeedKmh: obs.windSpeedKmh,
              rainfallMm24h: obs.rainfallMm24h,
              measuredVisibilityMeters: obs.measuredVisibilityMeters,
              reportedFogCategory: obs.reportedFogCategory,
              weatherDescription: obs.weatherDescription,
              warningLevel: obs.warningLevel,
              warningSummary: obs.warningSummary,
              validUntilIso: obs.validUntilIso ?? null,
              provenance: obs.provenance,
              schemaVersion: PROVIDER_SCHEMA_VERSION,
              expiresAtEpoch: nowEpoch + OBSERVATION_TTL_SECONDS,
            },
            ConditionExpression:
              "attribute_not_exists(observationKey) OR attribute_not_exists(observedAtIso)",
          }),
        );
        observationsStored += 1;
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
          duplicatesSkipped += 1;
          continue;
        }
        throw err;
      }
    }

    await persistHealth(deps, nowIso);

    logStructured("INFO", SERVICE, "Completed weather ingestion sweep", {
      providerId: deps.provider.providerId,
      observationsStored,
      duplicatesSkipped,
    });

    return {
      status: "COMPLETED" as const,
      observationsStored,
      duplicatesSkipped,
    };
  };
}

let cachedHandler:
  | ReturnType<typeof createWeatherIngestionHandler>
  | undefined;

export async function handler(event: ScheduledEvent) {
  if (!cachedHandler) {
    cachedHandler = createWeatherIngestionHandler(getDefaultDeps());
  }
  return cachedHandler(event);
}
