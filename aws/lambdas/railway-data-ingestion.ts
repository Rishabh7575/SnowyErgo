import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  EventBridgeClient,
  PutEventsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ScheduledEvent } from "aws-lambda";
import {
  FOGROUTE_EVENT_SOURCE,
  FOGROUTE_EVENT_TYPES,
  type TrainDisruptionDetectedDetail,
} from "../../src/lib/aws/events";
import {
  CommercialRailApiProvider,
  CrisPravahRailwayProvider,
  mapWithConcurrency,
  ProviderHttpError,
  type RailwayDataProvider,
} from "../../src/lib/providers";
import {
  PROVIDER_SCHEMA_VERSION,
  type NormalizedTrainRunningObservation,
} from "../../src/lib/types";
import { logStructured, sanitizeErrorMessage } from "../shared/logger";

const SERVICE = "RailwayDataIngestion";
const OBSERVATION_TTL_SECONDS = 14 * 24 * 60 * 60;
const PROCESSED_EVENT_TTL_SECONDS = 14 * 24 * 60 * 60;
const DISRUPTION_THRESHOLD_MINS = 25;
const INGESTION_CONCURRENCY = 2;

export interface RailwayIngestionDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  eventBridgeClient: Pick<EventBridgeClient, "send">;
  observationsTable: string;
  providerHealthTable: string;
  processedEventsTable: string;
  journeysTable: string;
  eventBusName: string;
  provider: RailwayDataProvider;
  nowIso?: () => string;
}

function getDefaultProvider(): RailwayDataProvider {
  const kind = process.env.RAILWAY_PROVIDER ?? "commercial_rail";
  if (kind === "cris_pravah") {
    return new CrisPravahRailwayProvider({
      baseUrl: process.env.CRIS_PRAVAH_BASE_URL,
      clientId: process.env.CRIS_PRAVAH_CLIENT_ID,
      clientSecret: process.env.CRIS_PRAVAH_CLIENT_SECRET,
      timeoutMs: Number(process.env.PROVIDER_REQUEST_TIMEOUT_MS ?? 8000),
      maxRetries: Number(process.env.PROVIDER_MAX_RETRIES ?? 2),
    });
  }
  return new CommercialRailApiProvider({
    providerName: process.env.RAILWAY_COMMERCIAL_PROVIDER_NAME,
    baseUrl: process.env.RAILWAY_API_BASE_URL,
    apiKey: process.env.RAILWAY_API_KEY,
    authHeaderName: process.env.RAILWAY_AUTH_HEADER_NAME,
    timeoutMs: Number(process.env.PROVIDER_REQUEST_TIMEOUT_MS ?? 8000),
    maxRetries: Number(process.env.PROVIDER_MAX_RETRIES ?? 2),
  });
}

function getDefaultDeps(): RailwayIngestionDeps {
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION;
  return {
    docClient: DynamoDBDocumentClient.from(new DynamoDBClient({ region })),
    eventBridgeClient: new EventBridgeClient({ region }),
    observationsTable:
      process.env.PROVIDER_OBSERVATIONS_TABLE ?? "FogRouteProviderObservations",
    providerHealthTable:
      process.env.PROVIDER_HEALTH_TABLE ?? "FogRouteProviderHealth",
    processedEventsTable:
      process.env.PROCESSED_EVENTS_TABLE ?? "FogRouteProcessedEvents",
    journeysTable: process.env.JOURNEYS_TABLE ?? "FogRouteJourneys",
    eventBusName: process.env.EVENT_BUS_NAME ?? "FogRouteEventBus",
    provider: getDefaultProvider(),
  };
}

function buildStateFingerprint(obs: NormalizedTrainRunningObservation): string {
  // Suppress repeated EventBridge alerts when provider repeatedly reports identical state
  const delayBucket =
    obs.delayMinutes === null ? "null" : String(Math.floor(obs.delayMinutes / 10) * 10);
  return `${obs.trainId}|${obs.eventAction}|${obs.statusCode}|d${delayBucket}|c${obs.isCancelled ? 1 : 0}|v${obs.isDiverted ? 1 : 0}`;
}

async function listActiveTrackedTrainNumbers(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  journeysTable: string,
): Promise<string[]> {
  const trainNumbers = new Set<string>();
  let lastKey: Record<string, unknown> | undefined;
  do {
    const res = await docClient.send(
      new QueryCommand({
        TableName: journeysTable,
        IndexName: "ByStatus",
        KeyConditionExpression: "#status = :active",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":active": "ACTIVE" },
        ...(lastKey ? { ExclusiveStartKey: lastKey } : {}),
      }),
    );
    for (const item of res.Items ?? []) {
      const legs = (item as { legs?: Array<{ trainNumber?: string }> }).legs ?? [];
      for (const leg of legs) {
        if (leg.trainNumber) trainNumbers.add(leg.trainNumber);
      }
    }
    lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);
  return [...trainNumbers];
}

