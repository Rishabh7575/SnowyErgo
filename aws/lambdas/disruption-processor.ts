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
  getWorstRiskTier,
  RISK_SEVERITY_ORDER,
  trainDisruptionDetectedDetailSchema,
  type ConnectionRiskUpdatedDetail,
  type TrainDisruptionDetectedDetail,
} from "../../src/lib/aws/events";
import { evaluateJourneyConnections } from "../../src/lib/engines";
import { SeededWinterRailProvider } from "../../src/lib/providers";
import type { Journey, RiskTier, TrainStatusCode } from "../../src/lib/types";
import { addMinutesToIso, diffMinutes } from "../../src/lib/utils/timezone";
import { logStructured } from "../shared/logger";

const SERVICE = "DisruptionProcessor";
const TELEMETRY_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface PersistedCorridorJourney extends Journey {
  corridorId: string;
  riskTier?: RiskTier;
  alertEpoch?: number;
}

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

function applyDisruptionToJourney(
  journey: PersistedCorridorJourney,
  detail: TrainDisruptionDetectedDetail,
): { updatedJourney: PersistedCorridorJourney; affected: boolean } {
  const updated = structuredClone(journey);
  const updatedLegIds = new Set<string>();

  for (const leg of updated.legs) {
    if (
      leg.trainId === detail.trainId ||
      leg.trainNumber === detail.trainNumber
    ) {
      updatedLegIds.add(leg.legId);
      leg.estimatedDelayMinutes = detail.delayMinutes;
      leg.estimatedArrivalIso = addMinutesToIso(
        leg.scheduledArrivalIso,
        detail.delayMinutes,
      );
      leg.estimatedDepartureIso = addMinutesToIso(
        leg.scheduledDepartureIso,
        Math.min(detail.delayMinutes, leg.estimatedDelayMinutes),
      );
      leg.statusCode = detail.statusCode as TrainStatusCode;
      leg.metadata = {
        ...leg.metadata,
        observedAtIso: detail.observedAtIso,
        fetchedAtIso: detail.observedAtIso,
        freshnessAgeMinutes: 0,
        availability: "AVAILABLE",
      };
    }
  }

  if (updatedLegIds.size === 0) {
    return { updatedJourney: updated, affected: false };
  }

  for (const conn of updated.connections) {
    if (updatedLegIds.has(conn.incomingLegId)) {
      const incoming = updated.legs.find((l) => l.legId === conn.incomingLegId);
      if (incoming) {
        conn.transferWindow.incomingArrivalEstimatedIso =
          incoming.estimatedArrivalIso;
        conn.transferWindow.effectiveBufferMinutes =
          Math.round(
            (diffMinutes(
              incoming.estimatedArrivalIso,
              conn.transferWindow.outgoingDepartureScheduledIso,
            ) -
              conn.transferWindow.requiredTransferMinutes) *
              100,
          ) / 100;
      }
    }
  }

  updated.updatedAtIso = detail.observedAtIso;
  return { updatedJourney: updated, affected: true };
}

function computeNextAlertEpoch(
  previousRiskTier: RiskTier,
  newRiskTier: RiskTier,
  currentEpoch: number,
): number {
  const wasAlertable =
    previousRiskTier === "HIGH" || previousRiskTier === "CRITICAL";
  const isAlertable = newRiskTier === "HIGH" || newRiskTier === "CRITICAL";

  if (!wasAlertable && isAlertable) {
    return currentEpoch + 1;
  }
  if (previousRiskTier === "HIGH" && newRiskTier === "CRITICAL") {
    return currentEpoch + 1;
  }
  if (isAlertable && currentEpoch === 0) {
    return 1;
  }
  return currentEpoch;
}

async function queryActiveCorridorJourneysPaginated(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  journeysTable: string,
  corridorId: string,
): Promise<PersistedCorridorJourney[]> {
  const items: PersistedCorridorJourney[] = [];
  let lastEvaluatedKey: Record<string, unknown> | undefined;

  do {
    const res = await docClient.send(
      new QueryCommand({
        TableName: journeysTable,
        IndexName: "ByCorridorStatus",
        KeyConditionExpression: "corridorId = :cor AND #status = :active",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":cor": corridorId,
          ":active": "ACTIVE",
        },
        ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
      }),
    );
    if (res.Items) {
      items.push(...(res.Items as PersistedCorridorJourney[]));
    }
    lastEvaluatedKey = res.LastEvaluatedKey as
      | Record<string, unknown>
      | undefined;
  } while (lastEvaluatedKey);

  return items;
}

