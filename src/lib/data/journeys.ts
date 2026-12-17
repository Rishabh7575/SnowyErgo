import type { Connection, Journey, JourneyLeg, Train } from "@/lib/types";
import { diffMinutes } from "@/lib/utils/timezone";
import { SEEDED_STATIONS } from "@/lib/data/stations";
import { SEEDED_TRAINS } from "@/lib/data/trains";
import {
  createSeededMetadata,
  SEEDED_REFERENCE_TIME_ISO,
} from "@/lib/data/weather";

function findTrain(trainNumber: string): Train {
  const train = SEEDED_TRAINS.find((t) => t.trainNumber === trainNumber);
  if (!train) {
    throw new Error(`Missing seeded train ${trainNumber}`);
  }
  return train;
}

function buildLegFromTrain(
  train: Train,
  legIndex: number,
  originCode: string,
  destinationCode: string,
): JourneyLeg {
  const originStop = train.stops.find((s) => s.stationCode === originCode);
  const destStop = train.stops.find((s) => s.stationCode === destinationCode);
  if (
    !originStop ||
    !destStop ||
    !originStop.scheduledDepartureIso ||
    !originStop.estimatedDepartureIso ||
    !destStop.scheduledArrivalIso ||
    !destStop.estimatedArrivalIso
  ) {
    throw new Error(
      `Invalid segment ${originCode}->${destinationCode} on train ${train.trainNumber}`,
    );
  }

  return {
    legId: `leg-${train.trainNumber.toLowerCase()}-${legIndex}`,
    legIndex,
    trainId: train.trainId,
    trainNumber: train.trainNumber,
    trainName: train.trainName,
    originCode,
    destinationCode,
    scheduledDepartureIso: originStop.scheduledDepartureIso,
    estimatedDepartureIso: originStop.estimatedDepartureIso,
    scheduledArrivalIso: destStop.scheduledArrivalIso,
    estimatedArrivalIso: destStop.estimatedArrivalIso,
    estimatedDelayMinutes: destStop.arrivalDelayMinutes ?? train.status.delayMinutes,
    arrivalUncertainty: train.status.uncertainty,
    corridorId: train.corridorId,
    statusCode: train.status.statusCode,
    metadata: train.metadata,
  };
}

function buildConnection(
  connectionId: string,
  incomingLeg: JourneyLeg,
  outgoingLeg: JourneyLeg,
): Connection {
  const station = SEEDED_STATIONS.find(
    (s) => s.code === incomingLeg.destinationCode,
  );
  const requiredTransferMinutes = station?.defaultTransferMinutes ?? 20;
  const scheduledBufferMinutes =
    diffMinutes(
      incomingLeg.scheduledArrivalIso,
      outgoingLeg.scheduledDepartureIso,
    ) - requiredTransferMinutes;
  const effectiveBufferMinutes =
    diffMinutes(
      incomingLeg.estimatedArrivalIso,
      outgoingLeg.scheduledDepartureIso,
    ) - requiredTransferMinutes;

  return {
    connectionId,
    incomingLegId: incomingLeg.legId,
    outgoingLegId: outgoingLeg.legId,
    transferStationCode: incomingLeg.destinationCode,
    transferWindow: {
      transferStationCode: incomingLeg.destinationCode,
      transferStationName: station?.name ?? incomingLeg.destinationCode,
      incomingArrivalScheduledIso: incomingLeg.scheduledArrivalIso,
      incomingArrivalEstimatedIso: incomingLeg.estimatedArrivalIso,
      outgoingDepartureScheduledIso: outgoingLeg.scheduledDepartureIso,
      outgoingDepartureEstimatedIso: outgoingLeg.estimatedDepartureIso,
      requiredTransferMinutes,
      scheduledBufferMinutes,
      effectiveBufferMinutes,
      platformChangeLikely: true,
    },
  };
}

function buildSampleJourney(params: {
  journeyId: string;
  label: string;
  status: Journey["status"];
  segments: Array<{ trainNumber: string; originCode: string; destinationCode: string }>;
}): Journey {
  const legs = params.segments.map((seg, idx) =>
    buildLegFromTrain(
      findTrain(seg.trainNumber),
      idx,
      seg.originCode,
      seg.destinationCode,
    ),
  );
  const connections: Connection[] = [];
  for (let i = 0; i < legs.length - 1; i++) {
    const incoming = legs[i];
    const outgoing = legs[i + 1];
    if (incoming && outgoing) {
      connections.push(
        buildConnection(`${params.journeyId}-conn-${i + 1}`, incoming, outgoing),
      );
    }
  }

  return {
    journeyId: params.journeyId,
    userId: "demo-passenger-1",
    label: params.label,
    status: params.status,
    originCode: legs[0]?.originCode ?? "",
    destinationCode: legs[legs.length - 1]?.destinationCode ?? "",
    travelDateIst: "2026-12-18",
    legs,
    connections,
    createdAtIso: SEEDED_REFERENCE_TIME_ISO,
    updatedAtIso: SEEDED_REFERENCE_TIME_ISO,
    metadata: createSeededMetadata(`seed-journey-${params.journeyId}`),
  };
}

/**
 * Three canonical demonstration journeys:
 * 1. Normal / Low Risk: GAYA -> BSB -> NDLS (55m raw / 35m effective buffer)
 * 2. Moderate Fog Risk: PNBE -> CNB -> NDLS (moderate delay via FR-12393 -> FR-12451? Wait: FR-12393 arrives CNB est 15:15, FR-12451 departs 16:15 = 60m raw -> 40m effective; let's use FR-15011 -> FR-12301 at PRYJ: 14:55 -> 17:15, or FR-14223 -> FR-22435 at BSB: 09:50 -> 10:15 = 25m raw / 5m effective!)
 * 3. Heavily Disrupted / Critical: PNBE -> PRYJ -> NDLS (FR-22401 +125m misses FR-12417)
 */
export const SEEDED_JOURNEYS: readonly Journey[] = [
  buildSampleJourney({
    journeyId: "jrn-normal-gaya-ndls",
    label: "Gaya to New Delhi via Varanasi (Normal Winter Run)",
    status: "ACTIVE",
    segments: [
      { trainNumber: "FR-13005", originCode: "GAYA", destinationCode: "BSB" },
      { trainNumber: "FR-22435", originCode: "BSB", destinationCode: "NDLS" },
    ],
  }),
  buildSampleJourney({
    journeyId: "jrn-moderate-pnbe-bsb-ndls",
    label: "Patna to New Delhi via Varanasi (Moderate Fog Delay)",
    status: "ACTIVE",
    segments: [
      { trainNumber: "FR-14223", originCode: "PNBE", destinationCode: "BSB" },
      { trainNumber: "FR-22435", originCode: "BSB", destinationCode: "NDLS" },
    ],
  }),
  buildSampleJourney({
    journeyId: "jrn-critical-pnbe-pryj-ndls",
    label: "Patna to New Delhi via Prayagraj (Heavily Disrupted)",
    status: "DISRUPTED",
    segments: [
      { trainNumber: "FR-22401", originCode: "PNBE", destinationCode: "PRYJ" },
      { trainNumber: "FR-12417", originCode: "PRYJ", destinationCode: "NDLS" },
    ],
  }),
];
