import "server-only";
import { createHash } from "node:crypto";
import {
  markJourneyTrackingPublished,
  putJourneyPendingIdempotent,
  type DynamoDeps,
  type PersistedJourneyRecord,
} from "@/lib/aws/dynamodb";
import {
  publishJourneyTrackedEvent,
  type PublishEventDeps,
} from "@/lib/aws/eventbridge";
import type { Connection, JourneyLeg } from "@/lib/types";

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
 * Persists a journey to FogRouteJourneys and emits JourneyTracked to
 * FogRouteEventBus. Uses an explicit PENDING -> PUBLISHED outbox flag so
 * EventBridge failures throw (never falsely succeeding) and retries on the
 * same idempotency key resume publishing without leaving orphaned journeys.
 */
export async function trackJourneyInAws(
  command: TrackJourneyCommand,
  deps: DynamoDeps & { eventBridge?: PublishEventDeps } = {},
): Promise<TrackJourneyResult> {
  const nowIso = new Date().toISOString();
  const journeyId = deriveDeterministicJourneyId(command.userId, command);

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

  const { created, record } = await putJourneyPendingIdempotent(
    candidateRecord,
    deps,
  );

  // Idempotent replay after full completion: return existing record without re-publishing
  if (!created && record.trackingPublished && record.trackingEventId) {
    return {
      created: false,
      journey: record,
      eventId: record.trackingEventId,
    };
  }

  // Publish JourneyTracked (either fresh creation or recovery retry from PENDING)
  const { eventId } = await publishJourneyTrackedEvent(
    {
      eventId: `evt-${journeyId}`,
      journeyId: record.journeyId,
      userId: record.userId,
      corridorId: record.corridorId,
      originCode: record.originCode,
      destinationCode: record.destinationCode,
      trainIds: record.legs.map((l) => l.trainId),
      trackedAtIso: nowIso,
    },
    deps.eventBridge,
  );

  const publishedRecord = await markJourneyTrackingPublished(
    {
      userId: record.userId,
      journeyId: record.journeyId,
      eventId,
      publishedAtIso: nowIso,
    },
    deps,
  );

  return {
    created,
    journey: publishedRecord,
    eventId,
  };
}
