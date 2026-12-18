import "server-only";
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { z } from "zod";
import { getDynamoDocClient } from "@/lib/aws/clients";
import { getDynamoTableNames } from "@/lib/aws/config";
import type { EventDispatchStatus } from "@/lib/aws/events";
import type { AlertNotification, Journey, JourneyStatus } from "@/lib/types";
import { ExternalServiceError, ValidationError } from "@/lib/utils/errors";

export type { EventDispatchStatus };

export interface PersistedJourneyRecord extends Journey {
  corridorId: string;
  eventDispatchStatus: EventDispatchStatus;
  trackingPublished: boolean;
  trackingEventId?: string;
  alertEpoch?: number;
}

export interface PersistedOutboxRecord {
  outboxId: string;
  status: EventDispatchStatus;
  aggregateType: "JOURNEY" | "CONNECTION_RISK";
  aggregateId: string;
  userId: string;
  eventId: string;
  source: string;
  detailType: string;
  detailJson: string;
  eventBusName: string;
  attemptCount: number;
  createdAtIso: string;
  updatedAtIso: string;
  publishedAtIso?: string;
  eventBridgeEventId?: string;
  lastError?: string;
  expiresAtEpoch: number;
}

export interface DynamoDeps {
  docClient?: Pick<DynamoDBDocumentClient, "send">;
  journeysTable?: string;
  notificationsTable?: string;
  outboxTable?: string;
}

const journeyCursorSchema = z.object({
  userId: z.string().min(1),
  journeyId: z.string().min(1),
});

const notificationCursorSchema = z.object({
  userId: z.string().min(1),
  notificationId: z.string().min(1),
  createdAtIso: z.string().min(1),
});

function encodeBase64Url(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
}

function decodeCursor<T>(cursor: string, schema: z.ZodType<T>): T {
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    const parsedJson = JSON.parse(raw) as unknown;
    const result = schema.safeParse(parsedJson);
    if (!result.success) {
      throw new ValidationError("Invalid pagination cursor");
    }
    return result.data;
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError("Malformed pagination cursor");
  }
}

function logInternalDynamoFailure(operation: string, err: unknown): void {
  const errName = err instanceof Error ? err.name : "UnknownError";
  const errMsg = err instanceof Error ? err.message : "Unknown DynamoDB error";
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "ERROR",
      service: "FogRouteDynamoDB",
      operation,
      errorName: errName,
      errorMessage: errMsg,
    }),
  );
}

/**
 * Loops DynamoDB Query pages until either `limit` matching items are collected
 * or the partition is exhausted (`LastEvaluatedKey` undefined). Computes true
 * `hasMore` and exact key cursors without returning truncated FilterExpression pages.
 */
