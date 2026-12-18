import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  requireVerifiedSession,
  type SessionVerifier,
} from "@/lib/aws/auth";
import { rejectClientSuppliedUserIdentity } from "@/lib/aws/cognito";
import {
  listUserJourneys,
  listUserNotifications,
  type DynamoDeps,
} from "@/lib/aws/dynamodb";
import { getServerEnv, type ServerEnv } from "@/lib/aws/env";
import {
  evaluateJourneyConnections,
  recommendAlternativeRoutes,
} from "@/lib/engines";
import {
  collectProviderHealthSnapshot,
  SeededWinterRailProvider,
} from "@/lib/providers";
import {
  aggregateOverview,
  getWorstRiskOrUnknown,
  type EvaluatedJourneyItem,
  type ProviderCapabilityStatus,
} from "@/lib/services/platform-aggregation";
import type { AlertNotification, Journey } from "@/lib/types";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";
import { ValidationError } from "@/lib/utils/errors";

const overviewQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(14),
});

export interface OverviewRouteDeps {
  getEnv?: () => ServerEnv;
  sessionVerifier?: SessionVerifier;
  dynamo?: DynamoDeps;
  provider?: SeededWinterRailProvider;
}

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private, must-revalidate",
  Pragma: "no-cache",
} as const;

function buildProviderStatus(
  provider: SeededWinterRailProvider,
): ProviderCapabilityStatus {
  return {
    providerId: provider.providerId,
    providerName: provider.providerName,
    mode: provider.isSimulated ? "SIMULATED" : "LIVE_API",
    isSimulated: provider.isSimulated,
    supportsLiveTelemetry: false,
    supportsLiveWeather: false,
    availability: "AVAILABLE",
    disclaimer:
      "Train schedules, delays, and fog observations come from SeededWinterRailProvider (simulated winter scenarios). No live Indian Railways API is connected.",
  };
}

async function evaluateJourneysWithRecovery(
  journeys: readonly Journey[],
  provider: SeededWinterRailProvider,
  evaluatedAtIso: string,
): Promise<EvaluatedJourneyItem[]> {
  const results: EvaluatedJourneyItem[] = [];

  for (const journey of journeys) {
    let connectionRisks: EvaluatedJourneyItem["connectionRisks"] = [];
    let hasMissingOrStaleData = false;
    try {
      connectionRisks = await evaluateJourneyConnections(journey, provider, {
        evaluatedAtIso,
      });
      hasMissingOrStaleData = connectionRisks.some(
        (r) =>
          r.dataFreshnessStatus === "MISSING" ||
          r.dataFreshnessStatus === "STALE",
      );
    } catch {
      hasMissingOrStaleData = true;
    }

    const worstRisk = getWorstRiskOrUnknown(
      connectionRisks,
      hasMissingOrStaleData,
    );
    const minEffectiveBufferMinutes =
      connectionRisks.length > 0
        ? Math.min(
            ...connectionRisks.map((r) => r.effectiveTransferBufferMinutes),
          )
        : null;

    let recommendation: EvaluatedJourneyItem["recommendation"] = null;
    if (
      (worstRisk === "MODERATE" ||
        worstRisk === "HIGH" ||
        worstRisk === "CRITICAL") &&
      journey.legs.length > 0
    ) {
      try {
        recommendation = await recommendAlternativeRoutes(
          {
            journeyId: journey.journeyId,
            originCode: journey.originCode,
            destinationCode: journey.destinationCode,
            earliestDepartureIso:
              journey.legs[0]?.scheduledDepartureIso ?? evaluatedAtIso,
            maxTransfers: 2,
            maxResults: 3,
            originalWorstRisk: worstRisk,
            evaluatedAtIso,
          },
          provider,
        );
      } catch {
        recommendation = null;
      }
    }

    results.push({
      journey,
      worstRisk,
      connectionRisks,
      recommendation,
      hasMissingOrStaleData,
      minEffectiveBufferMinutes,
    });
  }

  return results;
}

