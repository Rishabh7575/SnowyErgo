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
  getWorstRiskTier,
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
import { logStructured, sanitizeErrorMessage } from "../shared/logger";

const SERVICE = "ConnectionRiskEvaluator";
const NOTIFICATION_TTL_SECONDS = 30 * 24 * 60 * 60;
const PROCESSED_EVENT_TTL_SECONDS = 14 * 24 * 60 * 60;

export type SnsDeliveryState =
  | "PENDING"
  | "SENT"
  | "FAILED"
  | "SKIPPED_SNS_DISABLED";

export interface RiskEvaluatorDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  snsClient: Pick<SNSClient, "send">;
  journeysTable: string;
  notificationsTable: string;
  alertsTopicArn: string;
  processedEventsTable?: string;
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
    processedEventsTable:
      process.env.PROCESSED_EVENTS_TABLE ?? "FogRouteProcessedEvents",
    provider: new SeededWinterRailProvider(),
  };
}

async function claimProcessedEventKey(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  processedEventsTable: string,
  eventKey: string,
  nowIso: string,
): Promise<boolean> {
  try {
    await docClient.send(
      new PutCommand({
        TableName: processedEventsTable,
        Item: {
          eventKey,
          service: SERVICE,
          processedAtIso: nowIso,
          expiresAtEpoch:
            Math.floor(Date.now() / 1000) + PROCESSED_EVENT_TTL_SECONDS,
        },
        ConditionExpression: "attribute_not_exists(eventKey)",
      }),
    );
    return true;
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
      return false;
    }
    throw err;
  }
}

