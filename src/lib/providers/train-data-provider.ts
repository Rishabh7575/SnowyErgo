import type {
  DelayObservation,
  Journey,
  Station,
  Train,
  TrainStatusCode,
  WeatherObservation,
} from "@/lib/types";

export interface TrainQueryFilter {
  originCode?: string;
  destinationCode?: string;
  statusCode?: TrainStatusCode;
  corridorId?: string;
}

/**
 * Abstraction boundary separating rail/weather data acquisition from
 * FogRoute's intelligence engines.
 *
 * A future live railway provider (e.g., NTES / RailRadar / partner API) should
 * implement this exact interface with `isSimulated = false` and real-time
 * `observedAtIso` timestamps so `risk-engine` and `recovery-engine` require
 * zero algorithmic rewrites.
 */
export interface TrainDataProvider {
  readonly providerId: string;
  readonly providerName: string;
  readonly isSimulated: boolean;

  listStations(): Promise<Station[]>;
  getStationByCode(code: string): Promise<Station | null>;

  listTrains(filter?: TrainQueryFilter): Promise<Train[]>;
  getTrainById(trainId: string): Promise<Train | null>;

  listWeatherObservations(): Promise<WeatherObservation[]>;
  getWeatherByStation(stationCode: string): Promise<WeatherObservation | null>;

  listDelayObservations(trainId?: string): Promise<DelayObservation[]>;

  listSampleJourneys(): Promise<Journey[]>;
  getJourneyById(journeyId: string): Promise<Journey | null>;
}
