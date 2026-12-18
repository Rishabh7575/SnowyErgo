import "server-only";
import { createHash } from "node:crypto";
import {
  createJourneyWithOutboxAtomic,
  type DynamoDeps,
  type PersistedJourneyRecord,
  type PersistedOutboxRecord,
} from "@/lib/aws/dynamodb";
import {
  buildJourneyTrackedOutboxId,
  FOGROUTE_EVENT_SOURCE,
  FOGROUTE_EVENT_TYPES,
  type JourneyTrackedDetail,
} from "@/lib/aws/events";
import type { PublishEventDeps } from "@/lib/aws/eventbridge";
import type { Connection, JourneyLeg } from "@/lib/types";

const OUTBOX_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface TrackJourneyCommand {
  userId: string;
  idempotencyKey?: string;
  journeyId?: string;
  label: string;
  originCode: string;
  destinationCode: string;
  corridorId: string;
  travelDateIst: string;
  legs: JourneyLeg[];
  connections: Connection[];
}

export interface TrackJourneyResult {
  created: boolean;
  journey: PersistedJourneyRecord;
  outbox: PersistedOutboxRecord;
  eventId: string;
}

export function deriveDeterministicJourneyId(
  userId: string,
  command: Pick<
    TrackJourneyCommand,
    "idempotencyKey" | "journeyId" | "travelDateIst" | "legs"
  >,
): string {
  if (command.journeyId) {
    return command.journeyId;
  }
  if (command.idempotencyKey) {
    const hash = createHash("sha256")
      .update(`${userId}:${command.idempotencyKey}`)
      .digest("hex")
      .slice(0, 16);
    return `jrn-${hash}`;
  }
  const legSig = command.legs
    .map((l) => `${l.trainNumber}:${l.originCode}->${l.destinationCode}`)
    .join("|");
  const hash = createHash("sha256")
    .update(`${userId}:${command.travelDateIst}:${legSig}`)
    .digest("hex")
    .slice(0, 16);
  return `jrn-${hash}`;
}

/**
 * Atomically persists both the journey record in FogRouteJourneys and the
 * pending JourneyTracked domain event in FogRouteOutbox via DynamoDB
 * TransactWriteItems. EventBridge delivery is guaranteed asynchronously via
 * DynamoDB Streams -> OutboxPublisher Lambda + stale-pending sweep recovery.
 */
export async function trackJourneyInAws(
  command: TrackJourneyCommand,
  deps: DynamoDeps & { eventBridge?: PublishEventDeps } = {},
): Promise<TrackJourneyResult> {
  const nowIso = new Date().toISOString();
  const journeyId = deriveDeterministicJourneyId(command.userId, command);
  const eventId = `evt-${journeyId}`;
  const outboxId = buildJourneyTrackedOutboxId(journeyId);

  const candidateRecord: PersistedJourneyRecord = {
    journeyId,
    userId: command.userId,
    label: command.label,
    status: "ACTIVE",
    originCode: command.originCode,
    destinationCode: command.destinationCode,
    corridorId: command.corridorId,
    travelDateIst: command.travelDateIst,
    legs: command.legs,
    connections: command.connections,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    eventDispatchStatus: "PENDING",
    trackingPublished: false,
    alertEpoch: 0,
    metadata: {
      sourceId: "fogroute-aws-api",
      sourceType: "dynamodb",
      isSimulated: command.legs.some((l) => l.metadata.isSimulated),
      providerName: "FogRouteDynamoDB",
      observedAtIso: nowIso,
      fetchedAtIso: nowIso,
      freshnessAgeMinutes: 0,
      availability: "AVAILABLE",
      confidence: "HIGH",
    },
  };

  const detail: JourneyTrackedDetail = {
    eventId,
    journeyId,
    userId: command.userId,
    corridorId: command.corridorId,
    originCode: command.originCode,
    destinationCode: command.destinationCode,
    trainIds: command.legs.map((l) => l.trainId),
    trackedAtIso: nowIso,
  };

  const outboxRecord: PersistedOutboxRecord = {
    outboxId,
    status: "PENDING",
    aggregateType: "JOURNEY",
    aggregateId: journeyId,
    userId: command.userId,
    eventId,
    source: deps.eventBridge?.source ?? FOGROUTE_EVENT_SOURCE,
    detailType: FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED,
    detailJson: JSON.stringify(detail),
    eventBusName: deps.eventBridge?.busName ?? "FogRouteEventBus",
    attemptCount: 0,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    expiresAtEpoch: Math.floor(Date.now() / 1000) + OUTBOX_TTL_SECONDS,
  };

  const { created, record, outbox } = await createJourneyWithOutboxAtomic(
    candidateRecord,
    outboxRecord,
    deps,
  );

  return {
    created,
    journey: record,
    outbox,
    eventId: outbox.eventId,
  };
}
