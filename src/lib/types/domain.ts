export type RiskTier = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

export type FogSeverity =
  | "CLEAR"
  | "MIST"
  | "MODERATE_FOG"
  | "DENSE_FOG"
  | "SEVERE_FOG";

export type DataSourceKind = "dynamodb" | "simulated" | "seeded" | "hybrid";

export type JourneyStatus = "ACTIVE" | "COMPLETED" | "DISRUPTED" | "ARCHIVED";

export type NotificationChannel = "in_app" | "email" | "sms";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface StationRef {
  code: string;
  name: string;
  coordinates: GeoPoint;
  zone: string;
  fogProne: boolean;
}

export interface CorridorRef {
  id: string;
  name: string;
  originCode: string;
  destinationCode: string;
  stationCodes: string[];
}

export interface TrainLeg {
  legIndex: number;
  trainNumber: string;
  trainName: string;
  originCode: string;
  destinationCode: string;
  scheduledDepartureIso: string;
  scheduledArrivalIso: string;
  estimatedDelayMins: number;
}

export interface TrackedJourney {
  journeyId: string;
  userId: string;
  status: JourneyStatus;
  corridorId: string;
  legs: TrainLeg[];
  transferBufferMins: number;
  missProbability: number;
  riskTier: RiskTier;
  updatedAtIso: string;
}

export interface FogTelemetrySnapshot {
  corridorId: string;
  timestampIso: string;
  visibilityMeters: number;
  severity: FogSeverity;
  temperatureC: number;
  dewPointC: number;
  expectedDelayMultiplier: number;
}

export interface RecoveryOption {
  id: string;
  title: string;
  strategy: "EARLIER_FEEDER" | "ALTERNATE_HUB" | "DIRECT_REROUTE" | "BUFFER_EXTEND";
  legs: TrainLeg[];
  totalDurationMins: number;
  transferBufferMins: number;
  projectedRiskTier: RiskTier;
  missProbability: number;
  timeDeltaMins: number;
}

export interface AlertNotification {
  notificationId: string;
  userId: string;
  journeyId: string;
  riskTier: RiskTier;
  title: string;
  message: string;
  read: boolean;
  createdAtIso: string;
}

export interface UserProfileSettings {
  userId: string;
  homeHubCode: string;
  minTransferBufferMins: number;
  alertOnTier: RiskTier;
  channels: NotificationChannel[];
}
