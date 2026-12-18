import "server-only";
import {
  EventBridgeClient,
  PutEventsCommand,
} from "@aws-sdk/client-eventbridge";
import { getEventBridgeClient } from "@/lib/aws/clients";
import { getEventBridgeConfig } from "@/lib/aws/config";
import {
  FOGROUTE_EVENT_TYPES,
  journeyTrackedDetailSchema,
  type JourneyTrackedDetail,
} from "@/lib/aws/events";
import { ExternalServiceError, ValidationError } from "@/lib/utils/errors";

export interface PublishEventDeps {
  client?: Pick<EventBridgeClient, "send">;
  busName?: string;
  source?: string;
}

export async function publishJourneyTrackedEvent(
  detail: JourneyTrackedDetail,
  deps: PublishEventDeps = {},
): Promise<{ eventId: string }> {
  const parsed = journeyTrackedDetailSchema.safeParse(detail);
  if (!parsed.success) {
    throw new ValidationError(
      "Invalid JourneyTracked event payload",
      parsed.error.issues,
    );
  }

  const cfg = getEventBridgeConfig();
  const client = deps.client ?? getEventBridgeClient();
  const busName = deps.busName ?? cfg.busName;
  const source = deps.source ?? cfg.source;

  let response;
  try {
    response = await client.send(
      new PutEventsCommand({
        Entries: [
          {
            EventBusName: busName,
            Source: source,
            DetailType: FOGROUTE_EVENT_TYPES.JOURNEY_TRACKED,
            Detail: JSON.stringify(parsed.data),
          },
        ],
      }),
    );
  } catch (err) {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "ERROR",
        service: "FogRouteEventBridge",
        operation: "publishJourneyTrackedEvent",
        errorName: err instanceof Error ? err.name : "UnknownError",
        errorMessage:
          err instanceof Error ? err.message : "Unknown EventBridge error",
      }),
    );
    throw new ExternalServiceError(
      "Failed to publish event to Amazon EventBridge",
    );
  }

  const failedCount = response.FailedEntryCount ?? 0;
  const firstEntry = response.Entries?.[0];
  if (failedCount > 0 || !firstEntry?.EventId) {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "ERROR",
        service: "FogRouteEventBridge",
        operation: "publishJourneyTrackedEvent",
        failedEntryCount: failedCount,
        errorCode: firstEntry?.ErrorCode ?? "UNKNOWN",
      }),
    );
    throw new ExternalServiceError(
      "Amazon EventBridge failed to accept the event entry",
    );
  }

  return { eventId: firstEntry.EventId };
}
