import { z } from "zod";

export const FOGROUTE_EVENT_SOURCE = "fogroute.platform" as const;

export const FOGROUTE_EVENT_TYPES = {
  JOURNEY_TRACKED: "JourneyTracked",
  TRAIN_DISRUPTION_DETECTED: "TrainDisruptionDetected",
  CONNECTION_RISK_UPDATED: "ConnectionRiskUpdated",
} as const;

export const journeyTrackedDetailSchema = z.object({
  eventId: z.string().min(1),
  journeyId: z.string().min(1),
  userId: z.string().min(1),
  corridorId: z.string().min(1),
  originCode: z.string().min(2),
  destinationCode: z.string().min(2),
  trainIds: z.array(z.string().min(1)).min(1),
  trackedAtIso: z.string().min(1),
});

export const trainDisruptionDetectedDetailSchema = z.object({
  eventId: z.string().min(1),
  trainId: z.string().min(1),
  trainNumber: z.string().min(1),
  corridorId: z.string().min(1),
  delayMinutes: z.number().min(0),
  statusCode: z.string().min(1),
  visibilityMeters: z.number().min(0).optional(),
  observedAtIso: z.string().min(1),
  isSimulated: z.boolean().default(true),
});

export const connectionRiskUpdatedDetailSchema = z.object({
  eventId: z.string().min(1),
  journeyId: z.string().min(1),
  userId: z.string().min(1),
  connectionId: z.string().min(1),
  riskTier: z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]),
  effectiveBufferMinutes: z.number(),
  heuristicRiskScore: z.number().min(0).max(100),
  connectionSuccessProbability: z.number().min(0).max(1).nullable(),
  recommendedAction: z.string().min(1),
  evaluatedAtIso: z.string().min(1),
});

export type JourneyTrackedDetail = z.infer<typeof journeyTrackedDetailSchema>;
export type TrainDisruptionDetectedDetail = z.infer<
  typeof trainDisruptionDetectedDetailSchema
>;
export type ConnectionRiskUpdatedDetail = z.infer<
  typeof connectionRiskUpdatedDetailSchema
>;

/**
 * Deterministic notification ID to enforce idempotent writes in DynamoDB
 * across EventBridge retries.
 */
export function buildIdempotentNotificationId(
  journeyId: string,
  connectionId: string,
  riskTier: string,
  dateBucketUtc: string,
): string {
  return `ntf-${journeyId}-${connectionId}-${riskTier.toLowerCase()}-${dateBucketUtc}`;
}
