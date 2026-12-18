import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import {
  createJourneysGetHandler,
  createJourneysPostHandler,
} from "@/app/api/journeys/route";
import { createNotificationsGetHandler } from "@/app/api/notifications/route";
import { requireVerifiedSession } from "@/lib/aws/auth";
import {
  listUserJourneys,
  listUserNotifications,
  type PersistedJourneyRecord,
  type PersistedOutboxRecord,
} from "@/lib/aws/dynamodb";
import { parseServerEnv } from "@/lib/aws/env";
import { publishJourneyTrackedEvent } from "@/lib/aws/eventbridge";
import { trackJourneyInAws } from "@/lib/aws/journey-tracking-service";
import { SeededWinterRailProvider } from "@/lib/providers";
import type { AlertNotification } from "@/lib/types";
import {
  ExternalServiceError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/utils/errors";

describe("AWS DynamoDB, Transactional Outbox, Auth & API Integration", () => {
  const awsEnv = parseServerEnv({
    FOGROUTE_DATA_MODE: "aws",
    AWS_REGION: "eu-north-1",
    DYNAMODB_TABLE_JOURNEYS: "FogRouteJourneys",
    DYNAMODB_TABLE_TELEMETRY: "FogRouteTelemetry",
    DYNAMODB_TABLE_NOTIFICATIONS: "FogRouteNotifications",
    DYNAMODB_TABLE_OUTBOX: "FogRouteOutbox",
    EVENTBRIDGE_BUS_NAME: "FogRouteEventBus",
  });

  it("publishes JourneyTracked directly and throws sanitized ExternalServiceError without AWS internal causes on FailedEntryCount > 0", async () => {
    const okEb = {
      send: vi.fn().mockResolvedValue({
        FailedEntryCount: 0,
        Entries: [{ EventId: "eb-123" }],
      }),
    };

    const res = await publishJourneyTrackedEvent(
      {
        eventId: "evt-1",
        journeyId: "jrn-1",
        userId: "usr-1",
        corridorId: "cor-gangetic-trunk",
        originCode: "PNBE",
        destinationCode: "NDLS",
        trainIds: ["trn-fr-12393"],
        trackedAtIso: "2026-12-18T01:00:00.000Z",
      },
      { client: okEb, busName: "FogRouteEventBus", source: "fogroute.platform" },
    );
    expect(res.eventId).toBe("eb-123");

    const failedEb = {
      send: vi.fn().mockResolvedValue({
        FailedEntryCount: 1,
        Entries: [
          {
            ErrorCode: "InternalFailure",
            ErrorMessage: "Internal bus arn:aws:events:eu-north-1:123456:bus throttled",
          },
        ],
      }),
    };

    await expect(
      publishJourneyTrackedEvent(
        {
          eventId: "evt-1",
          journeyId: "jrn-1",
          userId: "usr-1",
          corridorId: "cor-gangetic-trunk",
          originCode: "PNBE",
          destinationCode: "NDLS",
          trainIds: ["trn-fr-12393"],
          trackedAtIso: "2026-12-18T01:00:00.000Z",
        },
        { client: failedEb, busName: "FogRouteEventBus" },
      ),
    ).rejects.toThrow(ExternalServiceError);
  });

  it("persists journey and outbox event atomically via TransactWriteCommand and handles idempotent retries", async () => {
    const journeyStore = new Map<string, PersistedJourneyRecord>();
    const outboxStore = new Map<string, PersistedOutboxRecord>();

    const mockDdb = {
      send: vi.fn().mockImplementation(async (cmd) => {
        const name = cmd.constructor.name;
        if (name === "TransactWriteCommand") {
          const items = cmd.input.TransactItems as Array<{
            Put?: { TableName: string; Item: Record<string, unknown> };
          }>;
          const jrn = items[0]!.Put!.Item as unknown as PersistedJourneyRecord;
          const obx = items[1]!.Put!.Item as unknown as PersistedOutboxRecord;
          const key = `${jrn.userId}#${jrn.journeyId}`;
          if (journeyStore.has(key) || outboxStore.has(obx.outboxId)) {
            const err = new Error("Transaction cancelled") as Error & {
              CancellationReasons?: Array<{ Code: string }>;
            };
            err.name = "TransactionCanceledException";
            err.CancellationReasons = [{ Code: "ConditionalCheckFailed" }, { Code: "None" }];
            throw err;
          }
          journeyStore.set(key, structuredClone(jrn));
          outboxStore.set(obx.outboxId, structuredClone(obx));
          return {};
        }
        if (name === "GetCommand") {
          if (cmd.input.TableName === "FogRouteOutbox") {
            return {
              Item: structuredClone(outboxStore.get(cmd.input.Key.outboxId)),
            };
          }
          const { userId, journeyId } = cmd.input.Key as {
            userId: string;
            journeyId: string;
          };
          return {
            Item: structuredClone(journeyStore.get(`${userId}#${journeyId}`)),
          };
        }
        return {};
      }),
    };

    const provider = new SeededWinterRailProvider();
    const sample = (await provider.listSampleJourneys())[0]!;

    const first = await trackJourneyInAws(
      {
        userId: "usr-alice",
        idempotencyKey: "req-atomic-1",
        label: sample.label,
        originCode: sample.originCode,
        destinationCode: sample.destinationCode,
        corridorId: "cor-gangetic-trunk",
        travelDateIst: sample.travelDateIst,
        legs: sample.legs,
        connections: sample.connections,
      },
      {
        docClient: mockDdb,
        journeysTable: "FogRouteJourneys",
        outboxTable: "FogRouteOutbox",
      },
    );

    expect(first.created).toBe(true);
    expect(journeyStore.size).toBe(1);
    expect(outboxStore.size).toBe(1);
    expect(first.journey.eventDispatchStatus).toBe("PENDING");
    expect(first.outbox.status).toBe("PENDING");
    expect(first.outbox.eventId).toBe(`evt-${first.journey.journeyId}`);

    // Idempotent retry creates no duplicates and returns stable outbox eventId
    const retry = await trackJourneyInAws(
      {
        userId: "usr-alice",
        idempotencyKey: "req-atomic-1",
        label: sample.label,
        originCode: sample.originCode,
        destinationCode: sample.destinationCode,
        corridorId: "cor-gangetic-trunk",
        travelDateIst: sample.travelDateIst,
        legs: sample.legs,
        connections: sample.connections,
      },
      {
        docClient: mockDdb,
        journeysTable: "FogRouteJourneys",
        outboxTable: "FogRouteOutbox",
      },
    );

    expect(retry.created).toBe(false);
    expect(retry.eventId).toBe(first.eventId);
    expect(journeyStore.size).toBe(1);
    expect(outboxStore.size).toBe(1);
  });

  it("continues querying across empty FilterExpression pages, slices excess items with accurate cursors, and computes true totalCount", async () => {
    const mockDdb = {
      send: vi
        .fn()
        // Call 1: page returns 0 matching items after FilterExpression, but LastEvaluatedKey exists
        .mockResolvedValueOnce({
          Items: [],
          LastEvaluatedKey: { userId: "usr-alice", journeyId: "jrn-0" },
        })
        // Call 2: page returns 2 matching items when limit=1 -> slices to 1 with synthesized cursor!
        .mockResolvedValueOnce({
          Items: [
            { userId: "usr-alice", journeyId: "jrn-1" },
            { userId: "usr-alice", journeyId: "jrn-2" },
          ],
          LastEvaluatedKey: { userId: "usr-alice", journeyId: "jrn-2" },
        })
        // Call 3: page2 resumes strictly at jrn-1
        .mockResolvedValueOnce({
          Items: [{ userId: "usr-alice", journeyId: "jrn-2" }],
        }),
    };

    const page1 = await listUserJourneys(
      { userId: "usr-alice", status: "ACTIVE", limit: 1 },
      { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
    );
    expect(page1.items.map((j) => j.journeyId)).toEqual(["jrn-1"]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBeTruthy();

    // Another user cannot reuse Alice's cursor
    await expect(
      listUserJourneys(
        { userId: "usr-bob", limit: 1, cursor: page1.nextCursor! },
        { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
      ),
    ).rejects.toThrow(ValidationError);

    const page2 = await listUserJourneys(
      { userId: "usr-alice", status: "ACTIVE", limit: 1, cursor: page1.nextCursor! },
      { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
    );
    expect(page2.items.map((j) => j.journeyId)).toEqual(["jrn-2"]);
    expect(page2.hasMore).toBe(false);
  });

  it("orders notifications newest-first via ByCreatedAt, traverses sparse unreadOnly FilterExpression pages, and returns accurate totalCount/unreadCount", async () => {
    const newestNotif: AlertNotification = {
      notificationId: "ntf-newest",
      userId: "usr-alice",
      journeyId: "jrn-2",
      riskTier: "CRITICAL",
      title: "Newest",
      message: "Newest",
      read: false,
      createdAtIso: "2026-12-18T05:00:00.000Z",
      metadata: {} as AlertNotification["metadata"],
    };
    const oldUnreadNotif: AlertNotification = {
      notificationId: "ntf-old-unread",
      userId: "usr-alice",
      journeyId: "jrn-1",
      riskTier: "MODERATE",
      title: "Old",
      message: "Old",
      read: false,
      createdAtIso: "2026-12-18T01:00:00.000Z",
      metadata: {} as AlertNotification["metadata"],
    };

    const mockDdb = {
      send: vi.fn().mockImplementation(async (cmd) => {
        if (cmd.input.Select === "COUNT") {
          // Paginated COUNT (page 1 = 1, page 2 = 1 -> total 2 unread)
          if (!cmd.input.ExclusiveStartKey) {
            return {
              Count: 1,
              LastEvaluatedKey: { userId: "usr-alice", notificationId: "ntf-newest" },
            };
          }
          return { Count: 1 };
        }
        expect(cmd.input.IndexName).toBe("ByCreatedAt");
        expect(cmd.input.ScanIndexForward).toBe(false);
        if (!cmd.input.ExclusiveStartKey) {
          // First evaluated batch contains only read notifications -> 0 matches after filter, LastEvaluatedKey set!
          return {
            Items: [],
            LastEvaluatedKey: {
              userId: "usr-alice",
              notificationId: "ntf-mid-read",
              createdAtIso: "2026-12-18T04:00:00.000Z",
            },
          };
        }
        // Second batch contains both matching unread notifications
        return { Items: [newestNotif, oldUnreadNotif] };
      }),
    };

    const page1 = await listUserNotifications(
      { userId: "usr-alice", unreadOnly: true, limit: 1 },
      { docClient: mockDdb, notificationsTable: "FogRouteNotifications" },
    );

    expect(page1.items.map((n) => n.notificationId)).toEqual(["ntf-newest"]);
    // Sliced because 2 matches found when limit=1 -> hasMore MUST be true!
    expect(page1.hasMore).toBe(true);
    // True count across all pages = 2, NOT items.length (1)
    expect(page1.totalCount).toBe(2);
    expect(page1.unreadCount).toBe(2);
  });

  it("fails closed on AWS routes when no authentication provider or session exists", async () => {
    const req = new NextRequest("http://localhost:3000/api/journeys");
    await expect(requireVerifiedSession(req)).rejects.toThrow(UnauthorizedError);

    const getJourneys = createJourneysGetHandler({ getEnv: () => awsEnv });
    const getRes = await getJourneys(req);
    expect(getRes.status).toBe(401);
    const getJson = await getRes.json();
    expect(getJson.error.code).toBe("AUTH_NOT_CONFIGURED");

    const postJourneys = createJourneysPostHandler({ getEnv: () => awsEnv });
    const postReq = new NextRequest("http://localhost:3000/api/journeys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        itineraryId: "itin-fr-12393",
        originCode: "PNBE",
        destinationCode: "NDLS",
        legs: [
          {
            trainNumber: "FR-12393",
            originCode: "PNBE",
            destinationCode: "NDLS",
          },
        ],
      }),
    });
    const postRes = await postJourneys(postReq);
    expect(postRes.status).toBe(401);

    const getNotifications = createNotificationsGetHandler({
      getEnv: () => awsEnv,
    });
    const notifRes = await getNotifications(
      new NextRequest("http://localhost:3000/api/notifications"),
    );
    expect(notifRes.status).toBe(401);
  });

  it("executes atomic TransactWrite POST /api/journeys and hides internal AWS SDK errors behind safe messages", async () => {
    const verifiedSession = async () => ({
      userId: "usr-verified-1",
      provider: "cognito-test",
    });

    const journeyStore = new Map<string, PersistedJourneyRecord>();
    const outboxStore = new Map<string, PersistedOutboxRecord>();
    const mockDdb = {
      send: vi.fn().mockImplementation(async (cmd) => {
        const name = cmd.constructor.name;
        if (name === "TransactWriteCommand") {
          const items = cmd.input.TransactItems as Array<{
            Put?: { Item: Record<string, unknown> };
          }>;
          const jrn = items[0]!.Put!.Item as unknown as PersistedJourneyRecord;
          const obx = items[1]!.Put!.Item as unknown as PersistedOutboxRecord;
          journeyStore.set(`${jrn.userId}#${jrn.journeyId}`, structuredClone(jrn));
          outboxStore.set(obx.outboxId, structuredClone(obx));
          return {};
        }
        if (name === "QueryCommand") {
          return { Items: Array.from(journeyStore.values()) };
        }
        return {};
      }),
    };

    const postHandler = createJourneysPostHandler({
      getEnv: () => awsEnv,
      sessionVerifier: verifiedSession,
      dynamo: {
        docClient: mockDdb,
        journeysTable: "FogRouteJourneys",
        outboxTable: "FogRouteOutbox",
      },
    });

    // Reject client-supplied userId spoofing
    const spoofRes = await postHandler(
      new NextRequest("http://localhost:3000/api/journeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: "usr-victim",
          itineraryId: "itin-fr-12393",
          originCode: "PNBE",
          destinationCode: "NDLS",
          legs: [
            {
              trainNumber: "FR-12393",
              originCode: "PNBE",
              destinationCode: "NDLS",
            },
          ],
        }),
      }),
    );
    expect(spoofRes.status).toBe(400);

    // Valid authenticated creation writes both journey and PENDING outbox atomically
    const validRes = await postHandler(
      new NextRequest("http://localhost:3000/api/journeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itineraryId: "itin-fr-12393",
          originCode: "PNBE",
          destinationCode: "NDLS",
          legs: [
            {
              trainNumber: "FR-12393",
              originCode: "PNBE",
              destinationCode: "NDLS",
            },
          ],
        }),
      }),
    );
    expect(validRes.status).toBe(201);
    const validJson = await validRes.json();
    expect(validJson.ok).toBe(true);
    expect(validJson.data.journey.userId).toBe("usr-verified-1");
    expect(outboxStore.size).toBe(1);

    // GET /api/journeys sanitizes raw DynamoDB SDK errors
    const failingGet = createJourneysGetHandler({
      getEnv: () => awsEnv,
      sessionVerifier: verifiedSession,
      dynamo: {
        docClient: {
          send: vi
            .fn()
            .mockRejectedValue(
              new Error(
                "User: arn:aws:sts::123456789012:assumed-role/secret-role is not authorized to perform dynamodb:Query",
              ),
            ),
        },
        journeysTable: "FogRouteJourneys",
      },
    });
    const errRes = await failingGet(
      new NextRequest("http://localhost:3000/api/journeys"),
    );
    expect(errRes.status).toBe(502);
    const errText = await errRes.text();
    expect(errText).not.toContain("123456789012");
    expect(errText).not.toContain("assumed-role");
    const errJson = JSON.parse(errText);
    expect(errJson.error.code).toBe("EXTERNAL_SERVICE_ERROR");
    expect(errJson.error.details).toBeUndefined();
    expect(errJson.meta.requestId).toBeTruthy();
  });
});
