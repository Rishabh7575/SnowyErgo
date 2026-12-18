import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  EventBridgeClient,
  PutEventsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { EventBridgeEvent } from "aws-lambda";
import {
  buildConnectionRiskOutboxId,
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
const PROCESSED_EVENT_TTL_SECONDS = 14 * 24 * 60 * 60;
const OUTBOX_TTL_SECONDS = 30 * 24 * 60 * 60;
const MATERIAL_BUFFER_CHANGE_THRESHOLD_MINS = 10;

export interface PersistedCorridorJourney extends Journey {
  corridorId: string;
  riskTier?: RiskTier;
  alertEpoch?: number;
  connectionRisks?: Array<{
    connectionId: string;
    riskTier: RiskTier;
    effectiveTransferBufferMinutes: number;
    explanation: string;
    recommendedAction: string;
  }>;
  lastEvaluatedEventId?: string;
}

export interface DisruptionProcessorDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  eventBridgeClient: Pick<EventBridgeClient, "send">;
  journeysTable: string;
  telemetryTable: string;
  eventBusName: string;
  outboxTable?: string;
  processedEventsTable?: string;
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
    outboxTable: process.env.OUTBOX_TABLE ?? "FogRouteOutbox",
    processedEventsTable:
      process.env.PROCESSED_EVENTS_TABLE ?? "FogRouteProcessedEvents",
    provider: new SeededWinterRailProvider(),
  };
}

/**
 * Applies `detail.delayMinutes` as an ABSOLUTE cumulative delay relative to
 * scheduled timetable timestamps (`scheduledArrivalIso + delayMinutes`), so
 * repeated evaluations remain idempotent.
 *
 * Out-of-order guard: skips legs whose existing `metadata.observedAtIso` is
 * strictly newer than `detail.observedAtIso`.
 * Departure guard: only adjusts `estimatedDepartureIso` if `detail.observedAtIso`
 * is strictly prior to the leg's `scheduledDepartureIso`; once a leg has already
 * departed its origin station, subsequent en-route fog delays shift arrival only.
 */
