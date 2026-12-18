import { z } from "zod";
import type { RiskTier } from "@/lib/types";

export const FOGROUTE_EVENT_SOURCE = "fogroute.platform" as const;

export type EventDispatchStatus = "PENDING" | "PUBLISHED" | "FAILED";

export const FOGROUTE_EVENT_TYPES = {
  JOURNEY_TRACKED: "JourneyTracked",
  TRAIN_DISRUPTION_DETECTED: "TrainDisruptionDetected",
  CONNECTION_RISK_UPDATED: "ConnectionRiskUpdated",
} as const;

export const RISK_SEVERITY_ORDER: Record<RiskTier, number> = {
  LOW: 0,
  MODERATE: 1,
  HIGH: 2,
  CRITICAL: 3,
};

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
  sourceProvider: z.string().min(1).optional(),
  schemaVersion: z.string().min(1).optional(),
  observationKind: z
    .enum(["MEASURED", "REPORTED", "FORECAST", "DERIVED", "SIMULATED"])
    .optional(),
  delayClassification: z
    .enum([
      "PROVIDER_REPORTED",
      "ESTIMATED_FROM_OBSERVATIONS",
      "PREDICTED",
      "MISSING_OR_STALE",
    ])
    .optional(),
  eventAction: z
    .enum(["DELAY", "CANCELLED", "DIVERTED", "RECOVERED", "ON_TIME"])
    .optional(),
  isCancelled: z.boolean().optional(),
  isDiverted: z.boolean().optional(),
});

export const connectionRiskUpdatedDetailSchema = z.object({
  eventId: z.string().min(1),
  journeyId: z.string().min(1),
  userId: z.string().min(1),
  connectionId: z.string().min(1),
  previousRiskTier: z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]).optional(),
  riskTier: z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]),
  alertEpoch: z.number().int().min(0).default(1),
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
 * Deterministic notification ID keyed by risk transition epoch rather than
 * calendar date. EventBridge/Lambda retries at the same alertEpoch deduplicate
 * idempotently, while genuine recovery followed by a new escalation increments
 * alertEpoch and permits a fresh alert on the same day.
 */
export function buildIdempotentNotificationId(
  journeyId: string,
  connectionId: string,
  riskTier: string,
  alertEpoch: number,
): string {
  return `ntf-${journeyId}-${connectionId}-${riskTier.toLowerCase()}-e${alertEpoch}`;
}

export function buildJourneyTrackedOutboxId(journeyId: string): string {
  return `obx-tracked-${journeyId}`;
}

export function buildConnectionRiskOutboxId(
  journeyId: string,
  connectionId: string,
  riskTier: RiskTier,
  alertEpoch: number,
  sourceEventId?: string,
): string {
  const base = `obx-risk-${journeyId}-${connectionId}-${riskTier.toLowerCase()}-e${alertEpoch}`;
  return sourceEventId ? `${base}-${sourceEventId}` : base;
}

export function getWorstRiskTier(
  tiers: readonly RiskTier[],
): RiskTier {
  let worst: RiskTier = "LOW";
  for (const tier of tiers) {
    if (RISK_SEVERITY_ORDER[tier] > RISK_SEVERITY_ORDER[worst]) {
      worst = tier;
    }
  }
  return worst;
}