export function createDisruptionProcessorHandler(
  deps: DisruptionProcessorDeps,
) {
  return async function disruptionProcessor(
    event: EventBridgeEvent<
      typeof FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
      TrainDisruptionDetectedDetail
    >,
  ): Promise<{
    journeysScanned: number;
    journeysEvaluated: number;
    riskEventsEmitted: number;
  }> {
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

    const corridorJourneys = await queryActiveCorridorJourneysPaginated(
      deps.docClient,
      deps.journeysTable,
      detail.corridorId,
    );

    let journeysEvaluated = 0;
    const riskEvents: Array<{
      Source: string;
      DetailType: string;
      EventBusName: string;
      Detail: string;
    }> = [];

    for (const rawJourney of corridorJourneys) {
      const { updatedJourney, affected } = applyDisruptionToJourney(
        rawJourney,
        detail,
      );
      if (!affected) {
        continue;
      }

      const risks = await evaluateJourneyConnections(
        updatedJourney,
        deps.provider,
        { evaluatedAtIso: detail.observedAtIso },
      );

      if (risks.length === 0) continue;
      journeysEvaluated += 1;

      const worstTier = getWorstRiskTier(risks.map((r) => r.riskTier));
      let worstConnRisk = risks[0]!;
      for (const r of risks) {
        if (
          RISK_SEVERITY_ORDER[r.riskTier] >
            RISK_SEVERITY_ORDER[worstConnRisk.riskTier] ||
          (r.riskTier === worstConnRisk.riskTier &&
            r.effectiveTransferBufferMinutes <
              worstConnRisk.effectiveTransferBufferMinutes)
        ) {
          worstConnRisk = r;
        }
      }

      const previousRiskTier: RiskTier = rawJourney.riskTier ?? "LOW";
      const nextAlertEpoch = computeNextAlertEpoch(
        previousRiskTier,
        worstTier,
        rawJourney.alertEpoch ?? 0,
      );

      await deps.docClient.send(
        new UpdateCommand({
          TableName: deps.journeysTable,
          Key: { userId: rawJourney.userId, journeyId: rawJourney.journeyId },
          UpdateExpression:
            "SET legs = :legs, connections = :conns, riskTier = :tier, alertEpoch = :epoch, connectionRisks = :risks, updatedAtIso = :updated, lastEvaluatedEventId = :evtId",
          ExpressionAttributeValues: {
            ":legs": updatedJourney.legs,
            ":conns": updatedJourney.connections,
            ":tier": worstTier,
            ":epoch": nextAlertEpoch,
            ":risks": risks.map((r) => ({
              connectionId: r.connectionId,
              riskTier: r.riskTier,
              effectiveTransferBufferMinutes: r.effectiveTransferBufferMinutes,
              explanation: r.explanation,
              recommendedAction: r.recommendedAction,
            })),
            ":updated": detail.observedAtIso,
            ":evtId": detail.eventId,
          },
        }),
      );

      const riskDetail: ConnectionRiskUpdatedDetail = {
        eventId: `${detail.eventId}-${worstConnRisk.connectionId}`,
        journeyId: rawJourney.journeyId,
        userId: rawJourney.userId,
        connectionId: worstConnRisk.connectionId,
        previousRiskTier,
        riskTier: worstTier,
        alertEpoch: nextAlertEpoch,
        effectiveBufferMinutes: worstConnRisk.effectiveTransferBufferMinutes,
        heuristicRiskScore: worstConnRisk.heuristicRiskScore,
        connectionSuccessProbability:
          worstConnRisk.connectionSuccessProbability,
        recommendedAction: worstConnRisk.recommendedAction,
        evaluatedAtIso: worstConnRisk.evaluatedAtIso,
      };

      riskEvents.push({
        Source: FOGROUTE_EVENT_SOURCE,
        DetailType: FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
        EventBusName: deps.eventBusName,
        Detail: JSON.stringify(riskDetail),
      });
    }

    let totalFailedEntries = 0;
    for (let i = 0; i < riskEvents.length; i += 10) {
      const putRes = await deps.eventBridgeClient.send(
        new PutEventsCommand({ Entries: riskEvents.slice(i, i + 10) }),
      );
      const failed = putRes.FailedEntryCount ?? 0;
      if (failed > 0) {
        totalFailedEntries += failed;
        logStructured("ERROR", SERVICE, "EventBridge PutEvents batch failed", {
          failedCount: failed,
          entries: putRes.Entries,
        });
      }
    }

    if (totalFailedEntries > 0) {
      throw new Error(
        `Failed to publish ${totalFailedEntries} ConnectionRiskUpdated event(s) to EventBridge`,
      );
    }

    logStructured("INFO", SERVICE, "Processed corridor disruption", {
      corridorId: detail.corridorId,
      journeysScanned: corridorJourneys.length,
      journeysEvaluated,
      riskEventsEmitted: riskEvents.length,
    });

    return {
      journeysScanned: corridorJourneys.length,
      journeysEvaluated,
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
