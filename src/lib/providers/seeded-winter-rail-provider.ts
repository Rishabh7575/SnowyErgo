import {
  SEEDED_DELAY_OBSERVATIONS,
  SEEDED_JOURNEYS,
  SEEDED_REFERENCE_TIME_ISO,
  SEEDED_STATIONS,
  SEEDED_TRAINS,
  SEEDED_WEATHER_OBSERVATIONS,
} from "@/lib/data";
import type {
  DelayObservation,
  Journey,
  Station,
  Train,
  WeatherObservation,
} from "@/lib/types";
import type {
  TrainDataProvider,
  TrainQueryFilter,
} from "@/lib/providers/train-data-provider";

export interface SeededWinterRailProviderOptions {
  stations?: readonly Station[];
  trains?: readonly Train[];
  weatherObservations?: readonly WeatherObservation[];
  delayObservations?: readonly DelayObservation[];
  journeys?: readonly Journey[];
  referenceTimeIso?: string;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Deterministic, clearly labelled simulated railway data provider backed by
 * curated Northern/Eastern India winter-fog timetables.
 */
export class SeededWinterRailProvider implements TrainDataProvider {
  public readonly providerId = "seeded-winter-rail";
  public readonly providerName = "SeededWinterRailProvider";
  public readonly isSimulated = true;

  private readonly stations: readonly Station[];
  private readonly trains: readonly Train[];
  private readonly weatherObservations: readonly WeatherObservation[];
  private readonly delayObservations: readonly DelayObservation[];
  private readonly journeys: readonly Journey[];
  private readonly referenceTimeIso: string;

  constructor(options: SeededWinterRailProviderOptions = {}) {
    this.stations = options.stations ?? SEEDED_STATIONS;
    this.trains = options.trains ?? SEEDED_TRAINS;
    this.weatherObservations =
      options.weatherObservations ?? SEEDED_WEATHER_OBSERVATIONS;
    this.delayObservations =
      options.delayObservations ?? SEEDED_DELAY_OBSERVATIONS;
    this.journeys = options.journeys ?? SEEDED_JOURNEYS;
    this.referenceTimeIso =
      options.referenceTimeIso ?? SEEDED_REFERENCE_TIME_ISO;
  }

  public getReferenceTimeIso(): string {
    return this.referenceTimeIso;
  }

  public async listStations(): Promise<Station[]> {
    return clone([...this.stations]);
  }

  public async getStationByCode(code: string): Promise<Station | null> {
    const normalized = code.trim().toUpperCase();
    const match = this.stations.find((s) => s.code === normalized);
    return match ? clone(match) : null;
  }

  public async listTrains(filter?: TrainQueryFilter): Promise<Train[]> {
    const origin = filter?.originCode?.trim().toUpperCase();
    const destination = filter?.destinationCode?.trim().toUpperCase();

    const matches = this.trains.filter((train) => {
      if (filter?.statusCode && train.status.statusCode !== filter.statusCode) {
        return false;
      }
      if (filter?.corridorId && train.corridorId !== filter.corridorId) {
        return false;
      }
      if (origin || destination) {
        const originIdx = origin
          ? train.stops.findIndex((s) => s.stationCode === origin)
          : 0;
        const destIdx = destination
          ? train.stops.findIndex((s) => s.stationCode === destination)
          : train.stops.length - 1;
        if (originIdx === -1 || destIdx === -1 || originIdx >= destIdx) {
          return false;
        }
      }
      return true;
    });

    return clone(matches);
  }

  public async getTrainById(trainId: string): Promise<Train | null> {
    const match = this.trains.find(
      (t) => t.trainId === trainId || t.trainNumber === trainId,
    );
    return match ? clone(match) : null;
  }

  public async listWeatherObservations(): Promise<WeatherObservation[]> {
    return clone([...this.weatherObservations]);
  }

  public async getWeatherByStation(
    stationCode: string,
  ): Promise<WeatherObservation | null> {
    const normalized = stationCode.trim().toUpperCase();
    const match = this.weatherObservations.find(
      (w) => w.stationCode === normalized,
    );
    return match ? clone(match) : null;
  }

  public async listDelayObservations(
    trainId?: string,
  ): Promise<DelayObservation[]> {
    const matches = trainId
      ? this.delayObservations.filter(
          (d) => d.trainId === trainId || d.trainNumber === trainId,
        )
      : [...this.delayObservations];
    return clone(matches);
  }

  public async listSampleJourneys(): Promise<Journey[]> {
    return clone([...this.journeys]);
  }

  public async getJourneyById(journeyId: string): Promise<Journey | null> {
    const match = this.journeys.find((j) => j.journeyId === journeyId);
    return match ? clone(match) : null;
  }
}
