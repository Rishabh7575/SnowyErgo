import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { EventBridgeEvent } from "aws-lambda";
import {
  buildIdempotentNotificationId,
  connectionRiskUpdatedDetailSchema,
  FOGROUTE_EVENT_TYPES,
  journeyTrackedDetailSchema,
  type ConnectionRiskUpdatedDetail,
  type JourneyTrackedDetail,
} from "../../src/lib/aws/events";
import {
  evaluateJourneyConnections,
  recommendAlternativeRoutes,
} from "../../src/lib/engines";
import { SeededWinterRailProvider } from "../../src/lib/providers";
import type { Journey } from "../../src/lib/types";
import { logStructured } from "../shared/logger";

const SERVICE = "ConnectionRiskEvaluator";
const NOTIFICATION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface RiskEvaluatorDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  snsClient: Pick<SNSClient, "send">;
  journeysTable: string;
  notificationsTable: string;
  alertsTopicArn: string;
  provider: SeededWinterRailProvider;
}

function getDefaultDeps(): RiskEvaluatorDeps {
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION;
  return {
    docClient: DynamoDBDocumentClient.from(new DynamoDBClient({ region })),
    snsClient: new SNSClient({ region }),
    journeysTable: process.env.JOURNEYS_TABLE ?? "FogRouteJourneys",
    notificationsTable:
      process.env.NOTIFICATIONS_TABLE ?? "FogRouteNotifications",
    alertsTopicArn: process.env.ALERTS_TOPIC_ARN ?? "",
    provider: new SeededWinterRailProvider(),
  };
}

