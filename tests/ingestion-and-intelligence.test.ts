import { describe, expect, it, vi } from "vitest";
import { applyDisruptionToJourney } from "../aws/lambdas/disruption-processor";
import { createRailwayIngestionHandler } from "../aws/lambdas/railway-data-ingestion";
import { createWeatherIngestionHandler } from "../aws/lambdas/weather-data-ingestion";
import {
  assessCorridorTrainState,
  assessWinterFogDisruption,
} from "@/lib/engines";
import {
  CommercialRailApiProvider,
  ImdOfficialWeatherProvider,
  SeededWinterRailProvider,
} from "@/lib/providers";
import type {
  NormalizedTrainRunningObservation,
  NormalizedWeatherObservation,
  Station,
} from "@/lib/types";
import type { ScheduledEvent } from "aws-lambda";

const SAMPLE_SCHEDULED_EVENT: ScheduledEvent = {
  id: "evt-sched-100",
  version: "0",
  account: "123456789012",
  time: "2026-12-18T01:30:00Z",
  region: "eu-north-1",
  resources: [],
  source: "aws.events",
  "detail-type": "Scheduled Event",
  detail: {},
};

function makeNormalizedWeather(
  overrides: Partial<NormalizedWeatherObservation> = {},
): NormalizedWeatherObservation {
  return {
    observationId: "obs-w-1",
    stationId: "42182",
    observationKind: "MEASURED",
    temperatureC: 7,
    dewPointC: 6.5,
    humidityPercent: 95,
    windSpeedKmh: 4,
    rainfallMm24h: 0,
    measuredVisibilityMeters: null,
    reportedFogCategory: "DENSE_FOG_REPORTED",
    weatherDescription: "Dense fog",
    warningLevel: "ORANGE",
    warningSummary: "Dense fog advisory",
    provenance: {
      sourceProvider: "imd-official",
      sourceType: "live_api",
      observedAtIso: "2026-12-18T01:15:00Z",
      ingestedAtIso: "2026-12-18T01:20:00Z",
      locationRef: "42182",
      dataType: "current_weather",
      unit: "SI",
      quality: "HIGH",
      freshnessAgeMinutes: 5,
      observationKind: "MEASURED",
      isSimulated: false,
      isLiveVerified: true,
      schemaVersion: "1.0",
    },
    ...overrides,
  };
}

