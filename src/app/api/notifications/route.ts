import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  requireVerifiedSession,
  type SessionVerifier,
} from "@/lib/aws/auth";
import { rejectClientSuppliedUserIdentity } from "@/lib/aws/cognito";
import {
  listUserNotifications,
  markUserNotificationRead,
  type DynamoDeps,
} from "@/lib/aws/dynamodb";
import { getServerEnv, type ServerEnv } from "@/lib/aws/env";
import { evaluateJourneyConnections } from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import type { AlertNotification } from "@/lib/types";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";
import { NotFoundError, ValidationError } from "@/lib/utils/errors";
import { readJsonWithLimit } from "@/lib/utils/request-body";

const listNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().trim().min(1).optional(),
});

const patchNotificationSchema = z.object({
  notificationId: z.string().trim().min(1).max(200),
});

export interface NotificationsRouteDeps {
  getEnv?: () => ServerEnv;
  sessionVerifier?: SessionVerifier;
  dynamo?: DynamoDeps;
  provider?: SeededWinterRailProvider;
}

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private, must-revalidate",
  Pragma: "no-cache",
} as const;

async function getSeededDemoNotifications(
  provider: SeededWinterRailProvider,
): Promise<Array<AlertNotification & { deliveryState: string }>> {
  const referenceIso = provider.getReferenceTimeIso();
  const journeys = await provider.listSampleJourneys();
  const items: Array<AlertNotification & { deliveryState: string }> = [];

  for (const journey of journeys) {
    const risks = await evaluateJourneyConnections(journey, provider, {
      evaluatedAtIso: referenceIso,
    });
    for (const risk of risks) {
      if (risk.riskTier !== "LOW") {
        items.push({
          notificationId: `ntf-${journey.journeyId}-${risk.connectionId}`,
          userId: journey.userId,
          journeyId: journey.journeyId,
          connectionId: risk.connectionId,
          riskTier: risk.riskTier,
          title:
            risk.riskTier === "CRITICAL"
              ? `Missed Connection Projected (${journey.originCode} -> ${journey.destinationCode})`
              : `Tight Transfer Warning (${journey.originCode} -> ${journey.destinationCode})`,
          message: risk.explanation,
          recommendedAction: risk.recommendedAction,
          read: false,
          deliveryState: "SKIPPED_SNS_DISABLED",
          createdAtIso: referenceIso,
          metadata: journey.metadata,
        });
      }
    }
  }

  return items.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

export function createNotificationsGetHandler(
  deps: NotificationsRouteDeps = {},
) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    rejectClientSuppliedUserIdentity(request);
    const sp = request.nextUrl.searchParams;

    const parsed = listNotificationsQuerySchema.safeParse({
      unreadOnly: sp.get("unreadOnly") ?? undefined,
      limit: sp.get("limit") ?? undefined,
      cursor: sp.get("cursor") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid notification query params",
        parsed.error.issues,
      );
    }

    if (env.FOGROUTE_DATA_MODE === "local") {
      const provider = deps.provider ?? new SeededWinterRailProvider();
      const all = await getSeededDemoNotifications(provider);
      const unreadCount = all.filter((n) => !n.read).length;
      const filtered = parsed.data.unreadOnly
        ? all.filter((n) => !n.read)
        : all;

      return apiSuccess(
        {
          notifications: filtered.slice(0, parsed.data.limit),
          nextCursor: null,
          hasMore: false,
          totalCount: filtered.length,
          unreadCount,
          dataMode: env.FOGROUTE_DATA_MODE,
        },
        { dataSource: "seeded", headers: PRIVATE_NO_STORE_HEADERS },
      );
    }

    // AWS mode: fail closed without a verified session, never leak another user's alerts
    const session = await requireVerifiedSession(
      request,
      deps.sessionVerifier,
    );

    const result = await listUserNotifications(
      {
        userId: session.userId,
        unreadOnly: parsed.data.unreadOnly,
        limit: parsed.data.limit,
        cursor: parsed.data.cursor,
      },
      {
        docClient: deps.dynamo?.docClient,
        notificationsTable:
          deps.dynamo?.notificationsTable ?? env.DYNAMODB_TABLE_NOTIFICATIONS,
      },
    );

    return apiSuccess(
      {
        notifications: result.items,
        nextCursor: result.nextCursor,
        hasMore: result.hasMore,
        totalCount: result.totalCount,
        unreadCount: result.unreadCount,
        dataMode: env.FOGROUTE_DATA_MODE,
      },
      { dataSource: "dynamodb", headers: PRIVATE_NO_STORE_HEADERS },
    );
  });
}

export function createNotificationsPatchHandler(
  deps: NotificationsRouteDeps = {},
) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    rejectClientSuppliedUserIdentity(request);

    const body = await readJsonWithLimit(request, 8 * 1024);
    const parsed = patchNotificationSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid notification payload",
        parsed.error.issues,
      );
    }

    if (env.FOGROUTE_DATA_MODE === "local") {
      return apiSuccess(
        {
          notificationId: parsed.data.notificationId,
          read: true,
          persisted: false,
          dataMode: env.FOGROUTE_DATA_MODE,
        },
        { dataSource: "seeded", headers: PRIVATE_NO_STORE_HEADERS },
      );
    }

    const session = await requireVerifiedSession(
      request,
      deps.sessionVerifier,
    );
    const res = await markUserNotificationRead(
      {
        userId: session.userId,
        notificationId: parsed.data.notificationId,
      },
      {
        docClient: deps.dynamo?.docClient,
        notificationsTable:
          deps.dynamo?.notificationsTable ?? env.DYNAMODB_TABLE_NOTIFICATIONS,
      },
    );

    if (!res.updated) {
      throw new NotFoundError(
        "Notification was not found for the authenticated user.",
      );
    }

    return apiSuccess(
      {
        notificationId: parsed.data.notificationId,
        read: true,
        persisted: true,
        dataMode: env.FOGROUTE_DATA_MODE,
      },
      { dataSource: "dynamodb", headers: PRIVATE_NO_STORE_HEADERS },
    );
  });
}

export const GET = createNotificationsGetHandler();
export const PATCH = createNotificationsPatchHandler();
