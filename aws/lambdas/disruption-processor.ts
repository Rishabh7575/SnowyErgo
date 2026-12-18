import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  EventBridgeClient,
  PutEventsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { EventBridgeEvent } from "aws-lambda";
import {
  FOGROUTE_EVENT_SOURCE,
  FOGROUTE_EVENT_TYPES,
  trainDisruptionDetectedDetailSchema,
  type ConnectionRiskUpdatedDetail,
  type TrainDisruptionDetectedDetail,
} from "../../src/lib/aws/events";
import { evaluateJourneyConnections } from "../../src/lib/engines";
import { SeededWinterRailProvider } from "../../src/lib/providers";
import type { Journey } from "../../src/lib/types";
import { logStructured } from "../shared/logger";

const SERVICE = "DisruptionProcessor";
const TELEMETRY_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface DisruptionProcessorDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  eventBridgeClient: Pick<EventBridgeClient, "send">;
  journeysTable: string;
  telemetryTable: string;
  eventBusName: string;
  provider: SeededWinterRailProvider;
}

function getDefaultDeps(): DisruptionProcessorDeps {
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION;
  return {
    docClient: DynamoDBDocumentClient.from(new DynamoDBClient({ region })),
    eventBridgeClient: new EventBridgeClient({ region }),
    journeysTable: process.env.JOURNEYS_TABLE ?? "FogRouteJourneys",
    telemetryTable: process.env.TELEMETRY_TABLE ?? "FogRouteTelemetry",
    eventBusName: process.env.EVENT_BUS_NAME ?? "FogRouteEventBus",
    provider: new SeededWinterRailProvider(),
  };
}

export function createDisruptionProcessorHandler(
  deps: DisruptionProcessorDeps,
) {
  return async function disruptionProcessor(
    event: EventBridgeEvent<
      typeof FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
      TrainDisruptionDetectedDetail
    >,
  ): Promise<{ journeysEvaluated: number; riskEventsEmitted: number }> {
    const parsed = trainDisruptionDetectedDetailSchema.safeParse(event.detail);
    if (!parsed.success) {
      logStructured("ERROR", SERVICE, "Invalid TrainDisruptionDetected payload", {
        issues: parsed.error.issues,
      });
      throw new Error("Invalid TrainDisruptionDetected event payload");
    }

    const detail = parsed.data;
    const expiresAtEpoch =
      Math.floor(Date.now() / 1000) + TELEMETRY_TTL_SECONDS;

    // Persist disruption snapshot idempotently
    try {
      await deps.docClient.send(
        new PutCommand({
          TableName: deps.telemetryTable,
          Item: {
            trainId: detail.trainId,
            observedAt: detail.observedAtIso,
            trainNumber: detail.trainNumber,
            corridorId: detail.corridorId,
            delayMinutes: detail.delayMinutes,
            statusCode: detail.statusCode,
            visibilityMeters: detail.visibilityMeters ?? null,
            isSimulated: detail.isSimulated,
            expiresAtEpoch,
          },
          ConditionExpression: "attribute_not_exists(observedAt)",
        }),
      );
    } catch (err) {
      if ((err as { name?: string }).name !== "ConditionalCheckFailedException") {
        throw err;
      }
    }

    const journeysRes = await deps.docClient.send(
      new QueryCommand({
        TableName: deps.journeysTable,
        IndexName: "ByCorridorStatus",
        KeyConditionExpression: "corridorId = :cor AND #status = :active",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":cor": detail.corridorId,
          ":active": "ACTIVE",
        },
      }),
    );

    const items = (journeysRes.Items ?? []) as Array<
      Journey & { corridorId: string }
    >;

    const riskEvents: Array<{
      Source: string;
      DetailType: string;
      EventBusName: string;
      Detail: string;
    }> = [];

    for (const journey of items) {
      const risks = await evaluateJourneyConnections(journey, deps.provider, {
        evaluatedAtIso: detail.observedAtIso,
      });

      if (risks.length === 0) continue;
      const order = { LOW: 0, MODERATE: 1, HIGH: 2, CRITICAL: 3 } as const;
      let worst = risks[0]!;
      for (const r of risks) {
        if (order[r.riskTier] > order[worst.riskTier]) {
          worst = r;
        }
      }

      await deps.docClient.send(
        new UpdateCommand({
          TableName: deps.journeysTable,
          Key: { userId: journey.userId, journeyId: journey.journeyId },
          UpdateExpression:
            "SET riskTier = :tier, updatedAtIso = :updated, lastEvaluatedEventId = :evtId",
          ExpressionAttributeValues: {
            ":tier": worst.riskTier,
            ":updated": detail.observedAtIso,
            ":evtId": detail.eventId,
          },
        }),
      );

      const riskDetail: ConnectionRiskUpdatedDetail = {
        eventId: `${detail.eventId}-${worst.connectionId}`,
        journeyId: journey.journeyId,
        userId: journey.userId,
        connectionId: worst.connectionId,
        riskTier: worst.riskTier,
        effectiveBufferMinutes: worst.effectiveTransferBufferMinutes,
        heuristicRiskScore: worst.heuristicRiskScore,
        connectionSuccessProbability: worst.connectionSuccessProbability,
        recommendedAction: worst.recommendedAction,
        evaluatedAtIso: worst.evaluatedAtIso,
      };

      riskEvents.push({
        Source: FOGROUTE_EVENT_SOURCE,
        DetailType: FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
        EventBusName: deps.eventBusName,
        Detail: JSON.stringify(riskDetail),
      });
    }

    for (let i = 0; i < riskEvents.length; i += 10) {
      await deps.eventBridgeClient.send(
        new PutEventsCommand({ Entries: riskEvents.slice(i, i + 10) }),
      );
    }

    logStructured("INFO", SERVICE, "Processed corridor disruption", {
      corridorId: detail.corridorId,
      journeysEvaluated: items.length,
      riskEventsEmitted: riskEvents.length,
    });

    return {
      journeysEvaluated: items.length,
      riskEventsEmitted: riskEvents.length,
    };
  };
}

let cachedHandler:
  | ReturnType<typeof createDisruptionProcessorHandler>
  | undefined;

export async function handler(
  event: EventBridgeEvent<
    typeof FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
    TrainDisruptionDetectedDetail
  >,
) {
  if (!cachedHandler) {
    cachedHandler = createDisruptionProcessorHandler(getDefaultDeps());
  }
  return cachedHandler(event);
}