describe("AWS Ingestion Lambdas, Live-vs-Simulated Guards & Intelligence Engines", () => {
  it("railway ingestion skips cleanly when NOT_CONFIGURED and persists health state", async () => {
    const putItems: unknown[] = [];
    const docClient = {
      send: vi.fn(async (cmd: { input?: { Item?: unknown } }) => {
        if (cmd.input?.Item) putItems.push(cmd.input.Item);
        return {};
      }),
    };
    const ebClient = { send: vi.fn(async () => ({ FailedEntryCount: 0 })) };

    const handler = createRailwayIngestionHandler({
      docClient: docClient as never,
      eventBridgeClient: ebClient as never,
      observationsTable: "FogRouteProviderObservations",
      providerHealthTable: "FogRouteProviderHealth",
      processedEventsTable: "FogRouteProcessedEvents",
      journeysTable: "FogRouteJourneys",
      eventBusName: "FogRouteEventBus",
      provider: new CommercialRailApiProvider({}),
      nowIso: () => "2026-12-18T01:30:00Z",
    });

    const res = await handler(SAMPLE_SCHEDULED_EVENT);
    expect(res.status).toBe("SKIPPED_NOT_CONFIGURED");
    expect(ebClient.send).not.toHaveBeenCalled();
    expect(putItems.length).toBe(1);
    expect((putItems[0] as { state: string }).state).toBe("NOT_CONFIGURED");
  });

  it("railway ingestion suppresses duplicate state fingerprints and throws on EventBridge FailedEntryCount > 0", async () => {
    const seenKeys = new Set<string>();
    const docClient = {
      send: vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        if (cmd.constructor.name === "QueryCommand") {
          return {
            Items: [{ legs: [{ trainNumber: "12309" }] }],
          };
        }
        if (cmd.constructor.name === "PutCommand") {
          const table = cmd.input.TableName;
          const item = cmd.input.Item as Record<string, string>;
          const key =
            table === "FogRouteProviderObservations"
              ? `${item.observationKey}|${item.observedAtIso}`
              : table === "FogRouteProcessedEvents"
                ? item.eventKey
                : null;
          if (key) {
            if (seenKeys.has(key)) {
              const e = new Error("duplicate");
              e.name = "ConditionalCheckFailedException";
              throw e;
            }
            seenKeys.add(key);
          }
          return {};
        }
        return {};
      }),
    };
    const ebClient = {
      send: vi
        .fn()
        .mockResolvedValueOnce({ FailedEntryCount: 0 })
        .mockResolvedValueOnce({ FailedEntryCount: 1 }),
    };

    const mockProvider = {
      providerId: "commercial-rail-api",
      providerName: "MockPaidRail",
      domain: "RAILWAY" as const,
      isSimulated: false,
      isLiveVerified: true,
      getHealth: async () => ({
        providerId: "commercial-rail-api",
        providerName: "MockPaidRail",
        domain: "RAILWAY" as const,
        state: "HEALTHY" as const,
        availability: "AVAILABLE" as const,
        isSimulated: false,
        isLiveVerified: true,
        lastSuccessAtIso: "2026-12-18T01:25:00Z",
        lastFailureAtIso: null,
        lastErrorCode: null,
        consecutiveFailures: 0,
        staleAfterMinutes: 30,
        missingCredentials: [],
        disclaimer: "test",
      }),
      getTrainRunningStatus: vi
        .fn()
        .mockResolvedValue({
          trainId: "tr-12309",
          trainNumber: "12309",
          corridorId: "cor-grand-chord",
          statusCode: "MODERATE_DELAY",
          delayMinutes: 52,
          delayClassification: "PROVIDER_REPORTED",
          positionPrecision: "LAST_REPORTED_STATION",
          lastReportedStationCode: "PRYJ",
          isCancelled: false,
          isDiverted: false,
          eventAction: "DELAY",
          stopUpdates: [],
          provenance: {
            sourceProvider: "commercial-rail-api",
            sourceType: "live_api",
            observedAtIso: "2026-12-18T01:20:00Z",
            ingestedAtIso: "2026-12-18T01:25:00Z",
            locationRef: "PRYJ",
            dataType: "train_running_status",
            unit: "minutes",
            quality: "MEDIUM",
            freshnessAgeMinutes: 5,
            observationKind: "REPORTED",
            isSimulated: false,
            isLiveVerified: true,
            schemaVersion: "1.0",
          },
        } satisfies NormalizedTrainRunningObservation),
    };

    const handler = createRailwayIngestionHandler({
      docClient: docClient as never,
      eventBridgeClient: ebClient as never,
      observationsTable: "FogRouteProviderObservations",
      providerHealthTable: "FogRouteProviderHealth",
      processedEventsTable: "FogRouteProcessedEvents",
      journeysTable: "FogRouteJourneys",
      eventBusName: "FogRouteEventBus",
      provider: mockProvider as never,
      nowIso: () => "2026-12-18T01:30:00Z",
    });

    const first = await handler(SAMPLE_SCHEDULED_EVENT);
    expect(first.observationsStored).toBe(1);
    expect(first.eventsPublished).toBe(1);

    // Identical redelivery skipped
    const dup = await handler(SAMPLE_SCHEDULED_EVENT);
    expect(dup.observationsStored).toBe(0);
    expect(dup.duplicatesSkipped).toBe(1);
    expect(dup.eventsPublished).toBe(0);

    // New timestamp but same state bucket -> observation stored, duplicate event suppressed
    mockProvider.getTrainRunningStatus.mockResolvedValueOnce({
      ...(await mockProvider.getTrainRunningStatus()),
      delayMinutes: 54,
      provenance: {
        ...(await mockProvider.getTrainRunningStatus()).provenance,
        observedAtIso: "2026-12-18T01:35:00Z",
      },
    });
    const sameBucket = await handler(SAMPLE_SCHEDULED_EVENT);
    expect(sameBucket.observationsStored).toBe(1);
    expect(sameBucket.eventsPublished).toBe(0);

    // Escalation into new bucket with EventBridge FailedEntryCount = 1 -> throws!
    mockProvider.getTrainRunningStatus.mockResolvedValueOnce({
      ...(await mockProvider.getTrainRunningStatus()),
      delayMinutes: 85,
      provenance: {
        ...(await mockProvider.getTrainRunningStatus()).provenance,
        observedAtIso: "2026-12-18T01:50:00Z",
      },
    });
    await expect(handler(SAMPLE_SCHEDULED_EVENT)).rejects.toThrow(
      /Failed to publish 1/,
    );
  });

  it("weather ingestion skips cleanly when IMD provider is NOT_CONFIGURED", async () => {
    const docClient = { send: vi.fn(async () => ({})) };
    const handler = createWeatherIngestionHandler({
      docClient: docClient as never,
      observationsTable: "FogRouteProviderObservations",
      providerHealthTable: "FogRouteProviderHealth",
      provider: new ImdOfficialWeatherProvider({}),
      nowIso: () => "2026-12-18T01:30:00Z",
    });

    const res = await handler(SAMPLE_SCHEDULED_EVENT);
    expect(res.status).toBe("SKIPPED_NOT_CONFIGURED");
    expect(res.observationsStored).toBe(0);
  });

  it("DisruptionProcessor refuses to overwrite real provider telemetry with simulated events", async () => {
    const seeded = new SeededWinterRailProvider();
    const sampleJourneys = await seeded.listSampleJourneys();
    const liveJourney = structuredClone(sampleJourneys[0]!);
    const firstLeg = liveJourney.legs[0]!;
    firstLeg.metadata = {
      ...firstLeg.metadata,
      isSimulated: false,
      sourceType: "live_api",
      sourceId: "commercial-rail-api",
      observedAtIso: "2026-12-18T01:00:00Z",
    };

    const result = applyDisruptionToJourney(
      { ...liveJourney, corridorId: "cor-grand-chord" },
      {
        eventId: "sim-evt-1",
        trainId: firstLeg.trainId,
        trainNumber: firstLeg.trainNumber,
        corridorId: "cor-grand-chord",
        delayMinutes: 140,
        statusCode: "HEAVY_DELAY",
        observedAtIso: "2026-12-18T01:20:00Z",
        isSimulated: true,
      },
    );

    expect(result.affected).toBe(false);
    expect(result.skippedOutOfOrder).toBe(true);
  });

  it("corridor intelligence preserves LAST_REPORTED_STATION precision and propagates delays downstream only", async () => {
    const seeded = new SeededWinterRailProvider();
    const trains = await seeded.listTrains();
    const train = trains[0]!;
    const stop1 = train.stops[1]!;
    const stations = await seeded.listStations();
    const byCode = new Map<string, Station>(stations.map((s) => [s.code, s]));

    const assessment = assessCorridorTrainState(
      train,
      {
        trainId: train.trainId,
        trainNumber: train.trainNumber,
        corridorId: train.corridorId,
        statusCode: "MODERATE_DELAY",
        delayMinutes: 40,
        delayClassification: "PROVIDER_REPORTED",
        positionPrecision: "LAST_REPORTED_STATION",
        lastReportedStationCode: stop1.stationCode,
        isCancelled: false,
        isDiverted: false,
        eventAction: "DELAY",
        stopUpdates: [
          {
            stationCode: stop1.stationCode,
            arrivalDelayMinutes: 40,
          },
        ],
        provenance: {
          sourceProvider: "commercial-rail-api",
          sourceType: "live_api",
          observedAtIso: "2026-12-18T01:20:00Z",
          ingestedAtIso: "2026-12-18T01:21:00Z",
          locationRef: stop1.stationCode,
          dataType: "train_running_status",
          unit: "minutes",
          quality: "MEDIUM",
          freshnessAgeMinutes: 5,
          observationKind: "REPORTED",
          isSimulated: false,
          isLiveVerified: true,
          schemaVersion: "1.0",
        },
      },
      byCode,
      { evaluatedAtIso: "2026-12-18T01:25:00Z" },
    );

    expect(assessment.positionPrecision).toBe("LAST_REPORTED_STATION");
    expect(assessment.stops[1]!.delayClassification).toBe("PROVIDER_REPORTED");
    expect(assessment.stops[2]!.delayClassification).toBe(
      "ESTIMATED_FROM_OBSERVATIONS",
    );
    expect(assessment.explanation).toContain("exact live track position is not supplied");
  });

  it("fog intelligence separates observed, forecast, and derived risk with NO calibrated probabilities", () => {
    const assessment = assessWinterFogDisruption({
      corridorId: "cor-grand-chord",
      stationCode: "NDLS",
      observations: [makeNormalizedWeather()],
      forecasts: [
        makeNormalizedWeather({
          observationKind: "FORECAST",
          warningLevel: "RED",
          reportedFogCategory: "VERY_DENSE_FOG_REPORTED",
        }),
      ],
      evaluatedAtIso: "2026-12-18T01:30:00Z",
    });

    expect(assessment.observedConditions.hasMeasuredVisibility).toBe(false);
    expect(assessment.observedConditions.measuredVisibilityMeters).toBeNull();
    expect(assessment.forecastConditions.hasForecastOrNowcast).toBe(true);
    expect(assessment.derivedRiskEstimate.calibratedProbability).toBeNull();
    expect(assessment.derivedRiskEstimate.causalDisclaimer).toContain(
      "does not assert that weather caused",
    );

    // Missing observations -> UNKNOWN risk tier (never assumed CLEAR/LOW)
    const empty = assessWinterFogDisruption({
      corridorId: "cor-grand-chord",
      stationCode: "GAYA",
      observations: [],
      evaluatedAtIso: "2026-12-18T01:30:00Z",
    });
    expect(empty.derivedRiskEstimate.riskTier).toBe("UNKNOWN");
  });
});
