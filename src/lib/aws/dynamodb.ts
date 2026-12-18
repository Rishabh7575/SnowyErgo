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
  offset: z.number().int().min(0),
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
 * Queries user-scoped notifications from FogRouteNotifications (PK: userId,
 * SK: notificationId). Since the table schema has no createdAtIso secondary
 * index, the user's partition is queried and sorted newest-first server-side
 * before applying deterministic cursor pagination.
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
  const offset = params.cursor
    ? decodeCursor(params.cursor, notificationCursorSchema).offset
    : 0;

  try {
    const allItems: AlertNotification[] = [];
    let lastEvaluatedKey: Record<string, unknown> | undefined;

    do {
      const response = await client.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: "userId = :uid",
          ExpressionAttributeValues: {
            ":uid": params.userId,
          },
          ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
        }),
      );
      if (response.Items) {
        allItems.push(...(response.Items as AlertNotification[]));
      }
      lastEvaluatedKey = response.LastEvaluatedKey as
        | Record<string, unknown>
        | undefined;
    } while (lastEvaluatedKey);

    const unreadCount = allItems.filter((n) => !n.read).length;
    const filtered = params.unreadOnly
      ? allItems.filter((n) => !n.read)
      : allItems;

    filtered.sort((a, b) => {
      const timeCmp = b.createdAtIso.localeCompare(a.createdAtIso);
      if (timeCmp !== 0) return timeCmp;
      return b.notificationId.localeCompare(a.notificationId);
    });

    const pageItems = filtered.slice(offset, offset + limit);
    const nextOffset = offset + pageItems.length;
    const hasMore = nextOffset < filtered.length;

    return {
      items: pageItems,
      nextCursor: hasMore ? encodeBase64Url({ offset: nextOffset }) : null,
      hasMore,
      totalCount: filtered.length,
      unreadCount,
    };
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ExternalServiceError(
      "Failed to query notifications from Amazon DynamoDB",
      { cause: err instanceof Error ? err.message : "Unknown DynamoDB error" },
    );
  }
}
