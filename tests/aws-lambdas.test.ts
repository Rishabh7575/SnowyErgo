import { describe, expect, it, vi } from "vitest";
import type { EventBridgeEvent, ScheduledEvent } from "aws-lambda";
import { SEEDED_JOURNEYS } from "@/lib/data";
import {
  FOGROUTE_EVENT_SOURCE,
  FOGROUTE_EVENT_TYPES,
  type ConnectionRiskUpdatedDetail,
  type JourneyTrackedDetail,
  type TrainDisruptionDetectedDetail,
} from "@/lib/aws/events";
import { SeededWinterRailProvider } from "@/lib/providers";
import {
  createScheduledMonitorHandler,
  type MonitorDeps,
} from "../aws/lambdas/scheduled-journey-monitor";
import {
  createDisruptionProcessorHandler,
  type PersistedCorridorJourney,
} from "../aws/lambdas/disruption-processor";
import { createRiskEvaluatorHandler } from "../aws/lambdas/connection-risk-evaluator";
import {
  createOutboxPublisherHandler,
  sweepStalePendingOutboxEvents,
} from "../aws/lambdas/outbox-publisher";
import type { DynamoDBStreamEvent } from "aws-lambda";

describe("FogRoute AWS Lambda Handlers", () => {
  const provider = new SeededWinterRailProvider();

  it("ScheduledJourneyMonitor paginates active journeys, writes telemetry, and throws on PutEvents FailedEntryCount > 0", async () => {
    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "QueryCommand") {
        if (!cmd.input.ExclusiveStartKey) {
          return {
            Items: [SEEDED_JOURNEYS[0]],
            LastEvaluatedKey: { userId: "u1", journeyId: "j1" },
          };
        }
        return { Items: [SEEDED_JOURNEYS[1]] };
      }
      return {};
    });
    const ebSend = vi.fn().mockResolvedValue({ FailedEntryCount: 0 });

    const handler = createScheduledMonitorHandler({
      docClient: { send: ddbSend },
      eventBridgeClient: { send: ebSend },
      journeysTable: "FogRouteJourneys",
      telemetryTable: "FogRouteTelemetry",
      eventBusName: "FogRouteEventBus",
      provider,
    });

    const event = {
      id: "sched-evt-1",
      time: "2026-12-18T01:00:00Z",
    } as ScheduledEvent;

    const result = await handler(event);
    expect(result.activeJourneysCount).toBe(2);
    expect(result.telemetryWritten).toBeGreaterThanOrEqual(10);
    expect(result.disruptionsPublished).toBeGreaterThanOrEqual(4);

    // Must throw if EventBridge rejects entries
    const failingEb = {
      send: vi.fn().mockResolvedValue({ FailedEntryCount: 1, Entries: [{}] }),
    } as unknown as MonitorDeps["eventBridgeClient"];
    const failingHandler = createScheduledMonitorHandler({
      docClient: { send: ddbSend },
      eventBridgeClient: failingEb,
      journeysTable: "FogRouteJourneys",
      telemetryTable: "FogRouteTelemetry",
      eventBusName: "FogRouteEventBus",
      provider,
    });
    await expect(failingHandler(event)).rejects.toThrow(/EventBridge/i);
  });

  it("DisruptionProcessor propagates delayMinutes to matching train legs, paginates corridor queries, and skips unrelated journeys", async () => {
    // jrn-normal-gaya-ndls uses FR-13005 (GAYA->BSB) + FR-22435 (BSB->NDLS), normally LOW risk (+35m eff buffer)
    const normalJourney: PersistedCorridorJourney = {
      ...structuredClone(SEEDED_JOURNEYS[0]!),
      corridorId: "cor-grand-chord",
      riskTier: "LOW",
      alertEpoch: 0,
    };
    // Unrelated journey on same corridor using different train
    const unrelatedJourney: PersistedCorridorJourney = {
      ...structuredClone(SEEDED_JOURNEYS[1]!),
      journeyId: "jrn-unrelated",
      corridorId: "cor-grand-chord",
    };

    const updatedSnapshots: Array<Record<string, unknown>> = [];
    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "QueryCommand") {
        if (!cmd.input.ExclusiveStartKey) {
          return {
            Items: [unrelatedJourney],
            LastEvaluatedKey: { userId: "u", journeyId: "jrn-unrelated" },
          };
        }
        return { Items: [normalJourney] };
      }
      if (cmd.constructor.name === "UpdateCommand") {
        updatedSnapshots.push(cmd.input.ExpressionAttributeValues);
      }
      return {};
    });
    const ebSend = vi.fn().mockResolvedValue({ FailedEntryCount: 0 });

    const handler = createDisruptionProcessorHandler({
      docClient: { send: ddbSend },
      eventBridgeClient: { send: ebSend },
      journeysTable: "FogRouteJourneys",
      telemetryTable: "FogRouteTelemetry",
      eventBusName: "FogRouteEventBus",
      provider,
    });

    // Inject +110m delay onto FR-13005 (normally +15m) -> turns +35m buffer into -60m CRITICAL!
    const event = {
      id: "eb-evt-delay",
      source: FOGROUTE_EVENT_SOURCE,
      "detail-type": FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
      detail: {
        eventId: "disrupt-fr-13005",
        trainId: "trn-fr-13005",
        trainNumber: "FR-13005",
        corridorId: "cor-grand-chord",
        delayMinutes: 110,
        statusCode: "HEAVY_DELAY",
        visibilityMeters: 90,
        observedAtIso: "2026-12-18T01:00:00.000Z",
        isSimulated: true,
      },
    } as unknown as EventBridgeEvent<
      typeof FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
      TrainDisruptionDetectedDetail
    >;

    const result = await handler(event);
    expect(result.journeysScanned).toBe(2);
    expect(result.journeysEvaluated).toBe(1);
    expect(result.riskEventsEmitted).toBe(1);

    // Verify propagated CRITICAL tier & incremented alertEpoch
    expect(updatedSnapshots[0]?.[":tier"]).toBe("CRITICAL");
    expect(updatedSnapshots[0]?.[":epoch"]).toBe(1);

    const emittedDetail = JSON.parse(
      ebSend.mock.calls[0]![0].input.Entries[0].Detail,
    ) as ConnectionRiskUpdatedDetail;
    expect(emittedDetail.riskTier).toBe("CRITICAL");
    expect(emittedDetail.previousRiskTier).toBe("LOW");
    expect(emittedDetail.alertEpoch).toBe(1);
    expect(emittedDetail.effectiveBufferMinutes).toBeLessThan(0);

    // Malformed event must throw
    await expect(
      handler({
        ...event,
        detail: { trainId: "" } as TrainDisruptionDetectedDetail,
      }),
    ).rejects.toThrow(/Invalid TrainDisruptionDetected/);
  });

  it("ConnectionRiskEvaluator evaluates ALL connections in 3-leg journeys rather than assuming risks[0] is worst", async () => {
    const baseLow = structuredClone(SEEDED_JOURNEYS[0]!); // GAYA->BSB->NDLS (+35m LOW)
    const criticalLeg2 = structuredClone(SEEDED_JOURNEYS[2]!.legs[0]!); // FR-22401 arriving PRYJ 13:05 IST
    const outgoingLeg3 = structuredClone(SEEDED_JOURNEYS[2]!.legs[1]!); // FR-12417 departing PRYJ 11:50 IST

    // Construct a 3-leg / 2-connection journey where connection 1 is LOW and connection 2 is CRITICAL
    const multiLegJourney = {
      ...baseLow,
      journeyId: "jrn-3leg",
      legs: [
        baseLow.legs[0]!,
        {
          ...baseLow.legs[1]!,
          destinationCode: "PRYJ",
          scheduledArrivalIso: criticalLeg2.scheduledArrivalIso,
          estimatedArrivalIso: criticalLeg2.estimatedArrivalIso,
          arrivalUncertainty: criticalLeg2.arrivalUncertainty,
        },
        { ...outgoingLeg3, legId: "leg-3", legIndex: 2 },
      ],
      connections: [
        baseLow.connections[0]!, // LOW
        {
          connectionId: "conn-2-critical",
          incomingLegId: baseLow.legs[1]!.legId,
          outgoingLegId: "leg-3",
          transferStationCode: "PRYJ",
          transferWindow: {
            transferStationCode: "PRYJ",
            transferStationName: "Prayagraj Junction",
            incomingArrivalScheduledIso: criticalLeg2.scheduledArrivalIso,
            incomingArrivalEstimatedIso: criticalLeg2.estimatedArrivalIso,
            outgoingDepartureScheduledIso: outgoingLeg3.scheduledDepartureIso,
            requiredTransferMinutes: 20,
            scheduledBufferMinutes: 30,
            effectiveBufferMinutes: -95,
            platformChangeLikely: true,
          },
        },
      ],
    };

    const updatedValues: Array<Record<string, unknown>> = [];
    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "GetCommand") {
        return { Item: multiLegJourney };
      }
      if (cmd.constructor.name === "UpdateCommand") {
        updatedValues.push(cmd.input.ExpressionAttributeValues);
      }
      return {};
    });

    const handler = createRiskEvaluatorHandler({
      docClient: { send: ddbSend },
      snsClient: { send: vi.fn() },
      journeysTable: "FogRouteJourneys",
      notificationsTable: "FogRouteNotifications",
      alertsTopicArn: "",
      provider,
    });

    const evt = {
      id: "eb-tracked-3leg",
      source: FOGROUTE_EVENT_SOURCE,
      "detail-type": FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED,
      detail: {
        eventId: "evt-3leg",
        journeyId: "jrn-3leg",
        userId: multiLegJourney.userId,
        corridorId: "cor-gangetic-trunk",
        originCode: "GAYA",
        destinationCode: "NDLS",
        trainIds: ["trn-fr-13005", "trn-fr-22401", "trn-fr-12417"],
        trackedAtIso: "2026-12-18T01:00:00.000Z",
      },
    } as unknown as EventBridgeEvent<
      typeof FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED,
      JourneyTrackedDetail
    >;

    await handler(evt);
    expect(updatedValues[0]?.[":tier"]).toBe("CRITICAL");
    expect(updatedValues[0]?.[":risks"]).toHaveLength(2);
  });

  it("supports same-day re-escalation via alertEpoch, suppresses duplicates, retries SNS safely, and handles missing SNS ARN", async () => {
    const criticalJourney = structuredClone(SEEDED_JOURNEYS[2]!);
    const notifStore = new Map<string, Record<string, unknown>>();

    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      const name = cmd.constructor.name;
      if (name === "GetCommand") {
        if (cmd.input.TableName === "FogRouteJourneys") {
          return { Item: criticalJourney };
        }
        const { userId, notificationId } = cmd.input.Key;
        return { Item: notifStore.get(`${userId}#${notificationId}`) };
      }
      if (name === "PutCommand") {
        const item = cmd.input.Item as Record<string, unknown>;
        const key = `${item.userId}#${item.notificationId}`;
        if (notifStore.has(key)) {
          const err = new Error("ConditionalCheckFailedException");
          err.name = "ConditionalCheckFailedException";
          throw err;
        }
        notifStore.set(key, structuredClone(item));
        return {};
      }
      if (name === "UpdateCommand") {
        const { userId, notificationId } = cmd.input.Key;
        const item = notifStore.get(`${userId}#${notificationId}`)!;
        item.snsPublished = true;
        return {};
      }
      return {};
    });

    const snsSend = vi.fn().mockResolvedValue({ MessageId: "sns-msg-1" });
    const handler = createRiskEvaluatorHandler({
      docClient: { send: ddbSend },
      snsClient: { send: snsSend },
      journeysTable: "FogRouteJourneys",
      notificationsTable: "FogRouteNotifications",
      alertsTopicArn: "arn:aws:sns:eu-north-1:123456789012:FogRouteAlertsTopic",
      provider,
    });

    const makeRiskEvent = (alertEpoch: number) =>
      ({
        id: `eb-evt-e${alertEpoch}`,
        source: FOGROUTE_EVENT_SOURCE,
        "detail-type": FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
        detail: {
          eventId: `risk-evt-e${alertEpoch}`,
          journeyId: criticalJourney.journeyId,
          userId: criticalJourney.userId,
          connectionId: criticalJourney.connections[0]!.connectionId,
          previousRiskTier: "LOW",
          riskTier: "CRITICAL",
          alertEpoch,
          effectiveBufferMinutes: -95,
          heuristicRiskScore: 100,
          connectionSuccessProbability: 0,
          recommendedAction: "Switch to an alternative recovery route immediately.",
          evaluatedAtIso: "2026-12-18T01:00:00.000Z",
        },
      }) as unknown as EventBridgeEvent<
        typeof FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
        ConnectionRiskUpdatedDetail
      >;

    // Escalation #1 (epoch 1): creates notification & sends SNS
    const first = await handler(makeRiskEvent(1));
    expect(first.notified).toBe(true);
    expect(snsSend).toHaveBeenCalledTimes(1);

    // Retry of epoch 1: suppressed
    const dup = await handler(makeRiskEvent(1));
    expect(dup.notified).toBe(false);
    expect(snsSend).toHaveBeenCalledTimes(1);

    // Same-day genuine re-escalation after recovery (epoch 2): creates NEW notification & sends SNS!
    const reEscalation = await handler(makeRiskEvent(2));
    expect(reEscalation.notified).toBe(true);
    expect(snsSend).toHaveBeenCalledTimes(2);
    expect(notifStore.size).toBe(2);

    // Disabled SNS topic ARN persists cleanly without error
    const noSnsHandler = createRiskEvaluatorHandler({
      docClient: { send: ddbSend },
      snsClient: { send: snsSend },
      journeysTable: "FogRouteJourneys",
      notificationsTable: "FogRouteNotifications",
      alertsTopicArn: "",
      provider,
    });
    const noSnsRes = await noSnsHandler(makeRiskEvent(3));
    expect(noSnsRes.action).toBe("ALERT_PERSISTED_SNS_DISABLED");
    expect(noSnsRes.persisted).toBe(true);
    expect(noSnsRes.notified).toBe(false);
  });

  it("OutboxPublisher publishes PENDING stream records, skips duplicate PUBLISHED stream deliveries, handles partial failure, and recovers stale pending items", async () => {
    const outboxStatus = new Map<string, string>([
      ["obx-tracked-jrn-1", "PENDING"],
      ["obx-already-done", "PUBLISHED"],
    ]);
    const journeyUpdated: Array<Record<string, unknown>> = [];

    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "UpdateCommand") {
        if (cmd.input.TableName === "FogRouteOutbox") {
          const obxId = cmd.input.Key.outboxId as string;
          const current = outboxStatus.get(obxId);
          if (current === "PUBLISHED") {
            const err = new Error("ConditionalCheckFailedException");
            err.name = "ConditionalCheckFailedException";
            throw err;
          }
          if (cmd.input.UpdateExpression?.includes("#st = :publishing")) {
            if (current === "PUBLISHED" || current === "PUBLISHING") {
              const err = new Error("ConditionalCheckFailedException");
              err.name = "ConditionalCheckFailedException";
              throw err;
            }
            outboxStatus.set(obxId, "PUBLISHING");
          } else if (cmd.input.UpdateExpression?.includes("#st = :published")) {
            outboxStatus.set(obxId, "PUBLISHED");
          } else {
            outboxStatus.set(obxId, "FAILED");
          }
          return {};
        }
        if (cmd.input.TableName === "FogRouteJourneys") {
          journeyUpdated.push(cmd.input.Key);
          return {};
        }
      }
      if (cmd.constructor.name === "QueryCommand") {
        if (cmd.input.ExpressionAttributeValues?.[":st"] === "PENDING") {
          return {
            Items: [
              {
                outboxId: "obx-stale-1",
                status: "PENDING",
                aggregateType: "JOURNEY",
                aggregateId: "jrn-stale",
                userId: "usr-1",
                eventId: "evt-stale",
                source: "fogroute.platform",
                detailType: "JourneyTracked",
                detailJson: JSON.stringify({ journeyId: "jrn-stale" }),
                eventBusName: "FogRouteEventBus",
                attemptCount: 0,
                createdAtIso: "2026-12-18T00:00:00.000Z",
              },
            ],
          };
        }
        return { Items: [] };
      }
      return {};
    });

    const ebSend = vi.fn().mockResolvedValue({
      FailedEntryCount: 0,
      Entries: [{ EventId: "eb-outbox-1" }],
    });

    const streamHandler = createOutboxPublisherHandler({
      docClient: { send: ddbSend },
      eventBridgeClient: { send: ebSend },
      outboxTable: "FogRouteOutbox",
      journeysTable: "FogRouteJourneys",
      eventBusName: "FogRouteEventBus",
    });

    const streamEvent = {
      Records: [
        {
          eventID: "rec-1",
          eventName: "INSERT",
          dynamodb: {
            SequenceNumber: "seq-1",
            NewImage: {
              outboxId: { S: "obx-tracked-jrn-1" },
              status: { S: "PENDING" },
              aggregateType: { S: "JOURNEY" },
              aggregateId: { S: "jrn-1" },
              userId: { S: "usr-1" },
              eventId: { S: "evt-jrn-1" },
              detailType: { S: "JourneyTracked" },
              detailJson: { S: JSON.stringify({ journeyId: "jrn-1" }) },
              eventBusName: { S: "FogRouteEventBus" },
            },
          },
        },
        // Duplicate already-PUBLISHED stream event must be skipped
        {
          eventID: "rec-2",
          eventName: "MODIFY",
          dynamodb: {
            SequenceNumber: "seq-2",
            NewImage: {
              outboxId: { S: "obx-already-done" },
              status: { S: "PUBLISHED" },
              detailType: { S: "JourneyTracked" },
              detailJson: { S: "{}" },
            },
          },
        },
      ],
    } as unknown as DynamoDBStreamEvent;

    const batchRes = await streamHandler(streamEvent);
    expect(batchRes.batchItemFailures).toEqual([]);
    expect(ebSend).toHaveBeenCalledTimes(1);
    expect(outboxStatus.get("obx-tracked-jrn-1")).toBe("PUBLISHED");
    expect(journeyUpdated).toHaveLength(1);

    // Failed EventBridge delivery marks FAILED and reports batchItemFailure for DLQ/retry
    const failingHandler = createOutboxPublisherHandler({
      docClient: { send: ddbSend },
      eventBridgeClient: {
        send: vi.fn().mockResolvedValue({
          FailedEntryCount: 1,
          Entries: [{ ErrorCode: "ThrottlingException" }],
        }),
      },
      outboxTable: "FogRouteOutbox",
      journeysTable: "FogRouteJourneys",
      eventBusName: "FogRouteEventBus",
    });

    outboxStatus.set("obx-fail-1", "PENDING");
    const failBatch = await failingHandler({
      Records: [
        {
          eventID: "rec-fail",
          eventName: "INSERT",
          dynamodb: {
            SequenceNumber: "seq-fail",
            NewImage: {
              outboxId: { S: "obx-fail-1" },
              status: { S: "PENDING" },
              detailType: { S: "JourneyTracked" },
              detailJson: { S: "{}" },
            },
          },
        },
      ],
    } as unknown as DynamoDBStreamEvent);
    expect(failBatch.batchItemFailures).toEqual([{ itemIdentifier: "seq-fail" }]);
    expect(outboxStatus.get("obx-fail-1")).toBe("FAILED");

    // Stale pending sweeper recovers orphaned PENDING item
    const sweepRes = await sweepStalePendingOutboxEvents(
      {
        docClient: { send: ddbSend },
        eventBridgeClient: { send: ebSend },
        outboxTable: "FogRouteOutbox",
        journeysTable: "FogRouteJourneys",
        eventBusName: "FogRouteEventBus",
      },
      { nowMs: Date.parse("2026-12-18T00:05:00.000Z") },
    );
    expect(sweepRes.published).toBe(1);

    // Poison record (malformed detailJson) is isolated permanently without failing the batch
    outboxStatus.set("obx-poison-1", "PENDING");
    const poisonRes = await streamHandler({
      Records: [
        {
          eventID: "rec-poison",
          eventName: "INSERT",
          dynamodb: {
            SequenceNumber: "seq-poison",
            NewImage: {
              outboxId: { S: "obx-poison-1" },
              status: { S: "PENDING" },
              detailType: { S: "JourneyTracked" },
              detailJson: { S: "{malformed-json" },
            },
          },
        },
      ],
    } as unknown as DynamoDBStreamEvent);
    expect(poisonRes.batchItemFailures).toEqual([]);
    expect(outboxStatus.get("obx-poison-1")).toBe("FAILED");
  });

  it("DisruptionProcessor prevents cumulative delay double-addition, ignores out-of-order events, deduplicates atomically, and suppresses non-material updates", async () => {
    const processedEvents = new Set<string>();
    const outboxItems: Array<Record<string, unknown>> = [];

    let storedJourney: PersistedCorridorJourney = {
      ...structuredClone(SEEDED_JOURNEYS[0]!), // GAYA->BSB->NDLS (+35m LOW), leg 0 schedDep 05:10 IST = 23:40Z prev day
      corridorId: "cor-grand-chord",
      riskTier: "LOW",
      alertEpoch: 0,
    };
    const originalEstDep = storedJourney.legs[0]!.estimatedDepartureIso;

    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "QueryCommand") {
        return { Items: [structuredClone(storedJourney)] };
      }
      if (cmd.constructor.name === "TransactWriteCommand") {
        const items = cmd.input.TransactItems as Array<{
          Put?: { TableName: string; Item: Record<string, unknown> };
          Update?: { ExpressionAttributeValues: Record<string, unknown> };
        }>;
        const processedKey = items[0]!.Put!.Item.eventKey as string;
        if (processedEvents.has(processedKey)) {
          const err = new Error("TransactionCanceledException");
          err.name = "TransactionCanceledException";
          throw err;
        }
        processedEvents.add(processedKey);
        const updVals = items[1]?.Update?.ExpressionAttributeValues;
        if (updVals) {
          storedJourney = {
            ...storedJourney,
            legs: updVals[":legs"] as PersistedCorridorJourney["legs"],
            connections:
              updVals[":conns"] as PersistedCorridorJourney["connections"],
            riskTier: updVals[":tier"] as PersistedCorridorJourney["riskTier"],
            alertEpoch: updVals[":epoch"] as number,
            connectionRisks:
              updVals[":risks"] as PersistedCorridorJourney["connectionRisks"],
            updatedAtIso: updVals[":updated"] as string,
            lastEvaluatedEventId: updVals[":evtId"] as string,
          };
        }
        if (items[2]?.Put) {
          outboxItems.push(items[2].Put.Item);
        }
      }
      return {};
    });

    const handler = createDisruptionProcessorHandler({
      docClient: { send: ddbSend },
      eventBridgeClient: { send: vi.fn() },
      journeysTable: "FogRouteJourneys",
      telemetryTable: "FogRouteTelemetry",
      eventBusName: "FogRouteEventBus",
      outboxTable: "FogRouteOutbox",
      processedEventsTable: "FogRouteProcessedEvents",
      provider,
    });

    // 1. Observed AFTER reference time & AFTER scheduledDepartureIso: minor +15m keeps risk LOW -> NO outbox event!
    const minorEvent = {
      id: "eb-minor-1",
      source: FOGROUTE_EVENT_SOURCE,
      "detail-type": FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
      detail: {
        eventId: "disrupt-minor",
        trainId: "trn-fr-13005",
        trainNumber: "FR-13005",
        corridorId: "cor-grand-chord",
        delayMinutes: 15,
        statusCode: "SLIGHT_DELAY",
        observedAtIso: "2026-12-18T01:05:00.000Z",
        isSimulated: true,
      },
    } as unknown as EventBridgeEvent<
      typeof FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
      TrainDisruptionDetectedDetail
    >;

    const minorRes = await handler(minorEvent);
    expect(minorRes.journeysEvaluated).toBe(1);
    expect(minorRes.riskEventsEmitted).toBe(0); // Suppressed non-material LOW->LOW!
    expect(outboxItems).toHaveLength(0);

    // 2. Duplicate retry of minorEvent -> skipped via lastEvaluatedEventId / FogRouteProcessedEvents!
    const dupRes = await handler(minorEvent);
    expect(dupRes.duplicatesSkipped).toBe(1);
    expect(dupRes.journeysEvaluated).toBe(0);

    // 3. Out-of-order older event (01:02Z < 01:05Z leg metadata) -> ignored!
    const staleOrderEvent = {
      ...minorEvent,
      detail: {
        ...minorEvent.detail,
        eventId: "disrupt-older",
        delayMinutes: 90,
        observedAtIso: "2026-12-18T01:02:00.000Z",
      },
    } as typeof minorEvent;
    const staleRes = await handler(staleOrderEvent);
    expect(staleRes.journeysEvaluated).toBe(0);

    // 4. Severe newer delay (+120m at 01:10Z) keeps past departure intact and triggers atomic outbox CRITICAL event
    const criticalEvent = {
      ...minorEvent,
      detail: {
        ...minorEvent.detail,
        eventId: "disrupt-critical",
        delayMinutes: 120,
        statusCode: "HEAVY_DELAY",
        observedAtIso: "2026-12-18T01:10:00.000Z",
      },
    } as typeof minorEvent;
    const critRes = await handler(criticalEvent);
    expect(critRes.journeysEvaluated).toBe(1);
    expect(critRes.riskEventsEmitted).toBe(1);
    expect(outboxItems).toHaveLength(1);
    // Departure timestamp was NOT shifted after departure elapsed, while arrival reflects +120m
    expect(storedJourney.legs[0]!.estimatedDepartureIso).toBe(originalEstDep);
    expect(storedJourney.legs[0]!.estimatedDelayMinutes).toBe(120);
  });

  it("ConnectionRiskEvaluator persists PENDING notification before SNS, tracks FAILED error safely, and succeeds on retry", async () => {
    const criticalJourney = structuredClone(SEEDED_JOURNEYS[2]!);
    const notifStore = new Map<string, Record<string, unknown>>();

    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      const name = cmd.constructor.name;
      if (name === "GetCommand") {
        if (cmd.input.TableName === "FogRouteJourneys") {
          return { Item: criticalJourney };
        }
        const { userId, notificationId } = cmd.input.Key;
        return { Item: notifStore.get(`${userId}#${notificationId}`) };
      }
      if (name === "PutCommand") {
        const item = cmd.input.Item as Record<string, unknown>;
        const key = `${item.userId}#${item.notificationId}`;
        if (notifStore.has(key)) {
          const err = new Error("ConditionalCheckFailedException");
          err.name = "ConditionalCheckFailedException";
          throw err;
        }
        notifStore.set(key, structuredClone(item));
        return {};
      }
      if (name === "UpdateCommand") {
        const { userId, notificationId } = cmd.input.Key;
        const item = notifStore.get(`${userId}#${notificationId}`)!;
        const vals = cmd.input.ExpressionAttributeValues;
        if (vals[":sent"]) item.deliveryState = "SENT";
        if (vals[":failed"]) item.deliveryState = "FAILED";
        if (vals[":trueVal"]) item.snsPublished = true;
        if (vals[":attempts"] !== undefined) item.attemptCount = vals[":attempts"];
        if (vals[":attemptedAt"]) item.lastAttemptedAtIso = vals[":attemptedAt"];
        if (vals[":msgId"] !== undefined) item.snsMessageId = vals[":msgId"];
        if (vals[":err"] !== undefined) item.lastError = vals[":err"];
        return {};
      }
      return {};
    });

    const snsSend = vi
      .fn()
      .mockRejectedValueOnce(new Error("SNS throttled"))
      .mockResolvedValueOnce({ MessageId: "sns-recovered-msg-42" });

    const handler = createRiskEvaluatorHandler({
      docClient: { send: ddbSend },
      snsClient: { send: snsSend },
      journeysTable: "FogRouteJourneys",
      notificationsTable: "FogRouteNotifications",
      alertsTopicArn: "arn:aws:sns:eu-north-1:123456789012:FogRouteAlertsTopic",
      provider,
    });

    const riskEvent = {
      id: "eb-evt-sns-retry",
      source: FOGROUTE_EVENT_SOURCE,
      "detail-type": FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
      detail: {
        eventId: "risk-evt-sns",
        journeyId: criticalJourney.journeyId,
        userId: criticalJourney.userId,
        connectionId: criticalJourney.connections[0]!.connectionId,
        previousRiskTier: "LOW",
        riskTier: "CRITICAL",
        alertEpoch: 4,
        effectiveBufferMinutes: -95,
        heuristicRiskScore: 100,
        connectionSuccessProbability: 0,
        recommendedAction: "Switch to an alternative recovery route immediately.",
        evaluatedAtIso: "2026-12-18T01:00:00.000Z",
      },
    } as unknown as EventBridgeEvent<
      typeof FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
      ConnectionRiskUpdatedDetail
    >;

    // Attempt 1 fails in SNS -> durable FAILED notification state with attemptCount=1 & lastError
    await expect(handler(riskEvent)).rejects.toThrow(/SNS throttled/);
    const storedAfterFail = Array.from(notifStore.values())[0]!;
    expect(storedAfterFail.deliveryState).toBe("FAILED");
    expect(storedAfterFail.snsPublished).toBe(false);
    expect(storedAfterFail.attemptCount).toBe(1);
    expect(String(storedAfterFail.lastError)).toContain("SNS throttled");

    // Attempt 2 recovers -> deliveryState=SENT, snsMessageId recorded, attemptCount=2
    const retryRes = await handler(riskEvent);
    expect(retryRes.notified).toBe(true);
    expect(retryRes.snsMessageId).toBe("sns-recovered-msg-42");
    expect(storedAfterFail.deliveryState).toBe("SENT");
    expect(storedAfterFail.snsPublished).toBe(true);
    expect(storedAfterFail.attemptCount).toBe(2);
    expect(storedAfterFail.snsMessageId).toBe("sns-recovered-msg-42");
  });
});
