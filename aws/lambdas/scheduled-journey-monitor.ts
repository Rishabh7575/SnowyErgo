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
import { SeededWinterRailProvider } from "../../src/lib/providers";
import { logStructured, sanitizeErrorMessage } from "../shared/logger";
import { sweepStalePendingOutboxEvents } from "./outbox-publisher";

const SERVICE = "ScheduledJourneyMonitor";
const DISRUPTION_THRESHOLD_MINS = 25;
const TELEMETRY_TTL_SECONDS = 7 * 24 * 60 * 60;
const PROCESSED_EVENT_TTL_SECONDS = 14 * 24 * 60 * 60;

export interface MonitorDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  eventBridgeClient: Pick<EventBridgeClient, "send">;
  journeysTable: string;
  telemetryTable: string;
  eventBusName: string;
  outboxTable?: string;
  processedEventsTable?: string;
  provider: SeededWinterRailProvider;
}

function getDefaultDeps(): MonitorDeps {
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION;
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region }));
  const eb = new EventBridgeClient({ region });

  return {
    docClient: ddb,
    eventBridgeClient: eb,
    journeysTable: process.env.JOURNEYS_TABLE ?? "FogRouteJourneys",
    telemetryTable: process.env.TELEMETRY_TABLE ?? "FogRouteTelemetry",
    eventBusName: process.env.EVENT_BUS_NAME ?? "FogRouteEventBus",
    outboxTable: process.env.OUTBOX_TABLE ?? "FogRouteOutbox",
    processedEventsTable:
      process.env.PROCESSED_EVENTS_TABLE ?? "FogRouteProcessedEvents",
    provider: new SeededWinterRailProvider(),
  };
}

async function countActiveJourneysPaginated(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  journeysTable: string,
): Promise<number> {
  let count = 0;
  let lastEvaluatedKey: Record<string, unknown> | undefined;

  do {
    const res = await docClient.send(
      new QueryCommand({
        TableName: journeysTable,
        IndexName: "ByStatus",
        KeyConditionExpression: "#status = :active",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":active": "ACTIVE" },
        ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
      }),
    );
    count += res.Items?.length ?? 0;
    lastEvaluatedKey = res.LastEvaluatedKey as
      | Record<string, unknown>
      | undefined;
  } while (lastEvaluatedKey);

  return count;
}

async function claimMonitorDisruptionEvent(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  processedEventsTable: string,
  eventKey: string,
  nowIso: string,
): Promise<boolean> {
  try {
    await docClient.send(
      new PutCommand({
        TableName: processedEventsTable,
        Item: {
          eventKey,
          service: SERVICE,
          processedAtIso: nowIso,
          expiresAtEpoch:
            Math.floor(Date.now() / 1000) + PROCESSED_EVENT_TTL_SECONDS,
        },
        ConditionExpression: "attribute_not_exists(eventKey)",
      }),
    );
    return true;
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
      return false;
    }
    throw err;
  }
}