export function createOverviewGetHandler(deps: OverviewRouteDeps = {}) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    rejectClientSuppliedUserIdentity(request);

    const parsed = overviewQuerySchema.safeParse({
      days: request.nextUrl.searchParams.get("days") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid overview query parameters",
      );
    }

    const provider = deps.provider ?? new SeededWinterRailProvider();
    const providerStatus = buildProviderStatus(provider);
    const providerHealthSnapshot = await collectProviderHealthSnapshot(env);
    const [stations, weather] = await Promise.all([
      provider.listStations(),
      provider.listWeatherObservations(),
    ]);

    if (env.FOGROUTE_DATA_MODE === "local") {
      const referenceIso = provider.getReferenceTimeIso();
      const sampleJourneys = await provider.listSampleJourneys();
      const evaluatedJourneys = await evaluateJourneysWithRecovery(
        sampleJourneys,
        provider,
        referenceIso,
      );

      const notifications: Array<AlertNotification & { deliveryState: string }> =
        [];
      for (const item of evaluatedJourneys) {
        for (const r of item.connectionRisks) {
          if (r.riskTier !== "LOW") {
            notifications.push({
              notificationId: `ntf-${item.journey.journeyId}-${r.connectionId}`,
              userId: item.journey.userId,
              journeyId: item.journey.journeyId,
              connectionId: r.connectionId,
              riskTier: r.riskTier,
              title: `${r.riskTier} Connection Risk (${item.journey.originCode} -> ${item.journey.destinationCode})`,
              message: r.explanation,
              recommendedAction: r.recommendedAction,
              read: false,
              deliveryState: "SKIPPED_SNS_DISABLED",
              createdAtIso: referenceIso,
              metadata: item.journey.metadata,
            });
          }
        }
      }

      const aggregation = aggregateOverview({
        evaluatedJourneys,
        notifications,
        weather,
        daysRange: parsed.data.days,
      });

      return apiSuccess(
        {
          dataMode: env.FOGROUTE_DATA_MODE,
          runtimeMode: providerHealthSnapshot.readiness.runtimeMode,
          readiness: providerHealthSnapshot.readiness,
          providerHealth: {
            railway: providerHealthSnapshot.railway,
            weather: providerHealthSnapshot.weather,
          },
          generatedAtIso: referenceIso,
          providerStatus,
          evaluatedJourneys,
          notifications,
          stations,
          weather,
          aggregation,
        },
        { dataSource: "seeded", headers: PRIVATE_NO_STORE_HEADERS },
      );
    }

    // AWS mode: strict Cognito auth + DynamoDB user-scoped reads; never falls back to seed journeys
    const session = await requireVerifiedSession(
      request,
      deps.sessionVerifier,
    );
    const [journeysRes, notifsRes] = await Promise.all([
      listUserJourneys(
        { userId: session.userId, limit: 50 },
        {
          docClient: deps.dynamo?.docClient,
          journeysTable:
            deps.dynamo?.journeysTable ?? env.DYNAMODB_TABLE_JOURNEYS,
        },
      ),
      listUserNotifications(
        { userId: session.userId, limit: 50 },
        {
          docClient: deps.dynamo?.docClient,
          notificationsTable:
            deps.dynamo?.notificationsTable ?? env.DYNAMODB_TABLE_NOTIFICATIONS,
        },
      ),
    ]);

    const evaluatedAtIso = new Date().toISOString();
    const evaluatedJourneys = await evaluateJourneysWithRecovery(
      journeysRes.items,
      provider,
      evaluatedAtIso,
    );
    const notifications = notifsRes.items as Array<
      AlertNotification & { deliveryState?: string }
    >;

    const aggregation = aggregateOverview({
      evaluatedJourneys,
      notifications,
      weather,
      daysRange: parsed.data.days,
    });

    return apiSuccess(
      {
        dataMode: env.FOGROUTE_DATA_MODE,
        runtimeMode: providerHealthSnapshot.readiness.runtimeMode,
        readiness: providerHealthSnapshot.readiness,
        providerHealth: {
          railway: providerHealthSnapshot.railway,
          weather: providerHealthSnapshot.weather,
        },
        generatedAtIso: evaluatedAtIso,
        providerStatus,
        evaluatedJourneys,
        notifications,
        stations,
        weather,
        aggregation,
      },
      { dataSource: "dynamodb", headers: PRIVATE_NO_STORE_HEADERS },
    );
  });
}

export const GET = createOverviewGetHandler();
