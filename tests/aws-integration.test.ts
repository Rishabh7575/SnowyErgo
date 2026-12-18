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

describe("AWS DynamoDB, EventBridge, Auth & API Integration", () => {
  const awsEnv = parseServerEnv({
    FOGROUTE_DATA_MODE: "aws",
    AWS_REGION: "eu-north-1",
    DYNAMODB_TABLE_JOURNEYS: "FogRouteJourneys",
    DYNAMODB_TABLE_TELEMETRY: "FogRouteTelemetry",
    DYNAMODB_TABLE_NOTIFICATIONS: "FogRouteNotifications",
    EVENTBRIDGE_BUS_NAME: "FogRouteEventBus",
  });

  it("publishes JourneyTracked to EventBridge and throws on FailedEntryCount > 0", async () => {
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
          { ErrorCode: "InternalFailure", ErrorMessage: "Bus throttled" },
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

  it("supports idempotent journey creation and resumes unpublished EventBridge retries", async () => {
    const store = new Map<string, PersistedJourneyRecord>();

    const mockDdb = {
      send: vi.fn().mockImplementation(async (cmd) => {
        const name = cmd.constructor.name;
        if (name === "PutCommand") {
          const item = cmd.input.Item as PersistedJourneyRecord;
          const key = `${item.userId}#${item.journeyId}`;
          if (store.has(key)) {
            const err = new Error("ConditionalCheckFailedException");
            err.name = "ConditionalCheckFailedException";
            throw err;
          }
          store.set(key, structuredClone(item));
          return {};
        }
        if (name === "GetCommand") {
          const { userId, journeyId } = cmd.input.Key as {
            userId: string;
            journeyId: string;
          };
          return { Item: structuredClone(store.get(`${userId}#${journeyId}`)) };
        }
        if (name === "UpdateCommand") {
          const { userId, journeyId } = cmd.input.Key as {
            userId: string;
            journeyId: string;
          };
          const existing = store.get(`${userId}#${journeyId}`)!;
          existing.eventDispatchStatus = "PUBLISHED";
          existing.trackingPublished = true;
          existing.trackingEventId = cmd.input.ExpressionAttributeValues[":eid"];
          store.set(`${userId}#${journeyId}`, existing);
          return { Attributes: structuredClone(existing) };
        }
        return {};
      }),
    };

    const failingEb = {
      send: vi.fn().mockResolvedValue({
        FailedEntryCount: 1,
        Entries: [{ ErrorCode: "ThrottlingException", ErrorMessage: "Retry" }],
      }),
    };

    const provider = new SeededWinterRailProvider();
    const sample = (await provider.listSampleJourneys())[0]!;

    // Attempt 1: EventBridge fails -> throws, leaves PENDING in DynamoDB
    await expect(
      trackJourneyInAws(
        {
          userId: "usr-alice",
          idempotencyKey: "req-abc",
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
          eventBridge: { client: failingEb, busName: "FogRouteEventBus" },
        },
      ),
    ).rejects.toThrow(ExternalServiceError);

    const savedAfterFailure = Array.from(store.values())[0]!;
    expect(savedAfterFailure.eventDispatchStatus).toBe("PENDING");
    expect(savedAfterFailure.trackingPublished).toBe(false);

    // Attempt 2: Retry with same idempotencyKey recovers PENDING -> publishes -> PUBLISHED
    const healthyEb = {
      send: vi.fn().mockResolvedValue({
        FailedEntryCount: 0,
        Entries: [{ EventId: "eb-recovered-99" }],
      }),
    };

    const retryRes = await trackJourneyInAws(
      {
        userId: "usr-alice",
        idempotencyKey: "req-abc",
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
        eventBridge: { client: healthyEb, busName: "FogRouteEventBus" },
      },
    );

    expect(retryRes.created).toBe(false);
    expect(retryRes.eventId).toBe("eb-recovered-99");
    expect(retryRes.journey.trackingPublished).toBe(true);
    expect(healthyEb.send).toHaveBeenCalledTimes(1);

    // Attempt 3: Replay after PUBLISHED does NOT re-emit EventBridge event
    const replayRes = await trackJourneyInAws(
      {
        userId: "usr-alice",
        idempotencyKey: "req-abc",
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
        eventBridge: { client: healthyEb, busName: "FogRouteEventBus" },
      },
    );
    expect(replayRes.created).toBe(false);
    expect(healthyEb.send).toHaveBeenCalledTimes(1);
  });

  it("paginates journeys and enforces user-scoped cursor validation", async () => {
    const mockDdb = {
      send: vi
        .fn()
        .mockResolvedValueOnce({
          Items: [{ userId: "usr-alice", journeyId: "jrn-1" }],
          LastEvaluatedKey: { userId: "usr-alice", journeyId: "jrn-1" },
        })
        .mockResolvedValueOnce({
          Items: [{ userId: "usr-alice", journeyId: "jrn-2" }],
        }),
    };

    const page1 = await listUserJourneys(
      { userId: "usr-alice", limit: 1 },
      { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
    );
    expect(page1.items).toHaveLength(1);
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
      { userId: "usr-alice", limit: 1, cursor: page1.nextCursor! },
      { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
    );
    expect(page2.items[0]?.journeyId).toBe("jrn-2");
    expect(page2.hasMore).toBe(false);
  });

  it("orders user notifications newest-first via ByCreatedAt LSI and paginates deterministically", async () => {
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
    const midNotif: AlertNotification = {
      notificationId: "ntf-mid",
      userId: "usr-alice",
      journeyId: "jrn-3",
      riskTier: "HIGH",
      title: "Mid",
      message: "Mid",
      read: false,
      createdAtIso: "2026-12-18T03:00:00.000Z",
      metadata: {} as AlertNotification["metadata"],
    };
    const oldNotif: AlertNotification = {
      notificationId: "ntf-old",
      userId: "usr-alice",
      journeyId: "jrn-1",
      riskTier: "MODERATE",
      title: "Old",
      message: "Old",
      read: true,
      createdAtIso: "2026-12-18T01:00:00.000Z",
      metadata: {} as AlertNotification["metadata"],
    };

    const mockDdb = {
      send: vi.fn().mockImplementation(async (cmd) => {
        if (cmd.input.Select === "COUNT") {
          return { Count: 2 };
        }
        expect(cmd.input.IndexName).toBe("ByCreatedAt");
        expect(cmd.input.ScanIndexForward).toBe(false);
        if (!cmd.input.ExclusiveStartKey) {
          return {
            Items: [newestNotif, midNotif],
            LastEvaluatedKey: {
              userId: "usr-alice",
              notificationId: "ntf-mid",
              createdAtIso: midNotif.createdAtIso,
            },
          };
        }
        return { Items: [oldNotif] };
      }),
    };

    const page1 = await listUserNotifications(
      { userId: "usr-alice", limit: 2 },
      { docClient: mockDdb, notificationsTable: "FogRouteNotifications" },
    );

    expect(page1.items.map((n) => n.notificationId)).toEqual([
      "ntf-newest",
      "ntf-mid",
    ]);
    expect(page1.unreadCount).toBe(2);
    expect(page1.hasMore).toBe(true);

    const page2 = await listUserNotifications(
      { userId: "usr-alice", limit: 2, cursor: page1.nextCursor! },
      { docClient: mockDdb, notificationsTable: "FogRouteNotifications" },
    );
    expect(page2.items.map((n) => n.notificationId)).toEqual(["ntf-old"]);
    expect(page2.hasMore).toBe(false);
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

  it("rejects spoofed userId in POST /api/journeys and executes end-to-end AWS mode with verified session", async () => {
    const verifiedSession = async () => ({
      userId: "usr-verified-1",
      provider: "cognito-test",
    });

    const store = new Map<string, PersistedJourneyRecord>();
    const mockDdb = {
      send: vi.fn().mockImplementation(async (cmd) => {
        const name = cmd.constructor.name;
        if (name === "PutCommand") {
          const item = cmd.input.Item as PersistedJourneyRecord;
          store.set(`${item.userId}#${item.journeyId}`, structuredClone(item));
          return {};
        }
        if (name === "UpdateCommand") {
          const { userId, journeyId } = cmd.input.Key as {
            userId: string;
            journeyId: string;
          };
          const rec = store.get(`${userId}#${journeyId}`)!;
          rec.trackingPublished = true;
          rec.eventDispatchStatus = "PUBLISHED";
          return { Attributes: structuredClone(rec) };
        }
        if (name === "QueryCommand") {
          return { Items: Array.from(store.values()) };
        }
        return {};
      }),
    };
    const mockEb = {
      send: vi.fn().mockResolvedValue({
        FailedEntryCount: 0,
        Entries: [{ EventId: "eb-api-1" }],
      }),
    };

    const postHandler = createJourneysPostHandler({
      getEnv: () => awsEnv,
      sessionVerifier: verifiedSession,
      dynamo: { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
      eventBridge: { client: mockEb, busName: "FogRouteEventBus" },
    });

    // Reject client-supplied userId spoofing attempt
    const spoofReq = new NextRequest("http://localhost:3000/api/journeys", {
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
    });
    const spoofRes = await postHandler(spoofReq);
    expect(spoofRes.status).toBe(400);

    // Valid authenticated creation
    const validReq = new NextRequest("http://localhost:3000/api/journeys", {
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
    const validRes = await postHandler(validReq);
    expect(validRes.status).toBe(201);
    const validJson = await validRes.json();
    expect(validJson.ok).toBe(true);
    expect(validJson.meta.dataSource).toBe("dynamodb");
    expect(validJson.data.journey.userId).toBe("usr-verified-1");
    expect(validJson.data.eventId).toBe("eb-api-1");

    // GET /api/journeys returns the persisted record for verified session
    const getHandler = createJourneysGetHandler({
      getEnv: () => awsEnv,
      sessionVerifier: verifiedSession,
      dynamo: { docClient: mockDdb, journeysTable: "FogRouteJourneys" },
    });
    const getRes = await getHandler(
      new NextRequest("http://localhost:3000/api/journeys"),
    );
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.meta.dataSource).toBe("dynamodb");
    expect(getJson.data.journeys).toHaveLength(1);
  });
});