export function createScheduledMonitorHandler(deps: MonitorDeps) {
  return async function scheduledJourneyMonitor(
    event: ScheduledEvent,
  ): Promise<{
    activeJourneysCount: number;
    telemetryWritten: number;
    disruptionsPublished: number;
    staleOutboxRecovered: number;
  }> {
    const observedAt = event.time || new Date().toISOString();
    const expiresAtEpoch =
      Math.floor(Date.now() / 1000) + TELEMETRY_TTL_SECONDS;

    logStructured("INFO", SERVICE, "Starting scheduled corridor sweep", {
      eventId: event.id,
      observedAt,
    });

    let staleOutboxRecovered = 0;
    if (deps.outboxTable) {
      try {
        const sweepRes = await sweepStalePendingOutboxEvents({
          docClient: deps.docClient,
          eventBridgeClient: deps.eventBridgeClient,
          outboxTable: deps.outboxTable,
          journeysTable: deps.journeysTable,
          eventBusName: deps.eventBusName,
        });
        staleOutboxRecovered = sweepRes.published;
      } catch (err) {
        logStructured("WARN", SERVICE, "Stale outbox recovery sweep failed", {
          error: sanitizeErrorMessage(err),
        });
      }
    }

    const activeJourneysCount = await countActiveJourneysPaginated(
      deps.docClient,
      deps.journeysTable,
    );

    const [trains, weatherList] = await Promise.all([
      deps.provider.listTrains(),
      deps.provider.listWeatherObservations(),
    ]);

    const weatherByCode = new Map(
      weatherList.map((w) => [w.stationCode, w]),
    );

    let telemetryWritten = 0;
    const disruptionEntries: Array<{
      Source: string;
      DetailType: string;
      EventBusName: string;
      Detail: string;
    }> = [];

    for (const train of trains) {
      const currentStation =
        train.status.currentStationCode ?? train.originStationCode;
      const stationWeather = weatherByCode.get(currentStation);

      try {
        await deps.docClient.send(
          new PutCommand({
            TableName: deps.telemetryTable,
            Item: {
              trainId: train.trainId,
              observedAt,
              trainNumber: train.trainNumber,
              corridorId: train.corridorId,
              delayMinutes: train.status.delayMinutes,
              statusCode: train.status.statusCode,
              currentStationCode: currentStation,
              visibilityMeters: stationWeather?.fog.visibilityMeters ?? null,
              isSimulated: train.metadata.isSimulated,
              expiresAtEpoch,
            },
            ConditionExpression: "attribute_not_exists(observedAt)",
          }),
        );
        telemetryWritten += 1;
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
          logStructured("INFO", SERVICE, "Skipping duplicate telemetry snapshot", {
            trainId: train.trainId,
            observedAt,
          });
        } else {
          throw err;
        }
      }

      if (train.status.delayMinutes >= DISRUPTION_THRESHOLD_MINS) {
        if (deps.processedEventsTable) {
          const claimed = await claimMonitorDisruptionEvent(
            deps.docClient,
            deps.processedEventsTable,
            `monitor#${event.id}#${train.trainId}`,
            observedAt,
          );
          if (!claimed) {
            logStructured("INFO", SERVICE, "Duplicate scheduled disruption skipped", {
              eventId: event.id,
              trainId: train.trainId,
            });
            continue;
          }
        }

        const detail: TrainDisruptionDetectedDetail = {
          eventId: `${event.id}-${train.trainId}`,
          trainId: train.trainId,
          trainNumber: train.trainNumber,
          corridorId: train.corridorId,
          delayMinutes: train.status.delayMinutes,
          statusCode: train.status.statusCode,
          visibilityMeters: stationWeather?.fog.visibilityMeters,
          observedAtIso: observedAt,
          isSimulated: train.metadata.isSimulated,
        };

        disruptionEntries.push({
          Source: FOGROUTE_EVENT_SOURCE,
          DetailType: FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
          EventBusName: deps.eventBusName,
          Detail: JSON.stringify(detail),
        });
      }
    }

    let totalFailedEntries = 0;
    for (let i = 0; i < disruptionEntries.length; i += 10) {
      const batch = disruptionEntries.slice(i, i + 10);
      const putRes = await deps.eventBridgeClient.send(
        new PutEventsCommand({ Entries: batch }),
      );
      const failed = putRes.FailedEntryCount ?? 0;
      if (failed > 0) {
        totalFailedEntries += failed;
        logStructured("ERROR", SERVICE, "EventBridge PutEvents batch had failures", {
          failedCount: failed,
          entries: putRes.Entries,
        });
      }
    }

    if (totalFailedEntries > 0) {
      throw new Error(
        `Failed to publish ${totalFailedEntries} TrainDisruptionDetected event(s) to EventBridge`,
      );
    }

    logStructured("INFO", SERVICE, "Completed scheduled corridor sweep", {
      activeJourneysCount,
      telemetryWritten,
      disruptionsPublished: disruptionEntries.length,
      staleOutboxRecovered,
    });

    return {
      activeJourneysCount,
      telemetryWritten,
      disruptionsPublished: disruptionEntries.length,
      staleOutboxRecovered,
    };
  };
}

let cachedHandler:
  | ReturnType<typeof createScheduledMonitorHandler>
  | undefined;

export async function handler(event: ScheduledEvent) {
  if (!cachedHandler) {
    cachedHandler = createScheduledMonitorHandler(getDefaultDeps());
  }
  return cachedHandler(event);
}
