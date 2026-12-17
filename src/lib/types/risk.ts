import type { Connection, JourneyLeg } from "./journey";
import type { DataSourceMetadata } from "./provenance";

export type RiskTier = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

export type ProbabilityBasis =
  | "UNCERTAINTY_DISTRIBUTION"
  | "HEURISTIC_SCORE_ONLY";

export type DataFreshnessStatus = "FRESH" | "AGING" | "STALE" | "MISSING";

export type NotificationChannel = "in_app" | "email" | "sms";

export interface RiskFactor {
  code: string;
  label: string;
  impact: "POSITIVE" | "WARNING" | "SEVERE";
  weight: number;
  detail: string;
}

export interface ConnectionRisk {
  connectionId: string;
  riskTier: RiskTier;
  scheduledBufferMinutes: number;
  requiredTransferMinutes: number;
  effectiveTransferBufferMinutes: number;
  probabilityBasis: ProbabilityBasis;
  connectionSuccessProbability: number | null;
  heuristicRiskScore: number;
  dataFreshnessStatus: DataFreshnessStatus;
  freshnessAgeMinutes: number | null;
  reliabilityIndex: number | null;
  factors: RiskFactor[];
  explanation: string;
  recommendedAction: string;
  evaluatedAtIso: string;
  metadata: DataSourceMetadata;
}

export interface AlternativeRoute {
  routeId: string;
  originCode: string;
  destinationCode: string;
  legs: JourneyLeg[];
  connections: Connection[];
  connectionRisks: ConnectionRisk[];
  totalDurationMinutes: number;
  transferCount: number;
  minEffectiveBufferMinutes: number | null;
  worstConnectionRisk: RiskTier;
  routeScore: number;
  timeDeltaVsOriginalMinutes: number | null;
  whyRecommended: string;
  tradeoffs: string[];
}

export interface RecoveryRecommendation {
  recommendationId: string;
  journeyId: string;
  originCode: string;
  destinationCode: string;
  generatedAtIso: string;
  originalWorstRisk: RiskTier;
  feasibleAlternativesFound: boolean;
  alternatives: AlternativeRoute[];
  fallbackAdvice: string | null;
  metadata: DataSourceMetadata;
}

export interface Notification {
  notificationId: string;
  userId: string;
  journeyId: string;
  connectionId?: string;
  riskTier: RiskTier;
  title: string;
  message: string;
  recommendedAction?: string;
  read: boolean;
  createdAtIso: string;
  metadata: DataSourceMetadata;
}

export type AlertNotification = Notification;

export interface UserProfileSettings {
  userId: string;
  homeHubCode: string;
  minTransferBufferMins: number;
  alertOnTier: RiskTier;
  channels: NotificationChannel[];
}