export function applyDisruptionToJourney(
  journey: PersistedCorridorJourney,
  detail: TrainDisruptionDetectedDetail,
): {
  updatedJourney: PersistedCorridorJourney;
  affected: boolean;
  skippedOutOfOrder: boolean;
} {
  const updated = structuredClone(journey);
  const updatedLegIds = new Set<string>();
  let skippedOutOfOrder = false;
  const eventObsMs = Date.parse(detail.observedAtIso);

  for (const leg of updated.legs) {
    if (
      leg.trainId !== detail.trainId &&
      leg.trainNumber !== detail.trainNumber
    ) {
      continue;
    }

    const existingObsMs = leg.metadata?.observedAtIso
      ? Date.parse(leg.metadata.observedAtIso)
      : Number.NaN;
    if (
      !Number.isNaN(existingObsMs) &&
      !Number.isNaN(eventObsMs) &&
      eventObsMs < existingObsMs
    ) {
      skippedOutOfOrder = true;
      continue;
    }

    // Protect live provider state: simulated/seeded demo events MUST NOT overwrite real provider updates
    if (leg.metadata?.isSimulated === false && detail.isSimulated === true) {
      skippedOutOfOrder = true;
      continue;
    }

    updatedLegIds.add(leg.legId);
    // delayMinutes is defined strictly as cumulative absolute delay from schedule
    leg.estimatedDelayMinutes = detail.delayMinutes;
    leg.estimatedArrivalIso = addMinutesToIso(
      leg.scheduledArrivalIso,
      detail.delayMinutes,
    );

    const schedDepMs = Date.parse(leg.scheduledDepartureIso);
    if (!Number.isNaN(eventObsMs) && !Number.isNaN(schedDepMs) && eventObsMs < schedDepMs) {
      leg.estimatedDepartureIso = addMinutesToIso(
        leg.scheduledDepartureIso,
        detail.delayMinutes,
      );
    }

    leg.statusCode = detail.statusCode as TrainStatusCode;
    leg.metadata = {
      ...leg.metadata,
      observedAtIso: detail.observedAtIso,
      fetchedAtIso: detail.observedAtIso,
      freshnessAgeMinutes: 0,
      availability: "AVAILABLE",
    };
  }

  if (updatedLegIds.size === 0) {
    return {
      updatedJourney: updated,
      affected: false,
      skippedOutOfOrder,
    };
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
    if (updatedLegIds.has(conn.outgoingLegId)) {
      const outgoing = updated.legs.find((l) => l.legId === conn.outgoingLegId);
      if (outgoing) {
        conn.transferWindow.outgoingDepartureEstimatedIso =
          outgoing.estimatedDepartureIso;
      }
    }
  }

  updated.updatedAtIso = detail.observedAtIso;
  return {
    updatedJourney: updated,
    affected: true,
    skippedOutOfOrder,
  };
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

function hasMaterialRiskTransition(params: {
  previousRiskTier: RiskTier;
  newRiskTier: RiskTier;
  previousEpoch: number;
  nextEpoch: number;
  previousWorstBuffer?: number;
  newWorstBuffer: number;
}): boolean {
  if (params.previousRiskTier !== params.newRiskTier) {
    return true;
  }
  if (params.nextEpoch !== params.previousEpoch) {
    return true;
  }
  if (
    (params.newRiskTier === "HIGH" || params.newRiskTier === "CRITICAL") &&
    params.previousWorstBuffer !== undefined &&
    Math.abs(params.newWorstBuffer - params.previousWorstBuffer) >=
      MATERIAL_BUFFER_CHANGE_THRESHOLD_MINS
  ) {
    return true;
  }
  return false;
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
    duplicatesSkipped: number;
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

    // Persist disruption telemetry snapshot idempotently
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
    let duplicatesSkipped = 0;
    let outboxQueuedCount = 0;
    const directRiskEvents: Array<{
      Source: string;
      DetailType: string;
      EventBusName: string;
      Detail: string;
    }> = [];

    const useAtomicOutbox = Boolean(
      deps.outboxTable && deps.processedEventsTable,
    );

    for (const rawJourney of corridorJourneys) {
      const { updatedJourney, affected } = applyDisruptionToJourney(
        rawJourney,
        detail,
      );
      if (!affected) {
        continue;
      }

      if (rawJourney.lastEvaluatedEventId === detail.eventId) {
        duplicatesSkipped += 1;
        continue;
      }

      const risks = await evaluateJourneyConnections(
        updatedJourney,
        deps.provider,
        { evaluatedAtIso: detail.observedAtIso },
      );

      if (risks.length === 0) continue;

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
      const previousEpoch = rawJourney.alertEpoch ?? 0;
      const nextAlertEpoch = computeNextAlertEpoch(
        previousRiskTier,
        worstTier,
        previousEpoch,
      );
      const prevWorstBuffer = rawJourney.connectionRisks?.find(
        (c) => c.connectionId === worstConnRisk.connectionId,
      )?.effectiveTransferBufferMinutes;

      const shouldEmit = hasMaterialRiskTransition({
        previousRiskTier,
        newRiskTier: worstTier,
        previousEpoch,
        nextEpoch: nextAlertEpoch,
        previousWorstBuffer: prevWorstBuffer,
        newWorstBuffer: worstConnRisk.effectiveTransferBufferMinutes,
      });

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

      const serializedRisks = risks.map((r) => ({
        connectionId: r.connectionId,
        riskTier: r.riskTier,
        effectiveTransferBufferMinutes: r.effectiveTransferBufferMinutes,
        explanation: r.explanation,
        recommendedAction: r.recommendedAction,
      }));

      if (useAtomicOutbox) {
        const processedKey = `disruption#${detail.trainId}#${detail.eventId}#${rawJourney.journeyId}`;
        const outboxId = buildConnectionRiskOutboxId(
          rawJourney.journeyId,
          worstConnRisk.connectionId,
          worstTier,
          nextAlertEpoch,
          detail.eventId,
        );
        const nowEpoch = Math.floor(Date.now() / 1000);

        const transactItems: NonNullable<
          ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
        > = [
          {
            Put: {
              TableName: deps.processedEventsTable!,
              Item: {
                eventKey: processedKey,
                service: SERVICE,
                journeyId: rawJourney.journeyId,
                trainId: detail.trainId,
                observedAtIso: detail.observedAtIso,
                expiresAtEpoch: nowEpoch + PROCESSED_EVENT_TTL_SECONDS,
              },
              ConditionExpression: "attribute_not_exists(eventKey)",
            },
          },
          {
            Update: {
              TableName: deps.journeysTable,
              Key: {
                userId: rawJourney.userId,
                journeyId: rawJourney.journeyId,
              },
              UpdateExpression:
                "SET legs = :legs, connections = :conns, riskTier = :tier, alertEpoch = :epoch, connectionRisks = :risks, updatedAtIso = :updated, lastEvaluatedEventId = :evtId",
              ExpressionAttributeValues: {
                ":legs": updatedJourney.legs,
                ":conns": updatedJourney.connections,
                ":tier": worstTier,
                ":epoch": nextAlertEpoch,
                ":risks": serializedRisks,
                ":updated": detail.observedAtIso,
                ":evtId": detail.eventId,
              },
            },
          },
        ];

        if (shouldEmit) {
          transactItems.push({
            Put: {
              TableName: deps.outboxTable!,
              Item: {
                outboxId,
                status: "PENDING",
                aggregateType: "CONNECTION_RISK",
                aggregateId: rawJourney.journeyId,
                userId: rawJourney.userId,
                eventId: riskDetail.eventId,
                source: FOGROUTE_EVENT_SOURCE,
                detailType: FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
                detailJson: JSON.stringify(riskDetail),
                eventBusName: deps.eventBusName,
                attemptCount: 0,
                createdAtIso: detail.observedAtIso,
                updatedAtIso: detail.observedAtIso,
                expiresAtEpoch: nowEpoch + OUTBOX_TTL_SECONDS,
              },
              ConditionExpression: "attribute_not_exists(outboxId)",
            },
          });
        }

        try {
          await deps.docClient.send(
            new TransactWriteCommand({ TransactItems: transactItems }),
          );
          journeysEvaluated += 1;
          if (shouldEmit) {
            outboxQueuedCount += 1;
          }
        } catch (err) {
          const errName = (err as { name?: string }).name;
          if (errName === "TransactionCanceledException") {
            duplicatesSkipped += 1;
            logStructured("INFO", SERVICE, "Duplicate disruption skipped atomically", {
              journeyId: rawJourney.journeyId,
              eventId: detail.eventId,
            });
            continue;
          }
          throw err;
        }
      } else {
        await deps.docClient.send(
          new UpdateCommand({
            TableName: deps.journeysTable,
            Key: {
              userId: rawJourney.userId,
              journeyId: rawJourney.journeyId,
            },
            UpdateExpression:
              "SET legs = :legs, connections = :conns, riskTier = :tier, alertEpoch = :epoch, connectionRisks = :risks, updatedAtIso = :updated, lastEvaluatedEventId = :evtId",
            ExpressionAttributeValues: {
              ":legs": updatedJourney.legs,
              ":conns": updatedJourney.connections,
              ":tier": worstTier,
              ":epoch": nextAlertEpoch,
              ":risks": serializedRisks,
              ":updated": detail.observedAtIso,
              ":evtId": detail.eventId,
            },
          }),
        );
        journeysEvaluated += 1;

        if (shouldEmit) {
          directRiskEvents.push({
            Source: FOGROUTE_EVENT_SOURCE,
            DetailType: FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
            EventBusName: deps.eventBusName,
            Detail: JSON.stringify(riskDetail),
          });
        }
      }
    }

    let totalFailedEntries = 0;
    for (let i = 0; i < directRiskEvents.length; i += 10) {
      const putRes = await deps.eventBridgeClient.send(
        new PutEventsCommand({ Entries: directRiskEvents.slice(i, i + 10) }),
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

    const riskEventsEmitted = useAtomicOutbox
      ? outboxQueuedCount
      : directRiskEvents.length;

    logStructured("INFO", SERVICE, "Processed corridor disruption", {
      corridorId: detail.corridorId,
      journeysScanned: corridorJourneys.length,
      journeysEvaluated,
      riskEventsEmitted,
      duplicatesSkipped,
    });

    return {
      journeysScanned: corridorJourneys.length,
      journeysEvaluated,
      riskEventsEmitted,
      duplicatesSkipped,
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