async function persistHealth(
  deps: RailwayIngestionDeps,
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

export function createRailwayIngestionHandler(deps: RailwayIngestionDeps) {
  return async function railwayDataIngestion(event: ScheduledEvent) {
    const nowIso = deps.nowIso ? deps.nowIso() : new Date().toISOString();
    const nowEpoch = Math.floor(Date.parse(nowIso) / 1000);

    const healthBefore = await deps.provider.getHealth(nowIso);
    if (healthBefore.state === "NOT_CONFIGURED") {
      await persistHealth(deps, nowIso);
      logStructured("WARN", SERVICE, "Railway provider not configured; skipping poll", {
        providerId: deps.provider.providerId,
        missingCredentials: healthBefore.missingCredentials,
      });
      return {
        status: "SKIPPED_NOT_CONFIGURED" as const,
        observationsStored: 0,
        duplicatesSkipped: 0,
        eventsPublished: 0,
      };
    }

    const trainNumbers = await listActiveTrackedTrainNumbers(
      deps.docClient,
      deps.journeysTable,
    );

    const observations: NormalizedTrainRunningObservation[] = [];
    try {
      const perTrain = await mapWithConcurrency(
        trainNumbers,
        INGESTION_CONCURRENCY,
        async (num) => deps.provider.getTrainRunningStatus(num),
      );
      for (const obs of perTrain) {
        if (obs) observations.push(obs);
      }
    } catch (err) {
      await persistHealth(deps, nowIso);
      logStructured("ERROR", SERVICE, "Railway ingestion sweep failed", {
        providerId: deps.provider.providerId,
        code: err instanceof ProviderHttpError ? err.code : "PROVIDER_UPSTREAM_ERROR",
        error: sanitizeErrorMessage(err),
      });
      throw err;
    }

    let observationsStored = 0;
    let duplicatesSkipped = 0;
    const entries: Array<{
      Source: string;
      DetailType: string;
      EventBusName: string;
      Detail: string;
    }> = [];

    for (const obs of observations) {
      const observationKey = `rail#${obs.trainId}`;
      try {
        // Out-of-order & duplicate guard: write only if this exact observedAtIso does not already exist
        await deps.docClient.send(
          new PutCommand({
            TableName: deps.observationsTable,
            Item: {
              observationKey,
              observedAtIso: obs.provenance.observedAtIso,
              stationCode: obs.lastReportedStationCode ?? "UNKNOWN",
              domain: "RAILWAY",
              trainId: obs.trainId,
              trainNumber: obs.trainNumber,
              corridorId: obs.corridorId ?? null,
              statusCode: obs.statusCode,
              delayMinutes: obs.delayMinutes,
              delayClassification: obs.delayClassification,
              positionPrecision: obs.positionPrecision,
              isCancelled: obs.isCancelled,
              isDiverted: obs.isDiverted,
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

      const shouldNotify =
        obs.isCancelled ||
        obs.isDiverted ||
        (obs.delayMinutes !== null && obs.delayMinutes >= DISRUPTION_THRESHOLD_MINS);
      if (!shouldNotify) continue;

      const fingerprint = buildStateFingerprint(obs);
      try {
        await deps.docClient.send(
          new PutCommand({
            TableName: deps.processedEventsTable,
            Item: {
              eventKey: `ingested-state#${fingerprint}`,
              service: SERVICE,
              processedAtIso: nowIso,
              expiresAtEpoch: nowEpoch + PROCESSED_EVENT_TTL_SECONDS,
            },
            ConditionExpression: "attribute_not_exists(eventKey)",
          }),
        );
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
          duplicatesSkipped += 1;
          continue;
        }
        throw err;
      }

      const detail: TrainDisruptionDetectedDetail = {
        eventId: `ing-${event.id}-${obs.trainId}-${obs.provenance.observedAtIso}`,
        trainId: obs.trainId,
        trainNumber: obs.trainNumber,
        corridorId: obs.corridorId ?? "cor-unknown",
        delayMinutes: obs.delayMinutes ?? 0,
        statusCode: obs.statusCode,
        observedAtIso: obs.provenance.observedAtIso,
        isSimulated: obs.provenance.isSimulated,
        sourceProvider: obs.provenance.sourceProvider,
        schemaVersion: PROVIDER_SCHEMA_VERSION,
        observationKind: obs.provenance.observationKind,
        delayClassification: obs.delayClassification,
        eventAction: obs.eventAction,
        isCancelled: obs.isCancelled,
        isDiverted: obs.isDiverted,
      };

      entries.push({
        Source: FOGROUTE_EVENT_SOURCE,
        DetailType: FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
        EventBusName: deps.eventBusName,
        Detail: JSON.stringify(detail),
      });
    }

    let totalFailed = 0;
    for (let i = 0; i < entries.length; i += 10) {
      const putRes = await deps.eventBridgeClient.send(
        new PutEventsCommand({ Entries: entries.slice(i, i + 10) }),
      );
      const failed = putRes.FailedEntryCount ?? 0;
      if (failed > 0) {
        totalFailed += failed;
        logStructured("ERROR", SERVICE, "EventBridge PutEvents batch failed", {
          failedCount: failed,
        });
      }
    }

    await persistHealth(deps, nowIso);

    if (totalFailed > 0) {
      throw new Error(
        `Failed to publish ${totalFailed} ingested TrainDisruptionDetected event(s).`,
      );
    }

    logStructured("INFO", SERVICE, "Completed railway ingestion sweep", {
      providerId: deps.provider.providerId,
      trackedTrains: trainNumbers.length,
      observationsStored,
      duplicatesSkipped,
      eventsPublished: entries.length,
    });

    return {
      status: "COMPLETED" as const,
      observationsStored,
      duplicatesSkipped,
      eventsPublished: entries.length,
    };
  };
}

let cachedHandler:
  | ReturnType<typeof createRailwayIngestionHandler>
  | undefined;

export async function handler(event: ScheduledEvent) {
  if (!cachedHandler) {
    cachedHandler = createRailwayIngestionHandler(getDefaultDeps());
  }
  return cachedHandler(event);
}
