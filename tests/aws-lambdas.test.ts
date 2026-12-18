import { describe, expect, it, vi } from "vitest";
import type { EventBridgeEvent, ScheduledEvent } from "aws-lambda";
import { SEEDED_JOURNEYS } from "@/lib/data";
import {
  FOGROUTE_EVENT_SOURCE,
  FOGROUTE_EVENT_TYPES,
  type ConnectionRiskUpdatedDetail,
  type TrainDisruptionDetectedDetail,
} from "@/lib/aws/events";
import { SeededWinterRailProvider } from "@/lib/providers";
import { createScheduledMonitorHandler } from "../aws/lambdas/scheduled-journey-monitor";
import { createDisruptionProcessorHandler } from "../aws/lambdas/disruption-processor";
import { createRiskEvaluatorHandler } from "../aws/lambdas/connection-risk-evaluator";

describe("FogRoute AWS Lambda Handlers", () => {
  const provider = new SeededWinterRailProvider();

  it("ScheduledJourneyMonitor queries active journeys, writes telemetry, and emits disruption events", async () => {
    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "QueryCommand") {
        return { Items: [SEEDED_JOURNEYS[0]] };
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
    expect(result.activeJourneysCount).toBe(1);
    expect(result.telemetryWritten).toBeGreaterThanOrEqual(10);
    expect(result.disruptionsPublished).toBeGreaterThanOrEqual(4);
    expect(ebSend).toHaveBeenCalled();
  });

  it("DisruptionProcessor evaluates active corridor journeys and emits ConnectionRiskUpdated", async () => {
    const criticalJourney = {
      ...structuredClone(SEEDED_JOURNEYS[2]!),
      corridorId: "cor-gangetic-trunk",
    };

    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "QueryCommand") {
        return { Items: [criticalJourney] };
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

    const event = {
      id: "eb-evt-2",
      source: FOGROUTE_EVENT_SOURCE,
      "detail-type": FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
      detail: {
        eventId: "disrupt-1",
        trainId: "trn-fr-22401",
        trainNumber: "FR-22401",
        corridorId: "cor-gangetic-trunk",
        delayMinutes: 125,
        statusCode: "HEAVY_DELAY",
        visibilityMeters: 110,
        observedAtIso: "2026-12-18T01:00:00.000Z",
        isSimulated: true,
      },
    } as unknown as EventBridgeEvent<
      typeof FOGROUTE_EVENT_TYPES.TRAIN_DISRUPTION_DETECTED,
      TrainDisruptionDetectedDetail
    >;

    const result = await handler(event);
    expect(result.journeysEvaluated).toBe(1);
    expect(result.riskEventsEmitted).toBe(1);
    expect(ebSend).toHaveBeenCalledTimes(1);
  });

  it("ConnectionRiskEvaluator writes idempotent notifications and publishes SNS on CRITICAL risk", async () => {
    const criticalJourney = structuredClone(SEEDED_JOURNEYS[2]!);
    const ddbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "GetCommand") {
        return { Item: criticalJourney };
      }
      return {};
    });
    const snsSend = vi.fn().mockResolvedValue({ MessageId: "sns-msg-1" });

    const handler = createRiskEvaluatorHandler({
      docClient: { send: ddbSend },
      snsClient: { send: snsSend },
      journeysTable: "FogRouteJourneys",
      notificationsTable: "FogRouteNotifications",
      alertsTopicArn: "arn:aws:sns:us-east-1:123456789012:FogRouteAlertsTopic",
      provider,
    });

    const event = {
      id: "eb-evt-3",
      source: FOGROUTE_EVENT_SOURCE,
      "detail-type": FOGROUTE_EVENT_TYPES.CONNECTION_RISK_UPDATED,
      detail: {
        eventId: "risk-evt-1",
        journeyId: criticalJourney.journeyId,
        userId: criticalJourney.userId,
        connectionId: criticalJourney.connections[0]!.connectionId,
        riskTier: "CRITICAL",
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

    const result = await handler(event);
    expect(result.action).toBe("ALERT_PROCESSED");
    expect(result.notified).toBe(true);
    expect(snsSend).toHaveBeenCalledTimes(1);

    // Duplicate retry should suppress SNS publish
    const duplicateDdbSend = vi.fn().mockImplementation(async (cmd) => {
      if (cmd.constructor.name === "GetCommand") {
        return { Item: criticalJourney };
      }
      if (cmd.constructor.name === "PutCommand") {
        const err = new Error("Conditional check failed");
        err.name = "ConditionalCheckFailedException";
        throw err;
      }
      return {};
    });
    const snsSendRetry = vi.fn();
    const retryHandler = createRiskEvaluatorHandler({
      docClient: { send: duplicateDdbSend },
      snsClient: { send: snsSendRetry },
      journeysTable: "FogRouteJourneys",
      notificationsTable: "FogRouteNotifications",
      alertsTopicArn: "arn:aws:sns:us-east-1:123456789012:FogRouteAlertsTopic",
      provider,
    });

    const retryResult = await retryHandler(event);
    expect(retryResult.notified).toBe(false);
    expect(snsSendRetry).not.toHaveBeenCalled();
  });
});
