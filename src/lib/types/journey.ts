import type { DataSourceMetadata } from "./provenance";
import type { ArrivalUncertainty, TrainStatusCode } from "./rail";

export type JourneyStatus = "ACTIVE" | "COMPLETED" | "DISRUPTED" | "ARCHIVED";

export type DelayCause =
  | "DENSE_FOG"
  | "CONGESTION"
  | "SIGNALING"
  | "OPERATIONAL"
  | "UNKNOWN";

export interface DelayObservation {
  observationId: string;
  trainId: string;
  trainNumber: string;
  stationCode: string;
  delayMinutes: number;
  cause: DelayCause;
  observedAtIso: string;
  uncertainty?: ArrivalUncertainty;
  metadata: DataSourceMetadata;
}

export interface TransferWindow {
  transferStationCode: string;
  transferStationName: string;
  incomingArrivalScheduledIso: string;
  incomingArrivalEstimatedIso: string;
  outgoingDepartureScheduledIso: string;
  outgoingDepartureEstimatedIso?: string;
  requiredTransferMinutes: number;
  scheduledBufferMinutes: number;
  effectiveBufferMinutes: number;
  platformChangeLikely: boolean;
}

export interface Connection {
  connectionId: string;
  incomingLegId: string;
  outgoingLegId: string;
  transferStationCode: string;
  transferWindow: TransferWindow;
}

export interface JourneyLeg {
  legId: string;
  legIndex: number;
  trainId: string;
  trainNumber: string;
  trainName: string;
  originCode: string;
  destinationCode: string;
  scheduledDepartureIso: string;
  estimatedDepartureIso: string;
  scheduledArrivalIso: string;
  estimatedArrivalIso: string;
  estimatedDelayMinutes: number;
  arrivalUncertainty?: ArrivalUncertainty;
  corridorId: string;
  statusCode: TrainStatusCode;
  metadata: DataSourceMetadata;
}

export interface Journey {
  journeyId: string;
  userId: string;
  label: string;
  status: JourneyStatus;
  originCode: string;
  destinationCode: string;
  travelDateIst: string;
  legs: JourneyLeg[];
  connections: Connection[];
  createdAtIso: string;
  updatedAtIso: string;
  metadata: DataSourceMetadata;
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
