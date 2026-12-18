import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  requireVerifiedSession,
  type SessionVerifier,
} from "@/lib/aws/auth";
import { rejectClientSuppliedUserIdentity } from "@/lib/aws/cognito";
import {
  listUserNotifications,
  type DynamoDeps,
} from "@/lib/aws/dynamodb";
import { getServerEnv, type ServerEnv } from "@/lib/aws/env";
import { evaluateJourneyConnections } from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import type { AlertNotification } from "@/lib/types";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";
import { ValidationError } from "@/lib/utils/errors";

const listNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().trim().min(1).optional(),
});

export interface NotificationsRouteDeps {
  getEnv?: () => ServerEnv;
  sessionVerifier?: SessionVerifier;
  dynamo?: DynamoDeps;
  provider?: SeededWinterRailProvider;
}

async function getSeededDemoNotifications(
  provider: SeededWinterRailProvider,
): Promise<AlertNotification[]> {
  const referenceIso = provider.getReferenceTimeIso();
  const journeys = await provider.listSampleJourneys();
  const items: AlertNotification[] = [];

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
        { dataSource: "seeded" },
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
      { dataSource: "dynamodb" },
    );
  });
}

export const GET = createNotificationsGetHandler();