export function createRiskEvaluatorHandler(deps: RiskEvaluatorDeps) {
  return async function connectionRiskEvaluator(
    event: EventBridgeEvent<
      | typeof FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED
      | typeof FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
      JourneyTrackedDetail | ConnectionRiskUpdatedDetail
    >,
  ): Promise<{ action: string; notified: boolean }> {
    if (event["detail-type"] === FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED) {
      const parsed = journeyTrackedDetailSchema.safeParse(event.detail);
      if (!parsed.success) {
        throw new Error("Invalid JourneyTracked event payload");
      }
      const detail = parsed.data;

      const journeyRes = await deps.docClient.send(
        new GetCommand({
          TableName: deps.journeysTable,
          Key: { userId: detail.userId, journeyId: detail.journeyId },
        }),
      );

      const journey = journeyRes.Item as Journey | undefined;
      if (!journey) {
        logStructured("WARN", SERVICE, "Tracked journey not found in DynamoDB", {
          journeyId: detail.journeyId,
        });
        return { action: "JOURNEY_NOT_FOUND", notified: false };
      }

      const risks = await evaluateJourneyConnections(journey, deps.provider, {
        evaluatedAtIso: detail.trackedAtIso,
      });
      const worstTier = risks[0]?.riskTier ?? "LOW";

      await deps.docClient.send(
        new UpdateCommand({
          TableName: deps.journeysTable,
          Key: { userId: journey.userId, journeyId: journey.journeyId },
          UpdateExpression: "SET riskTier = :tier, updatedAtIso = :updated",
          ExpressionAttributeValues: {
            ":tier": worstTier,
            ":updated": detail.trackedAtIso,
          },
        }),
      );

      logStructured("INFO", SERVICE, "Evaluated initial tracked journey", {
        journeyId: journey.journeyId,
        riskTier: worstTier,
      });

      return { action: "INITIAL_EVALUATION_COMPLETE", notified: false };
    }

    if (event["detail-type"] === FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED) {
      const parsed = connectionRiskUpdatedDetailSchema.safeParse(event.detail);
      if (!parsed.success) {
        throw new Error("Invalid ConnectionRiskUpdated event payload");
      }
      const detail = parsed.data;

      if (detail.riskTier !== "HIGH" && detail.riskTier !== "CRITICAL") {
        return { action: "RISK_BELOW_ALERT_THRESHOLD", notified: false };
      }

      const journeyRes = await deps.docClient.send(
        new GetCommand({
          TableName: deps.journeysTable,
          Key: { userId: detail.userId, journeyId: detail.journeyId },
        }),
      );
      const journey = journeyRes.Item as Journey | undefined;

      let recoverySummary = detail.recommendedAction;
      if (journey) {
        const rec = await recommendAlternativeRoutes(
          {
            journeyId: journey.journeyId,
            originCode: journey.originCode,
            destinationCode: journey.destinationCode,
            earliestDepartureIso:
              journey.legs[0]?.scheduledDepartureIso ?? detail.evaluatedAtIso,
            maxTransfers: 2,
            maxResults: 2,
            originalWorstRisk: detail.riskTier,
            evaluatedAtIso: detail.evaluatedAtIso,
          },
          deps.provider,
        );
        if (rec.feasibleAlternativesFound && rec.alternatives[0]) {
          recoverySummary = `${rec.alternatives[0].legs.map((l) => l.trainNumber).join(" -> ")}: ${rec.alternatives[0].whyRecommended}`;
        }
      }

      const dateBucket = detail.evaluatedAtIso.slice(0, 10);
      const notificationId = buildIdempotentNotificationId(
        detail.journeyId,
        detail.connectionId,
        detail.riskTier,
        dateBucket,
      );
      const expiresAtEpoch =
        Math.floor(Date.now() / 1000) + NOTIFICATION_TTL_SECONDS;

      let isNewNotification = true;
      try {
        await deps.docClient.send(
          new PutCommand({
            TableName: deps.notificationsTable,
            Item: {
              userId: detail.userId,
              notificationId,
              journeyId: detail.journeyId,
              connectionId: detail.connectionId,
              riskTier: detail.riskTier,
              title: `FogRoute ${detail.riskTier} Connection Alert`,
              message: `Effective buffer ${detail.effectiveBufferMinutes}m. ${recoverySummary}`,
              read: false,
              createdAtIso: detail.evaluatedAtIso,
              expiresAtEpoch,
            },
            ConditionExpression: "attribute_not_exists(notificationId)",
          }),
        );
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
          isNewNotification = false;
          logStructured("INFO", SERVICE, "Duplicate notification suppressed", {
            notificationId,
          });
        } else {
          throw err;
        }
      }

      if (isNewNotification && deps.alertsTopicArn) {
        await deps.snsClient.send(
          new PublishCommand({
            TopicArn: deps.alertsTopicArn,
            Subject: `[FogRoute ${detail.riskTier}] Connection Alert for ${detail.journeyId}`,
            Message: [
              `FogRoute Winter Connection Alert`,
              `Journey: ${detail.journeyId}`,
              `Risk Tier: ${detail.riskTier}`,
              `Effective Transfer Buffer: ${detail.effectiveBufferMinutes}m`,
              `Recommended Recovery: ${recoverySummary}`,
              `Evaluated At: ${detail.evaluatedAtIso}`,
            ].join("\n"),
          }),
        );
      }

      logStructured("INFO", SERVICE, "Processed risk alert", {
        notificationId,
        isNewNotification,
        snsPublished: isNewNotification && Boolean(deps.alertsTopicArn),
      });

      return {
        action: "ALERT_PROCESSED",
        notified: isNewNotification && Boolean(deps.alertsTopicArn),
      };
    }

    return { action: "IGNORED_EVENT", notified: false };
  };
}

let cachedHandler: ReturnType<typeof createRiskEvaluatorHandler> | undefined;

export async function handler(
  event: EventBridgeEvent<
    | typeof FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED
    | typeof FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
    JourneyTrackedDetail | ConnectionRiskUpdatedDetail
  >,
) {
  if (!cachedHandler) {
    cachedHandler = createRiskEvaluatorHandler(getDefaultDeps());
  }
  return cachedHandler(event);
}