export async function listUserJourneys(
  params: {
    userId: string;
    status?: JourneyStatus;
    limit?: number;
    cursor?: string;
  },
  deps: DynamoDeps = {},
): Promise<{
  items: PersistedJourneyRecord[];
  nextCursor: string | null;
  hasMore: boolean;
}> {
  const client = deps.docClient ?? getDynamoDocClient();
  const tableName = deps.journeysTable ?? getDynamoTableNames().journeys;
  const limit = params.limit ?? 20;

  let exclusiveStartKey = params.cursor
    ? decodeCursor(params.cursor, journeyCursorSchema)
    : undefined;

  if (exclusiveStartKey && exclusiveStartKey.userId !== params.userId) {
    throw new ValidationError("Pagination cursor does not match active user");
  }

  try {
    const collected: PersistedJourneyRecord[] = [];
    let rawLastEvaluatedKey: Record<string, unknown> | undefined;

    do {
      const remainingNeeded = Math.max(1, limit - collected.length);
      const response = await client.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: "userId = :uid",
          ...(params.status
            ? {
                FilterExpression: "#status = :status",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":uid": params.userId,
                  ":status": params.status,
                },
              }
            : {
                ExpressionAttributeValues: {
                  ":uid": params.userId,
                },
              }),
          Limit: params.status ? Math.max(limit, 25) : remainingNeeded,
          ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
        }),
      );

      if (response.Items) {
        collected.push(...(response.Items as PersistedJourneyRecord[]));
      }

      rawLastEvaluatedKey = response.LastEvaluatedKey as
        | { userId: string; journeyId: string }
        | undefined;
      exclusiveStartKey = rawLastEvaluatedKey as
        | { userId: string; journeyId: string }
        | undefined;
    } while (collected.length < limit && rawLastEvaluatedKey);

    let items = collected;
    let nextKey: { userId: string; journeyId: string } | undefined =
      rawLastEvaluatedKey as { userId: string; journeyId: string } | undefined;

    if (collected.length > limit) {
      items = collected.slice(0, limit);
      const lastReturned = items[items.length - 1]!;
      nextKey = {
        userId: lastReturned.userId,
        journeyId: lastReturned.journeyId,
      };
    }

    return {
      items,
      nextCursor: nextKey ? encodeBase64Url(nextKey) : null,
      hasMore: Boolean(nextKey),
    };
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    logInternalDynamoFailure("listUserJourneys", err);
    throw new ExternalServiceError(
      "Failed to query journeys from Amazon DynamoDB",
    );
  }
}

export async function getUserJourneyById(
  userId: string,
  journeyId: string,
  deps: DynamoDeps = {},
): Promise<PersistedJourneyRecord | null> {
  const client = deps.docClient ?? getDynamoDocClient();
  const tableName = deps.journeysTable ?? getDynamoTableNames().journeys;

  try {
    const res = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { userId, journeyId },
      }),
    );
    return (res.Item as PersistedJourneyRecord | undefined) ?? null;
  } catch (err) {
    logInternalDynamoFailure("getUserJourneyById", err);
    throw new ExternalServiceError(
      "Failed to read journey from Amazon DynamoDB",
    );
  }
}

export async function getOutboxRecordById(
  outboxId: string,
  deps: DynamoDeps = {},
): Promise<PersistedOutboxRecord | null> {
  const client = deps.docClient ?? getDynamoDocClient();
  const tableName = deps.outboxTable ?? getDynamoTableNames().outbox;

  try {
    const res = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { outboxId },
      }),
    );
    return (res.Item as PersistedOutboxRecord | undefined) ?? null;
  } catch (err) {
    logInternalDynamoFailure("getOutboxRecordById", err);
    throw new ExternalServiceError(
      "Failed to read outbox record from Amazon DynamoDB",
    );
  }
}

/**
 * Atomically persists both the journey record in FogRouteJourneys AND its initial
 * JourneyTracked outbox record in FogRouteOutbox via DynamoDB TransactWriteItems.
 * On idempotent replay (TransactionCanceledException / ConditionalCheckFailed),
 * loads and returns the existing journey + outbox pair without losing events.
 */
