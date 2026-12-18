import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  EventBridgeClient,
  PutEventsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  DynamoDBDocumentClient,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type {
  AttributeValue,
  DynamoDBBatchResponse,
  DynamoDBStreamEvent,
} from "aws-lambda";
import {
  FOGROUTE_EVENT_SOURCE,
  type EventDispatchStatus,
} from "../../src/lib/aws/events";
import { logStructured, sanitizeErrorMessage } from "../shared/logger";

const SERVICE = "OutboxPublisher";
const STALE_PENDING_THRESHOLD_MS = 60_000;
const LEASE_DURATION_SECONDS = 30;
export const MAX_OUTBOX_ATTEMPTS = 5;

export interface OutboxStreamRecordFields {
  outboxId: string;
  status: EventDispatchStatus | "PUBLISHING" | string;
  aggregateType: string;
  aggregateId: string;
  userId: string;
  eventId: string;
  source: string;
  detailType: string;
  detailJson: string;
  eventBusName: string;
  attemptCount: number;
  createdAtIso: string;
}

export interface OutboxPublisherDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  eventBridgeClient: Pick<EventBridgeClient, "send">;
  outboxTable: string;
  journeysTable: string;
  eventBusName: string;
}

function getDefaultDeps(): OutboxPublisherDeps {
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION;
  return {
    docClient: DynamoDBDocumentClient.from(new DynamoDBClient({ region })),
    eventBridgeClient: new EventBridgeClient({ region }),
    outboxTable: process.env.OUTBOX_TABLE ?? "FogRouteOutbox",
    journeysTable: process.env.JOURNEYS_TABLE ?? "FogRouteJourneys",
    eventBusName: process.env.EVENT_BUS_NAME ?? "FogRouteEventBus",
  };
}

function readAttrString(
  img: Record<string, AttributeValue> | undefined,
  key: string,
): string | undefined {
  return img?.[key]?.S;
}

function readAttrNumber(
  img: Record<string, AttributeValue> | undefined,
  key: string,
  fallback = 0,
): number {
  const raw = img?.[key]?.N;
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function extractOutboxRecordFromStreamImage(
  image: Record<string, AttributeValue> | undefined,
): OutboxStreamRecordFields | null {
  if (!image) return null;
  const outboxId = readAttrString(image, "outboxId");
  const status = readAttrString(image, "status");
  const detailType = readAttrString(image, "detailType");
  const detailJson = readAttrString(image, "detailJson");
  if (!outboxId || !status || !detailType || !detailJson) {
    return null;
  }

  return {
    outboxId,
    status,
    aggregateType: readAttrString(image, "aggregateType") ?? "JOURNEY",
    aggregateId: readAttrString(image, "aggregateId") ?? "",
    userId: readAttrString(image, "userId") ?? "",
    eventId: readAttrString(image, "eventId") ?? outboxId,
    source: readAttrString(image, "source") ?? FOGROUTE_EVENT_SOURCE,
    detailType,
    detailJson,
    eventBusName: readAttrString(image, "eventBusName") ?? "FogRouteEventBus",
    attemptCount: readAttrNumber(image, "attemptCount", 0),
    createdAtIso: readAttrString(image, "createdAtIso") ?? "",
  };
}

function isValidJsonObject(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed));
  } catch {
    return false;
  }
}

