import type {
  AlertNotification,
  ConnectionRisk,
  Journey,
  RecoveryRecommendation,
  RiskTier,
  WeatherObservation,
} from "@/lib/types";
import { RISK_SEVERITY_ORDER } from "@/lib/aws/events";

export interface ProviderCapabilityStatus {
  providerId: string;
  providerName: string;
  mode: "SIMULATED" | "LIVE_API";
  isSimulated: boolean;
  supportsLiveTelemetry: boolean;
  supportsLiveWeather: boolean;
  availability: "AVAILABLE" | "DEGRADED" | "UNAVAILABLE";
  disclaimer: string;
}

export interface EvaluatedJourneyItem {
  journey: Journey;
  worstRisk: RiskTier | "UNKNOWN";
  connectionRisks: ConnectionRisk[];
  recommendation: RecoveryRecommendation | null;
  hasMissingOrStaleData: boolean;
  minEffectiveBufferMinutes: number | null;
}

export interface NotificationDeliverySummary {
  total: number;
  unread: number;
  sent: number;
  pending: number;
  failed: number;
  skippedSnsDisabled: number;
}

export interface AnalyticsBucket {
  dateKey: string;
  alerts: number;
  highOrCritical: number;
}

export interface OverviewAggregation {
  activeJourneysCount: number;
  disruptedJourneysCount: number;
  atRiskConnectionsCount: number;
  missingOrStaleJourneysCount: number;
  riskDistribution: Array<{ tier: RiskTier; count: number }>;
  notificationSummary: NotificationDeliverySummary;
  analyticsSeries: AnalyticsBucket[];
  sampleSizeNotice: string | null;
}

export function getWorstRiskOrUnknown(
  risks: readonly ConnectionRisk[],
  hasMissingData: boolean,
): RiskTier | "UNKNOWN" {
  if (risks.length === 0) {
    return hasMissingData ? "UNKNOWN" : "LOW";
  }
  let worst: RiskTier = "LOW";
  for (const risk of risks) {
    if (RISK_SEVERITY_ORDER[risk.riskTier] > RISK_SEVERITY_ORDER[worst]) {
      worst = risk.riskTier;
    }
  }
  return worst;
}

/**
 * Deduplicates notifications by stable `notificationId` so analytics never
 * double-count duplicate EventBridge or stream-retried alert records.
 */
export function deduplicateNotifications<
  T extends Pick<AlertNotification, "notificationId">,
>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.notificationId)) continue;
    seen.add(item.notificationId);
    out.push(item);
  }
  return out;
}

export function aggregateRiskDistribution(
  evaluatedJourneys: readonly EvaluatedJourneyItem[],
): Array<{ tier: RiskTier; count: number }> {
  const counts: Record<RiskTier, number> = {
    LOW: 0,
    MODERATE: 0,
    HIGH: 0,
    CRITICAL: 0,
  };

  for (const item of evaluatedJourneys) {
    for (const risk of item.connectionRisks) {
      counts[risk.riskTier] += 1;
    }
  }

  return (["LOW", "MODERATE", "HIGH", "CRITICAL"] as const).map((tier) => ({
    tier,
    count: counts[tier],
  }));
}

export function summarizeNotificationDelivery(
  items: readonly (AlertNotification & { deliveryState?: string })[],
): NotificationDeliverySummary {
  const deduped = deduplicateNotifications(items);
  let unread = 0;
  let sent = 0;
  let pending = 0;
  let failed = 0;
  let skippedSnsDisabled = 0;

  for (const n of deduped) {
    if (!n.read) unread += 1;
    if (n.deliveryState === "SENT") sent += 1;
    else if (n.deliveryState === "FAILED") failed += 1;
    else if (n.deliveryState === "SKIPPED_SNS_DISABLED") skippedSnsDisabled += 1;
    else pending += 1;
  }

  return {
    total: deduped.length,
    unread,
    sent,
    pending,
    failed,
    skippedSnsDisabled,
  };
}

export function buildAnalyticsSeries(
  notifications: readonly AlertNotification[],
  daysRange = 14,
): AnalyticsBucket[] {
  const deduped = deduplicateNotifications(notifications);
  const cutoffMs = Date.now() - daysRange * 24 * 60 * 60 * 1000;
  const buckets = new Map<string, { alerts: number; highOrCritical: number }>();

  for (const n of deduped) {
    const ts = Date.parse(n.createdAtIso);
    if (Number.isNaN(ts) || ts < cutoffMs) continue;
    const dateKey = new Date(ts).toISOString().slice(0, 10);
    const current = buckets.get(dateKey) ?? { alerts: 0, highOrCritical: 0 };
    current.alerts += 1;
    if (n.riskTier === "HIGH" || n.riskTier === "CRITICAL") {
      current.highOrCritical += 1;
    }
    buckets.set(dateKey, current);
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, counts]) => ({ dateKey, ...counts }));
}

export function aggregateOverview(params: {
  evaluatedJourneys: readonly EvaluatedJourneyItem[];
  notifications: readonly (AlertNotification & { deliveryState?: string })[];
  weather: readonly WeatherObservation[];
  daysRange?: number;
}): OverviewAggregation {
  const activeJourneysCount = params.evaluatedJourneys.filter(
    (j) => j.journey.status === "ACTIVE",
  ).length;
  const disruptedJourneysCount = params.evaluatedJourneys.filter(
    (j) =>
      j.journey.status === "DISRUPTED" ||
      j.worstRisk === "HIGH" ||
      j.worstRisk === "CRITICAL",
  ).length;
  const atRiskConnectionsCount = params.evaluatedJourneys.reduce(
    (sum, j) =>
      sum +
      j.connectionRisks.filter(
        (r) => r.riskTier === "HIGH" || r.riskTier === "CRITICAL",
      ).length,
    0,
  );
  const missingOrStaleJourneysCount = params.evaluatedJourneys.filter(
    (j) => j.hasMissingOrStaleData,
  ).length;

  const dedupedNotifications = deduplicateNotifications(params.notifications);
  const riskDistribution = aggregateRiskDistribution(params.evaluatedJourneys);
  const notificationSummary = summarizeNotificationDelivery(dedupedNotifications);
  const analyticsSeries = buildAnalyticsSeries(
    dedupedNotifications,
    params.daysRange ?? 14,
  );

  const totalSample = params.evaluatedJourneys.length + dedupedNotifications.length;
  const sampleSizeNotice =
    totalSample < 5
      ? `Small sample size (${params.evaluatedJourneys.length} journey(s), ${dedupedNotifications.length} unique alert(s)). Trends are descriptive only and not statistically representative.`
      : null;

  return {
    activeJourneysCount,
    disruptedJourneysCount,
    atRiskConnectionsCount,
    missingOrStaleJourneysCount,
    riskDistribution,
    notificationSummary,
    analyticsSeries,
    sampleSizeNotice,
  };
}
