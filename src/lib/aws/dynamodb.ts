import "server-only";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { z } from "zod";
import { getDynamoDocClient } from "@/lib/aws/clients";
import { getDynamoTableNames } from "@/lib/aws/config";
import type { AlertNotification, Journey, JourneyStatus } from "@/lib/types";
import { ExternalServiceError, ValidationError } from "@/lib/utils/errors";

export type EventDispatchStatus = "PENDING" | "PUBLISHED";

export interface PersistedJourneyRecord extends Journey {
  corridorId: string;
  eventDispatchStatus: EventDispatchStatus;
  trackingPublished: boolean;
  trackingEventId?: string;
  alertEpoch?: number;
}

export interface DynamoDeps {
  docClient?: Pick<DynamoDBDocumentClient, "send">;
  journeysTable?: string;
  notificationsTable?: string;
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

  const exclusiveStartKey = params.cursor
    ? decodeCursor(params.cursor, journeyCursorSchema)
    : undefined;

  if (exclusiveStartKey && exclusiveStartKey.userId !== params.userId) {
    throw new ValidationError("Pagination cursor does not match active user");
  }

  try {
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
        Limit: limit,
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      }),
    );

    const items = (response.Items ?? []) as PersistedJourneyRecord[];
    const lastKey = response.LastEvaluatedKey as
      | { userId: string; journeyId: string }
      | undefined;

    return {
      items,
      nextCursor: lastKey ? encodeBase64Url(lastKey) : null,
      hasMore: Boolean(lastKey),
    };
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ExternalServiceError(
      "Failed to query journeys from Amazon DynamoDB",
      { cause: err instanceof Error ? err.message : "Unknown DynamoDB error" },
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
    throw new ExternalServiceError(
      "Failed to read journey from Amazon DynamoDB",
      { cause: err instanceof Error ? err.message : "Unknown DynamoDB error" },
    );
  }
}

export async function putJourneyPendingIdempotent(
  record: PersistedJourneyRecord,
  deps: DynamoDeps = {},
): Promise<{ created: boolean; record: PersistedJourneyRecord }> {
  const client = deps.docClient ?? getDynamoDocClient();
  const tableName = deps.journeysTable ?? getDynamoTableNames().journeys;

  try {
    await client.send(
      new PutCommand({
        TableName: tableName,
        Item: record,
        ConditionExpression: "attribute_not_exists(journeyId)",
      }),
    );
    return { created: true, record };
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
      const existing = await getUserJourneyById(
        record.userId,
        record.journeyId,
        deps,
      );
      if (!existing) {
        throw new ExternalServiceError(
          "Journey condition failed but existing record could not be retrieved",
        );
      }
      return { created: false, record: existing };
    }

    throw new ExternalServiceError(
      "Failed to persist journey to Amazon DynamoDB",
      { cause: err instanceof Error ? err.message : "Unknown DynamoDB error" },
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
    throw new ExternalServiceError(
      "Failed to update journey tracking status in Amazon DynamoDB",
      { cause: err instanceof Error ? err.message : "Unknown DynamoDB error" },
    );
  }
}

/**
 * Queries user-scoped notifications from FogRouteNotifications using the
 * ByCreatedAt LSI (PK: userId, SK: createdAtIso) with ScanIndexForward=false
 * for native newest-first DynamoDB pagination.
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

  const exclusiveStartKey = params.cursor
    ? decodeCursor(params.cursor, notificationCursorSchema)
    : undefined;

  if (exclusiveStartKey && exclusiveStartKey.userId !== params.userId) {
    throw new ValidationError("Pagination cursor does not match active user");
  }

  try {
    const response = await client.send(
      new QueryCommand({
        TableName: tableName,
        IndexName: "ByCreatedAt",
        KeyConditionExpression: "userId = :uid",
        ScanIndexForward: false,
        Limit: limit,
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

    const items = (response.Items ?? []) as AlertNotification[];
    const lastKey = response.LastEvaluatedKey as
      | { userId: string; notificationId: string; createdAtIso: string }
      | undefined;

    const countRes = await client.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: "userId = :uid",
        FilterExpression: "#read = :falseVal",
        ExpressionAttributeNames: { "#read": "read" },
        ExpressionAttributeValues: {
          ":uid": params.userId,
          ":falseVal": false,
        },
        Select: "COUNT",
      }),
    );

    return {
      items,
      nextCursor: lastKey ? encodeBase64Url(lastKey) : null,
      hasMore: Boolean(lastKey),
      totalCount: items.length,
      unreadCount: countRes.Count ?? items.filter((n) => !n.read).length,
    };
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ExternalServiceError(
      "Failed to query notifications from Amazon DynamoDB",
      { cause: err instanceof Error ? err.message : "Unknown DynamoDB error" },
    );
  }
}