async function acquireOutboxLease(
  item: OutboxStreamRecordFields,
  nowIso: string,
  nowEpoch: number,
  deps: OutboxPublisherDeps,
): Promise<boolean> {
  try {
    await deps.docClient.send(
      new UpdateCommand({
        TableName: deps.outboxTable,
        Key: { outboxId: item.outboxId },
        ConditionExpression:
          "#st = :pending OR (#st = :failed AND (attribute_not_exists(attemptCount) OR attemptCount < :maxAttempts)) OR (#st = :publishing AND (attribute_not_exists(leaseUntilEpoch) OR leaseUntilEpoch < :nowEpoch))",
        UpdateExpression:
          "SET #st = :publishing, leaseUntilEpoch = :leaseUntil, updatedAtIso = :now",
        ExpressionAttributeNames: { "#st": "status" },
        ExpressionAttributeValues: {
          ":pending": "PENDING",
          ":failed": "FAILED",
          ":publishing": "PUBLISHING",
          ":maxAttempts": MAX_OUTBOX_ATTEMPTS,
          ":nowEpoch": nowEpoch,
          ":leaseUntil": nowEpoch + LEASE_DURATION_SECONDS,
          ":now": nowIso,
        },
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

async function markOutboxFailed(
  outboxId: string,
  errorSummary: string,
  nowIso: string,
  deps: OutboxPublisherDeps,
  options: { permanent?: boolean } = {},
): Promise<void> {
  try {
    await deps.docClient.send(
      new UpdateCommand({
        TableName: deps.outboxTable,
        Key: { outboxId },
        ConditionExpression: "#st <> :published",
        UpdateExpression: options.permanent
          ? "SET #st = :failed, updatedAtIso = :now, lastError = :err, attemptCount = :maxAttempts REMOVE leaseUntilEpoch"
          : "SET #st = :failed, updatedAtIso = :now, lastError = :err, attemptCount = if_not_exists(attemptCount, :zero) + :one REMOVE leaseUntilEpoch",
        ExpressionAttributeNames: { "#st": "status" },
        ExpressionAttributeValues: {
          ":published": "PUBLISHED",
          ":failed": "FAILED",
          ":now": nowIso,
          ":err": errorSummary.slice(0, 240),
          ...(options.permanent
            ? { ":maxAttempts": MAX_OUTBOX_ATTEMPTS }
            : { ":zero": 0, ":one": 1 }),
        },
      }),
    );
  } catch (updateErr) {
    if (
      (updateErr as { name?: string }).name !== "ConditionalCheckFailedException"
    ) {
      logStructured("WARN", SERVICE, "Failed to update outbox failure state", {
        outboxId,
        error: sanitizeErrorMessage(updateErr),
      });
    }
  }
}

async function dispatchOutboxItem(
  item: OutboxStreamRecordFields,
  deps: OutboxPublisherDeps,
): Promise<{ published: boolean; skipped: boolean; poisoned?: boolean }> {
  if (
    item.status !== "PENDING" &&
    item.status !== "FAILED" &&
    item.status !== "PUBLISHING"
  ) {
    return { published: false, skipped: true };
  }

  if (item.attemptCount >= MAX_OUTBOX_ATTEMPTS) {
    return { published: false, skipped: true };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nowEpoch = Math.floor(nowMs / 1000);

  // Isolate malformed poison records permanently so they never cause infinite retries
  if (!isValidJsonObject(item.detailJson)) {
    await markOutboxFailed(
      item.outboxId,
      "POISON_RECORD: malformed detailJson payload",
      nowIso,
      deps,
      { permanent: true },
    );
    logStructured("ERROR", SERVICE, "Isolated malformed poison outbox record", {
      outboxId: item.outboxId,
      detailType: item.detailType,
    });
    return { published: false, skipped: true, poisoned: true };
  }

  // Acquire exclusive conditional lease so stream & scheduled sweep never race
  const leased = await acquireOutboxLease(item, nowIso, nowEpoch, deps);
  if (!leased) {
    logStructured("INFO", SERVICE, "Outbox item already claimed or published", {
      outboxId: item.outboxId,
      status: item.status,
    });
    return { published: false, skipped: true };
  }

  const busName = item.eventBusName || deps.eventBusName;
  let putRes;
  try {
    putRes = await deps.eventBridgeClient.send(
      new PutEventsCommand({
        Entries: [
          {
            EventBusName: busName,
            Source: item.source || FOGROUTE_EVENT_SOURCE,
            DetailType: item.detailType,
            Detail: item.detailJson,
          },
        ],
      }),
    );
  } catch (err) {
    const safeErr = sanitizeErrorMessage(err);
    await markOutboxFailed(item.outboxId, safeErr, nowIso, deps);
    throw err;
  }

  const failedCount = putRes.FailedEntryCount ?? 0;
  const entry = putRes.Entries?.[0];
  if (failedCount > 0 || !entry?.EventId) {
    const code = entry?.ErrorCode ?? "PUT_EVENTS_FAILED";
    await markOutboxFailed(
      item.outboxId,
      `EventBridge rejection: ${code}`,
      nowIso,
      deps,
    );
    throw new Error(`EventBridge rejected outbox item ${item.outboxId}: ${code}`);
  }

  try {
    await deps.docClient.send(
      new UpdateCommand({
        TableName: deps.outboxTable,
        Key: { outboxId: item.outboxId },
        ConditionExpression: "#st <> :published",
        UpdateExpression:
          "SET #st = :published, publishedAtIso = :now, updatedAtIso = :now, eventBridgeEventId = :ebId, attemptCount = if_not_exists(attemptCount, :zero) + :one REMOVE lastError, leaseUntilEpoch",
        ExpressionAttributeNames: { "#st": "status" },
        ExpressionAttributeValues: {
          ":published": "PUBLISHED",
          ":now": nowIso,
          ":ebId": entry.EventId,
          ":zero": 0,
          ":one": 1,
        },
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
      logStructured("INFO", SERVICE, "Outbox item already published concurrently", {
        outboxId: item.outboxId,
      });
      return { published: false, skipped: true };
    }
    throw err;
  }

  if (item.aggregateType === "JOURNEY" && item.userId && item.aggregateId) {
    await deps.docClient.send(
      new UpdateCommand({
        TableName: deps.journeysTable,
        Key: { userId: item.userId, journeyId: item.aggregateId },
        UpdateExpression:
          "SET eventDispatchStatus = :published, trackingPublished = :trueVal, trackingEventId = :eid, updatedAtIso = :now",
        ExpressionAttributeValues: {
          ":published": "PUBLISHED",
          ":trueVal": true,
          ":eid": entry.EventId,
          ":now": nowIso,
        },
      }),
    );
  }

  logStructured("INFO", SERVICE, "Published outbox event to EventBridge", {
    outboxId: item.outboxId,
    detailType: item.detailType,
    eventId: item.eventId,
    eventBridgeEventId: entry.EventId,
  });

  return { published: true, skipped: false };
}

export function createOutboxPublisherHandler(deps: OutboxPublisherDeps) {
  return async function outboxPublisher(
    event: DynamoDBStreamEvent,
  ): Promise<DynamoDBBatchResponse> {
    const batchItemFailures: Array<{ itemIdentifier: string }> = [];

    for (const record of event.Records ?? []) {
      const sequenceNumber =
        record.dynamodb?.SequenceNumber ?? record.eventID ?? "unknown";

      // Stream mapping strictly triggers on INSERT + PENDING (prevents FAILED MODIFY retry loop)
      if (record.eventName !== "INSERT") {
        continue;
      }

      const item = extractOutboxRecordFromStreamImage(
        record.dynamodb?.NewImage,
      );
      if (!item || item.status !== "PENDING") {
        continue;
      }

      try {
        await dispatchOutboxItem(item, deps);
      } catch (err) {
        logStructured("ERROR", SERVICE, "Failed processing outbox stream record", {
          outboxId: item.outboxId,
          sequenceNumber,
          error: sanitizeErrorMessage(err),
        });
        batchItemFailures.push({ itemIdentifier: sequenceNumber });
      }
    }

    return { batchItemFailures };
  };
}

/**
 * Queries stale PENDING / FAILED / expired-lease PUBLISHING outbox entries
 * older than `staleThresholdMs` via the ByStatus GSI and re-dispatches them.
 * Bounded by MAX_OUTBOX_ATTEMPTS.
 */
export async function sweepStalePendingOutboxEvents(
  deps: OutboxPublisherDeps,
  options: { nowMs?: number; staleThresholdMs?: number } = {},
): Promise<{ checked: number; published: number; failed: number }> {
  const nowMs = options.nowMs ?? Date.now();
  const cutoffIso = new Date(
    nowMs - (options.staleThresholdMs ?? STALE_PENDING_THRESHOLD_MS),
  ).toISOString();

  let checked = 0;
  let published = 0;
  let failed = 0;

  for (const targetStatus of ["PENDING", "FAILED", "PUBLISHING"] as const) {
    let lastKey: Record<string, unknown> | undefined;
    do {
      const res = await deps.docClient.send(
        new QueryCommand({
          TableName: deps.outboxTable,
          IndexName: "ByStatus",
          KeyConditionExpression: "#st = :st AND createdAtIso <= :cutoff",
          ExpressionAttributeNames: { "#st": "status" },
          ExpressionAttributeValues: {
            ":st": targetStatus,
            ":cutoff": cutoffIso,
          },
          ...(lastKey ? { ExclusiveStartKey: lastKey } : {}),
        }),
      );

      for (const raw of (res.Items ?? []) as OutboxStreamRecordFields[]) {
        checked += 1;
        if ((raw.attemptCount ?? 0) >= MAX_OUTBOX_ATTEMPTS) {
          continue;
        }
        try {
          const outcome = await dispatchOutboxItem(raw, deps);
          if (outcome.published) published += 1;
        } catch {
          failed += 1;
        }
      }

      lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (lastKey);
  }

  return { checked, published, failed };
}

let cachedHandler:
  | ReturnType<typeof createOutboxPublisherHandler>
  | undefined;

export async function handler(event: DynamoDBStreamEvent) {
  if (!cachedHandler) {
    cachedHandler = createOutboxPublisherHandler(getDefaultDeps());
  }
  return cachedHandler(event);
}