export function createRiskEvaluatorHandler(deps: RiskEvaluatorDeps) {
  return async function connectionRiskEvaluator(
    event: EventBridgeEvent<
      | typeof FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED
      | typeof FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
      JourneyTrackedDetail | ConnectionRiskUpdatedDetail
    >,
  ): Promise<{
    action: string;
    persisted?: boolean;
    notified: boolean;
    snsMessageId?: string;
  }> {
    if (event["detail-type"] === FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED) {
      const parsed = journeyTrackedDetailSchema.safeParse(event.detail);
      if (!parsed.success) {
        logStructured("ERROR", SERVICE, "Invalid JourneyTracked payload", {
          issues: parsed.error.issues,
        });
        throw new Error("Invalid JourneyTracked event payload");
      }
      const detail = parsed.data;

      if (deps.processedEventsTable) {
        const claimed = await claimProcessedEventKey(
          deps.docClient,
          deps.processedEventsTable,
          `tracked#${detail.journeyId}#${detail.eventId}`,
          detail.trackedAtIso,
        );
        if (!claimed) {
          logStructured("INFO", SERVICE, "Duplicate JourneyTracked skipped", {
            journeyId: detail.journeyId,
            eventId: detail.eventId,
          });
          return { action: "DUPLICATE_SKIPPED", notified: false };
        }
      }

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

      const worstTier = getWorstRiskTier(risks.map((r) => r.riskTier));
      const initialEpoch =
        worstTier === "HIGH" || worstTier === "CRITICAL" ? 1 : 0;

      await deps.docClient.send(
        new UpdateCommand({
          TableName: deps.journeysTable,
          Key: { userId: journey.userId, journeyId: journey.journeyId },
          UpdateExpression:
            "SET riskTier = :tier, alertEpoch = :epoch, connectionRisks = :risks, updatedAtIso = :updated",
          ExpressionAttributeValues: {
            ":tier": worstTier,
            ":epoch": initialEpoch,
            ":risks": risks.map((r) => ({
              connectionId: r.connectionId,
              riskTier: r.riskTier,
              effectiveTransferBufferMinutes: r.effectiveTransferBufferMinutes,
              explanation: r.explanation,
              recommendedAction: r.recommendedAction,
            })),
            ":updated": detail.trackedAtIso,
          },
        }),
      );

      logStructured("INFO", SERVICE, "Evaluated initial tracked journey", {
        journeyId: journey.journeyId,
        connectionsEvaluated: risks.length,
        riskTier: worstTier,
      });

      return { action: "INITIAL_EVALUATION_COMPLETE", notified: false };
    }

    if (event["detail-type"] === FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED) {
      const parsed = connectionRiskUpdatedDetailSchema.safeParse(event.detail);
      if (!parsed.success) {
        logStructured("ERROR", SERVICE, "Invalid ConnectionRiskUpdated payload", {
          issues: parsed.error.issues,
        });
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

      const notificationId = buildIdempotentNotificationId(
        detail.journeyId,
        detail.connectionId,
        detail.riskTier,
        detail.alertEpoch,
      );
      const expiresAtEpoch =
        Math.floor(Date.now() / 1000) + NOTIFICATION_TTL_SECONDS;
      const hasTopicArn = Boolean(deps.alertsTopicArn?.trim());

      // 1. Persist notification DURABLY BEFORE any SNS Publish attempt
      let shouldPublishSns = true;
      let priorAttemptCount = 0;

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
              alertEpoch: detail.alertEpoch,
              title: `FogRoute ${detail.riskTier} Connection Alert`,
              message: `Effective buffer ${detail.effectiveBufferMinutes}m. ${recoverySummary}`,
              recommendedAction: detail.recommendedAction,
              read: false,
              deliveryState: hasTopicArn ? "PENDING" : "SKIPPED_SNS_DISABLED",
              snsPublished: false,
              attemptCount: 0,
              lastAttemptedAtIso: null,
              snsMessageId: null,
              lastError: null,
              createdAtIso: detail.evaluatedAtIso,
              expiresAtEpoch,
            },
            ConditionExpression: "attribute_not_exists(notificationId)",
          }),
        );
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
          const existingRes = await deps.docClient.send(
            new GetCommand({
              TableName: deps.notificationsTable,
              Key: { userId: detail.userId, notificationId },
            }),
          );
          const existing = existingRes.Item as
            | {
                snsPublished?: boolean;
                deliveryState?: SnsDeliveryState;
                attemptCount?: number;
                snsMessageId?: string | null;
              }
            | undefined;

          priorAttemptCount = existing?.attemptCount ?? 0;

          if (existing?.deliveryState === "SENT" || existing?.snsPublished) {
            shouldPublishSns = false;
            logStructured("INFO", SERVICE, "Duplicate notification suppressed", {
              notificationId,
              alertEpoch: detail.alertEpoch,
              snsMessageId: existing.snsMessageId ?? undefined,
            });
          } else {
            logStructured(
              "INFO",
              SERVICE,
              "Retrying SNS delivery for pending/failed notification",
              {
                notificationId,
                priorAttemptCount,
              },
            );
          }
        } else {
          throw err;
        }
      }

      if (!hasTopicArn) {
        logStructured(
          "INFO",
          SERVICE,
          "SNS topic ARN not configured; skipping SNS publish",
          {
            notificationId,
          },
        );
        return {
          action: "ALERT_PERSISTED_SNS_DISABLED",
          persisted: true,
          notified: false,
        };
      }

      if (!shouldPublishSns) {
        logStructured("INFO", SERVICE, "Processed risk alert", {
          notificationId,
          alertEpoch: detail.alertEpoch,
          snsPublished: false,
        });
        return {
          action: "DUPLICATE_ALERT_SUPPRESSED",
          persisted: true,
          notified: false,
        };
      }

      const attemptedAtIso = new Date().toISOString();
      const nextAttemptCount = priorAttemptCount + 1;

      try {
        const snsRes = await deps.snsClient.send(
          new PublishCommand({
            TopicArn: deps.alertsTopicArn,
            Subject: `[FogRoute ${detail.riskTier}] Connection Alert for ${detail.journeyId}`,
            Message: [
              `FogRoute Winter Connection Alert`,
              `Journey: ${detail.journeyId}`,
              `Connection: ${detail.connectionId}`,
              `Risk Tier: ${detail.riskTier}`,
              `Effective Transfer Buffer: ${detail.effectiveBufferMinutes}m`,
              `Recommended Recovery: ${recoverySummary}`,
              `Evaluated At: ${detail.evaluatedAtIso}`,
            ].join("\n"),
          }),
        );

        const messageId = snsRes.MessageId ?? null;
        await deps.docClient.send(
          new UpdateCommand({
            TableName: deps.notificationsTable,
            Key: { userId: detail.userId, notificationId },
            UpdateExpression:
              "SET deliveryState = :sent, snsPublished = :trueVal, attemptCount = :attempts, lastAttemptedAtIso = :attemptedAt, snsMessageId = :msgId, lastError = :nullVal",
            ExpressionAttributeValues: {
              ":sent": "SENT",
              ":trueVal": true,
              ":attempts": nextAttemptCount,
              ":attemptedAt": attemptedAtIso,
              ":msgId": messageId,
              ":nullVal": null,
            },
          }),
        );

        logStructured("INFO", SERVICE, "Processed risk alert", {
          notificationId,
          alertEpoch: detail.alertEpoch,
          snsPublished: true,
          snsMessageId: messageId ?? undefined,
          attemptCount: nextAttemptCount,
        });

        return {
          action: "ALERT_PROCESSED",
          persisted: true,
          notified: true,
          ...(messageId ? { snsMessageId: messageId } : {}),
        };
      } catch (snsErr) {
        const safeErr = sanitizeErrorMessage(snsErr);
        await deps.docClient.send(
          new UpdateCommand({
            TableName: deps.notificationsTable,
            Key: { userId: detail.userId, notificationId },
            UpdateExpression:
              "SET deliveryState = :failed, attemptCount = :attempts, lastAttemptedAtIso = :attemptedAt, lastError = :err",
            ExpressionAttributeValues: {
              ":failed": "FAILED",
              ":attempts": nextAttemptCount,
              ":attemptedAt": attemptedAtIso,
              ":err": safeErr,
            },
          }),
        );
        logStructured("ERROR", SERVICE, "SNS Publish failed; recorded attempt for retry", {
          notificationId,
          attemptCount: nextAttemptCount,
          error: safeErr,
        });
        throw snsErr;
      }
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