export async function createJourneyWithOutboxAtomic(
  record: PersistedJourneyRecord,
  outboxRecord: PersistedOutboxRecord,
  deps: DynamoDeps = {},
): Promise<{
  created: boolean;
  record: PersistedJourneyRecord;
  outbox: PersistedOutboxRecord;
}> {
  const client = deps.docClient ?? getDynamoDocClient();
  const journeysTable = deps.journeysTable ?? getDynamoTableNames().journeys;
  const outboxTable = deps.outboxTable ?? getDynamoTableNames().outbox;

  try {
    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: journeysTable,
              Item: record,
              ConditionExpression: "attribute_not_exists(journeyId)",
            },
          },
          {
            Put: {
              TableName: outboxTable,
              Item: outboxRecord,
              ConditionExpression: "attribute_not_exists(outboxId)",
            },
          },
        ],
      }),
    );
    return { created: true, record, outbox: outboxRecord };
  } catch (err) {
    const errName = (err as { name?: string }).name;
    const cancellationReasons = (
      err as { CancellationReasons?: Array<{ Code?: string }> }
    ).CancellationReasons;
    const isConditionalDuplicate =
      errName === "TransactionCanceledException" &&
      (!cancellationReasons ||
        cancellationReasons.some((r) => r.Code === "ConditionalCheckFailed"));

    if (
      errName === "ConditionalCheckFailedException" ||
      isConditionalDuplicate
    ) {
      const [existingJourney, existingOutbox] = await Promise.all([
        getUserJourneyById(record.userId, record.journeyId, deps),
        getOutboxRecordById(outboxRecord.outboxId, deps),
      ]);
      if (!existingJourney) {
        throw new ExternalServiceError(
          "Journey transaction conflict could not be reconciled cleanly",
        );
      }
      return {
        created: false,
        record: existingJourney,
        outbox: existingOutbox ?? outboxRecord,
      };
    }

    logInternalDynamoFailure("createJourneyWithOutboxAtomic", err);
    throw new ExternalServiceError(
      "Failed to persist journey and outbox event atomically",
    );
  }
}

export async function markJourneyTrackingPublished(
  params: {
    userId: string;
    journeyId: string;
    eventId: string;
    publishedAtIso: string;
  },
  deps: DynamoDeps = {},
): Promise<PersistedJourneyRecord> {
  const client = deps.docClient ?? getDynamoDocClient();
  const tableName = deps.journeysTable ?? getDynamoTableNames().journeys;

  try {
    const res = await client.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { userId: params.userId, journeyId: params.journeyId },
        UpdateExpression:
          "SET eventDispatchStatus = :published, trackingPublished = :trueVal, trackingEventId = :eid, updatedAtIso = :updated",
        ExpressionAttributeValues: {
          ":published": "PUBLISHED",
          ":trueVal": true,
          ":eid": params.eventId,
          ":updated": params.publishedAtIso,
        },
        ReturnValues: "ALL_NEW",
      }),
    );
    return res.Attributes as PersistedJourneyRecord;
  } catch (err) {
    logInternalDynamoFailure("markJourneyTrackingPublished", err);
    throw new ExternalServiceError(
      "Failed to update journey tracking status in Amazon DynamoDB",
    );
  }
}

async function countUserQueryMatchingItems(
  client: Pick<DynamoDBDocumentClient, "send">,
  queryInput: {
    TableName: string;
    KeyConditionExpression: string;
    FilterExpression?: string;
    ExpressionAttributeNames?: Record<string, string>;
    ExpressionAttributeValues: Record<string, unknown>;
  },
): Promise<number> {
  let count = 0;
  let lastKey: Record<string, unknown> | undefined;

  do {
    const res = await client.send(
      new QueryCommand({
        ...queryInput,
        Select: "COUNT",
        ...(lastKey ? { ExclusiveStartKey: lastKey } : {}),
      }),
    );
    count += res.Count ?? 0;
    lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);

  return count;
}

/**
 * Queries user-scoped notifications from FogRouteNotifications using the
 * ByCreatedAt LSI (PK: userId, SK: createdAtIso) with ScanIndexForward=false.
 * Continues querying across pages until `limit` filtered items are collected
 * or DynamoDB is exhausted, and computes true totalCount & unreadCount via COUNT queries.
 */
