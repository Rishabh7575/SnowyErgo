import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { createOverviewGetHandler } from "@/app/api/overview/route";
import { createNotificationsPatchHandler } from "@/app/api/notifications/route";
import { parseServerEnv } from "@/lib/aws/env";
import {
  aggregateOverview,
  deduplicateNotifications,
  getWorstRiskOrUnknown,
  summarizeNotificationDelivery,
} from "@/lib/services/platform-aggregation";
import type { AlertNotification } from "@/lib/types";

describe("Platform Overview API, AWS/Local Separation, Aggregation & Isolation", () => {
  const localEnv = parseServerEnv({ FOGROUTE_DATA_MODE: "local" });
  const awsEnv = parseServerEnv({
    FOGROUTE_DATA_MODE: "aws",
    AWS_REGION: "eu-north-1",
    DYNAMODB_TABLE_JOURNEYS: "FogRouteJourneys",
    DYNAMODB_TABLE_NOTIFICATIONS: "FogRouteNotifications",
  });

  it("returns explicitly simulated seeded overview in local mode with private no-store caching", async () => {
    const handler = createOverviewGetHandler({ getEnv: () => localEnv });
    const res = await handler(
      new NextRequest("http://localhost:3000/api/overview?days=14"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("cache-control")).toContain("private");

    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.meta.dataSource).toBe("seeded");
    expect(json.data.providerStatus.isSimulated).toBe(true);
    expect(json.data.providerStatus.supportsLiveTelemetry).toBe(false);
    expect(json.data.evaluatedJourneys.length).toBeGreaterThan(0);
  });

  it("fails closed in AWS mode when unauthenticated and never falls back to seed journeys when user has zero journeys", async () => {
    const unauthHandler = createOverviewGetHandler({ getEnv: () => awsEnv });
    const unauthRes = await unauthHandler(
      new NextRequest("http://localhost:3000/api/overview"),
    );
    expect(unauthRes.status).toBe(401);

    const mockDdb = {
      send: vi.fn().mockImplementation(async (cmd) => {
        if (cmd.input.Select === "COUNT") return { Count: 0 };
        return { Items: [] };
      }),
    };
    const authHandler = createOverviewGetHandler({
      getEnv: () => awsEnv,
      sessionVerifier: async () => ({
        userId: "sub-new-user",
        provider: "cognito",
      }),
      dynamo: {
        docClient: mockDdb,
        journeysTable: "FogRouteJourneys",
        notificationsTable: "FogRouteNotifications",
      },
    });

    const emptyRes = await authHandler(
      new NextRequest("http://localhost:3000/api/overview"),
    );
    expect(emptyRes.status).toBe(200);
    const emptyJson = await emptyRes.json();
    expect(emptyJson.meta.dataSource).toBe("dynamodb");
    // Must stay empty — NEVER inject seeded demo journeys in AWS mode!
    expect(emptyJson.data.evaluatedJourneys).toEqual([]);
    expect(emptyJson.data.aggregation.activeJourneysCount).toBe(0);
    expect(emptyJson.data.aggregation.sampleSizeNotice).toContain(
      "Small sample size",
    );
  });

  it("deduplicates notifications in analytics, distinguishes SNS delivery states, and never treats missing data as zero risk", () => {
    expect(getWorstRiskOrUnknown([], true)).toBe("UNKNOWN");
    expect(getWorstRiskOrUnknown([], false)).toBe("LOW");

    const baseNotif: AlertNotification & { deliveryState: string } = {
      notificationId: "ntf-dup-1",
      userId: "usr-1",
      journeyId: "jrn-1",
      riskTier: "CRITICAL",
      title: "Critical",
      message: "Critical",
      read: false,
      deliveryState: "SENT",
      createdAtIso: new Date().toISOString(),
      metadata: {} as AlertNotification["metadata"],
    };

    const deduped = deduplicateNotifications([
      baseNotif,
      baseNotif,
      { ...baseNotif, notificationId: "ntf-2", read: true, deliveryState: "FAILED" },
    ]);
    expect(deduped).toHaveLength(2);

    const summary = summarizeNotificationDelivery([
      baseNotif,
      baseNotif,
      { ...baseNotif, notificationId: "ntf-2", read: true, deliveryState: "FAILED" },
      {
        ...baseNotif,
        notificationId: "ntf-3",
        read: false,
        deliveryState: "SKIPPED_SNS_DISABLED",
      },
    ]);
    expect(summary.total).toBe(3);
    expect(summary.unread).toBe(2);
    expect(summary.sent).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.skippedSnsDisabled).toBe(1);

    const agg = aggregateOverview({
      evaluatedJourneys: [],
      notifications: deduped,
      weather: [],
      daysRange: 7,
    });
    expect(agg.analyticsSeries).toHaveLength(1);
    expect(agg.analyticsSeries[0]?.alerts).toBe(2);
    expect(agg.sampleSizeNotice).toBeTruthy();
  });

  it("enforces user isolation on PATCH /api/notifications and rejects missing cross-user records with 404", async () => {
    const patchHandler = createNotificationsPatchHandler({
      getEnv: () => awsEnv,
      sessionVerifier: async () => ({
        userId: "sub-alice",
        provider: "cognito",
      }),
      dynamo: {
        docClient: {
          send: vi.fn().mockRejectedValue(
            Object.assign(new Error("ConditionalCheckFailedException"), {
              name: "ConditionalCheckFailedException",
            }),
          ),
        },
        notificationsTable: "FogRouteNotifications",
      },
    });

    const res = await patchHandler(
      new NextRequest("http://localhost:3000/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: "ntf-belonging-to-bob" }),
      }),
    );
    expect(res.status).toBe(404);
  });
});
