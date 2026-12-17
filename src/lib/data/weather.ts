import type {
  DataSourceMetadata,
  FogSeverity,
  WeatherObservation,
} from "@/lib/types";

export const SEEDED_REFERENCE_TIME_ISO = "2026-12-18T01:00:00.000Z"; // 06:30 IST

export const SEEDED_SIMULATION_DISCLAIMER =
  "Simulated winter-fog demonstration dataset; not live Indian Railways or IMD telemetry.";

export function createSeededMetadata(
  sourceId: string,
  observedAtIso = SEEDED_REFERENCE_TIME_ISO,
): DataSourceMetadata {
  return {
    sourceId,
    sourceType: "seeded",
    isSimulated: true,
    providerName: "SeededWinterRailProvider",
    observedAtIso,
    fetchedAtIso: SEEDED_REFERENCE_TIME_ISO,
    freshnessAgeMinutes: 0,
    availability: "AVAILABLE",
    confidence: "MEDIUM",
    disclaimer: SEEDED_SIMULATION_DISCLAIMER,
  };
}

function classifyFog(visibilityMeters: number): {
  severity: FogSeverity;
  fogDensityIndex: number;
  expectedDelayMinutesPer100Km: number;
  advisoryLabel: string;
} {
  if (visibilityMeters < 50) {
    return {
      severity: "SEVERE_FOG",
      fogDensityIndex: 0.95,
      expectedDelayMinutesPer100Km: 28,
      advisoryLabel: "Very dense winter fog (<50m visibility)",
    };
  }
  if (visibilityMeters < 200) {
    return {
      severity: "DENSE_FOG",
      fogDensityIndex: 0.78,
      expectedDelayMinutesPer100Km: 18,
      advisoryLabel: "Dense winter fog (50-200m visibility)",
    };
  }
  if (visibilityMeters < 500) {
    return {
      severity: "MODERATE_FOG",
      fogDensityIndex: 0.52,
      expectedDelayMinutesPer100Km: 10,
      advisoryLabel: "Moderate fog (200-500m visibility)",
    };
  }
  if (visibilityMeters <= 1000) {
    return {
      severity: "MIST",
      fogDensityIndex: 0.25,
      expectedDelayMinutesPer100Km: 4,
      advisoryLabel: "Shallow fog / mist (500-1000m visibility)",
    };
  }
  return {
    severity: "CLEAR",
    fogDensityIndex: 0.05,
    expectedDelayMinutesPer100Km: 0,
    advisoryLabel: "Clear visibility (>1000m)",
  };
}

const RAW_WEATHER_SAMPLES: ReadonlyArray<{
  stationCode: string;
  corridorId: string;
  visibilityMeters: number;
  temperatureC: number;
  dewPointC: number;
  humidityPercent: number;
  windSpeedKmh: number;
}> = [
  {
    stationCode: "NDLS",
    corridorId: "cor-gangetic-trunk",
    visibilityMeters: 140,
    temperatureC: 7.4,
    dewPointC: 7.0,
    humidityPercent: 97,
    windSpeedKmh: 4,
  },
  {
    stationCode: "CNB",
    corridorId: "cor-gangetic-trunk",
    visibilityMeters: 42,
    temperatureC: 6.8,
    dewPointC: 6.7,
    humidityPercent: 99,
    windSpeedKmh: 2,
  },
  {
    stationCode: "LKO",
    corridorId: "cor-awadh-diversion",
    visibilityMeters: 180,
    temperatureC: 7.9,
    dewPointC: 7.4,
    humidityPercent: 96,
    windSpeedKmh: 5,
  },
  {
    stationCode: "PRYJ",
    corridorId: "cor-gangetic-trunk",
    visibilityMeters: 110,
    temperatureC: 8.2,
    dewPointC: 7.9,
    humidityPercent: 98,
    windSpeedKmh: 3,
  },
  {
    stationCode: "BSB",
    corridorId: "cor-awadh-diversion",
    visibilityMeters: 340,
    temperatureC: 9.1,
    dewPointC: 8.3,
    humidityPercent: 94,
    windSpeedKmh: 7,
  },
  {
    stationCode: "GAYA",
    corridorId: "cor-grand-chord",
    visibilityMeters: 620,
    temperatureC: 10.4,
    dewPointC: 8.8,
    humidityPercent: 89,
    windSpeedKmh: 9,
  },
  {
    stationCode: "PNBE",
    corridorId: "cor-gangetic-trunk",
    visibilityMeters: 260,
    temperatureC: 9.5,
    dewPointC: 8.9,
    humidityPercent: 95,
    windSpeedKmh: 6,
  },
];

export const SEEDED_WEATHER_OBSERVATIONS: readonly WeatherObservation[] =
  RAW_WEATHER_SAMPLES.map((sample) => ({
    observationId: `wx-${sample.stationCode.toLowerCase()}-20261218`,
    stationCode: sample.stationCode,
    corridorId: sample.corridorId,
    observedAtIso: SEEDED_REFERENCE_TIME_ISO,
    temperatureC: sample.temperatureC,
    dewPointC: sample.dewPointC,
    humidityPercent: sample.humidityPercent,
    windSpeedKmh: sample.windSpeedKmh,
    fog: {
      visibilityMeters: sample.visibilityMeters,
      ...classifyFog(sample.visibilityMeters),
    },
    metadata: createSeededMetadata(`seed-wx-${sample.stationCode.toLowerCase()}`),
  }));