export async function listUserNotifications(
  params: {
    userId: string;
    unreadOnly?: boolean;
    limit?: number;
    cursor?: string;
  },
  deps: DynamoDeps = {},
): Promise<{
  items: AlertNotification[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number;
  unreadCount: number;
}> {
  const client = deps.docClient ?? getDynamoDocClient();
  const tableName =
    deps.notificationsTable ?? getDynamoTableNames().notifications;
  const limit = params.limit ?? 20;

  let exclusiveStartKey = params.cursor
    ? decodeCursor(params.cursor, notificationCursorSchema)
    : undefined;

  if (exclusiveStartKey && exclusiveStartKey.userId !== params.userId) {
    throw new ValidationError("Pagination cursor does not match active user");
  }

  try {
    const collected: AlertNotification[] = [];
    let rawLastKey: Record<string, unknown> | undefined;

    do {
      const remainingNeeded = Math.max(1, limit - collected.length);
      const response = await client.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: "ByCreatedAt",
          KeyConditionExpression: "userId = :uid",
          ScanIndexForward: false,
          Limit: params.unreadOnly ? Math.max(limit, 25) : remainingNeeded,
          ...(params.unreadOnly
            ? {
                FilterExpression: "#read = :falseVal",
                ExpressionAttributeNames: { "#read": "read" },
                ExpressionAttributeValues: {
                  ":uid": params.userId,
                  ":falseVal": false,
                },
              }
            : {
                ExpressionAttributeValues: {
                  ":uid": params.userId,
                },
              }),
          ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
        }),
      );

      if (response.Items) {
        collected.push(...(response.Items as AlertNotification[]));
      }

      rawLastKey = response.LastEvaluatedKey as
        | { userId: string; notificationId: string; createdAtIso: string }
        | undefined;
      exclusiveStartKey = rawLastKey as
        | { userId: string; notificationId: string; createdAtIso: string }
        | undefined;
    } while (collected.length < limit && rawLastKey);

    let items = collected;
    let nextKey:
      | { userId: string; notificationId: string; createdAtIso: string }
      | undefined = rawLastKey as
      | { userId: string; notificationId: string; createdAtIso: string }
      | undefined;

    if (collected.length > limit) {
      items = collected.slice(0, limit);
      const lastReturned = items[items.length - 1]!;
      nextKey = {
        userId: lastReturned.userId,
        notificationId: lastReturned.notificationId,
        createdAtIso: lastReturned.createdAtIso,
      };
    }

    const unreadCount = await countUserQueryMatchingItems(client, {
      TableName: tableName,
      KeyConditionExpression: "userId = :uid",
      FilterExpression: "#read = :falseVal",
      ExpressionAttributeNames: { "#read": "read" },
      ExpressionAttributeValues: {
        ":uid": params.userId,
        ":falseVal": false,
      },
    });

    const totalCount = params.unreadOnly
      ? unreadCount
      : await countUserQueryMatchingItems(client, {
          TableName: tableName,
          KeyConditionExpression: "userId = :uid",
          ExpressionAttributeValues: {
            ":uid": params.userId,
          },
        });

    return {
      items,
      nextCursor: nextKey ? encodeBase64Url(nextKey) : null,
      hasMore: Boolean(nextKey),
      totalCount,
      unreadCount,
    };
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    logInternalDynamoFailure("listUserNotifications", err);
    throw new ExternalServiceError(
      "Failed to query notifications from Amazon DynamoDB",
    );
  }
}

export async function markUserNotificationRead(
  params: {
    userId: string;
    notificationId: string;
  },
  deps: DynamoDeps = {},
): Promise<{ updated: boolean }> {
  const client = deps.docClient ?? getDynamoDocClient();
  const tableName =
    deps.notificationsTable ?? getDynamoTableNames().notifications;

  try {
    await client.send(
      new UpdateCommand({
        TableName: tableName,
        Key: {
          userId: params.userId,
          notificationId: params.notificationId,
        },
        ConditionExpression: "attribute_exists(notificationId)",
        UpdateExpression: "SET #read = :trueVal",
        ExpressionAttributeNames: { "#read": "read" },
        ExpressionAttributeValues: { ":trueVal": true },
      }),
    );
    return { updated: true };
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
      return { updated: false };
    }
    logInternalDynamoFailure("markUserNotificationRead", err);
    throw new ExternalServiceError(
      "Failed to update notification state in Amazon DynamoDB",
    );
  }
}
