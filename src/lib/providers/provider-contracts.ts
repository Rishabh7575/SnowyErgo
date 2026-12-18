import type {
  NormalizedTrainRunningObservation,
  NormalizedWeatherObservation,
  ProviderCapability,
  ProviderHealth,
} from "@/lib/types";
import type { TrainDataProvider, TrainQueryFilter } from "./train-data-provider";

/**
 * Production railway provider contract.
 * Extends TrainDataProvider so risk-engine, recovery-engine, and UI remain
 * decoupled from the specific upstream authority or commercial aggregator.
 */
export interface RailwayDataProvider extends TrainDataProvider {
  readonly domain: "RAILWAY";
  readonly isLiveVerified: boolean;
  getCapabilities(): ProviderCapability;
  getHealth(nowIso?: string): Promise<ProviderHealth>;
  getTrainRunningStatus(
    trainNumber: string,
    journeyDate?: string,
  ): Promise<NormalizedTrainRunningObservation | null>;
  listDisruptionObservations(
    filter?: Pick<TrainQueryFilter, "corridorId">,
  ): Promise<NormalizedTrainRunningObservation[]>;
}

/**
 * Production weather provider contract supporting IMD endpoints while
 * preserving strict distinctions between measured observations, reported
 * fog categories, nowcasts, warnings, and forecasts.
 */
export interface WeatherDataProvider {
  readonly providerId: string;
  readonly providerName: string;
  readonly domain: "WEATHER";
  readonly isSimulated: boolean;
  readonly isLiveVerified: boolean;
  getCapabilities(): ProviderCapability;
  getHealth(nowIso?: string): Promise<ProviderHealth>;
  getCurrentObservations(
    stationIds?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]>;
  getStationNowcasts(
    stationIds?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]>;
  getDistrictWarnings(
    districtCodes?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]>;
  getAwsArgObservations(
    stationIds?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]>;
  getForecasts(
    stationIds?: readonly string[],
  ): Promise<NormalizedWeatherObservation[]>;
}
