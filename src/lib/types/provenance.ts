export type DataSourceKind =
  | "seeded"
  | "simulated"
  | "dynamodb"
  | "hybrid"
  | "live_api";

export type AvailabilityStatus =
  | "AVAILABLE"
  | "DEGRADED"
  | "STALE"
  | "UNAVAILABLE";

export type ConfidenceLevel = "HIGH" | "MEDIUM" | "LOW" | "UNVERIFIED";

export interface DataSourceMetadata {
  sourceId: string;
  sourceType: DataSourceKind;
  isSimulated: boolean;
  providerName: string;
  observedAtIso: string;
  fetchedAtIso: string;
  freshnessAgeMinutes: number;
  availability: AvailabilityStatus;
  confidence: ConfidenceLevel;
  disclaimer?: string;
}

export interface TimestampPair {
  scheduledIso: string;
  estimatedIso: string;
  actualIso?: string;
  displayTimezone: "Asia/Kolkata";
}
