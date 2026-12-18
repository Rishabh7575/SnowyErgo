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
});
