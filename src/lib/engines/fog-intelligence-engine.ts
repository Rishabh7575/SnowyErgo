import type {
  NormalizedWeatherObservation,
  RiskTier,
} from "@/lib/types";

export interface FogIntelligenceInput {
  corridorId: string;
  stationCode: string;
  /** Latest measured/reported weather observation(s) strictly separated from forecasts. */
  observations: readonly NormalizedWeatherObservation[];
  /** Optional forecast / nowcast records (kept separate from measured evidence). */
  forecasts?: readonly NormalizedWeatherObservation[];
  /** Optional lawfully obtained historical average winter delay in minutes. */
  historicalAvgWinterDelayMinutes?: number | null;
  /** Evaluation timestamp in ISO format (converted to Asia/Kolkata hour for diurnal fog window). */
  evaluatedAtIso: string;
  staleThresholdMinutes?: number;
}

export interface FogEvidenceFactor {
  code: string;
  sourceKind: "OBSERVED" | "FORECAST" | "HISTORICAL" | "TEMPORAL";
  points: number;
  detail: string;
}

export interface FogDisruptionAssessment {
  corridorId: string;
  stationCode: string;
  evaluatedAtIso: string;
  istHour: number;
  modelType: "DETERMINISTIC_HEURISTIC_V1";
  /**
   * Explicitly separated epistemic layers so UI never mixes forecasts or
   * heuristic risk scores with measured instrument observations.
   */
  observedConditions: {
    hasMeasuredWeather: boolean;
    hasMeasuredVisibility: boolean;
    measuredVisibilityMeters: number | null;
    temperatureC: number | null;
    dewPointC: number | null;
    dewPointSpreadC: number | null;
    humidityPercent: number | null;
    reportedFogCategory: string | null;
    warningLevel: NormalizedWeatherObservation["warningLevel"];
    warningSummary: string | null;
    freshnessAgeMinutes: number | null;
    isStale: boolean;
    isSimulated: boolean;
    sourceProviders: string[];
  };
  forecastConditions: {
    hasForecastOrNowcast: boolean;
    fogCategories: string[];
    warningLevels: Array<NonNullable<NormalizedWeatherObservation["warningLevel"]>>;
    summaries: string[];
  };
  derivedRiskEstimate: {
    heuristicScore: number;
    riskTier: RiskTier | "UNKNOWN";
    /** Always null: no calibrated probability model without lawful historical dataset. */
    calibratedProbability: null;
    probabilityDisclaimer: string;
    causalDisclaimer: string;
    factors: FogEvidenceFactor[];
    modelLimitations: string[];
  };
}

const DEFAULT_STALE_MINUTES = 90;

function getIstHour(iso: string): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 0;
  // Asia/Kolkata is fixed UTC+05:30 (no DST)
  const istMs = ms + 330 * 60_000;
  return new Date(istMs).getUTCHours();
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function scoreToTier(score: number): RiskTier {
  if (score >= 70) return "CRITICAL";
  if (score >= 45) return "HIGH";
  if (score >= 22) return "MODERATE";
  return "LOW";
}

/**
 * Explainable, deterministic winter fog disruption intelligence model.
 *
 * Design principles:
 * - Separates measured observations, reported categories, forecasts, and derived risk.
 * - Never manufactures visibility meters from humidity or temperature.
 * - Never claims weather caused a specific train delay without corroborating evidence.
 * - Never publishes uncalibrated probabilities: returns `calibratedProbability: null`
 *   until a lawfully obtained historical dataset enables temporal validation.
 */
export function assessWinterFogDisruption(
  input: FogIntelligenceInput,
): FogDisruptionAssessment {
  const staleThreshold = input.staleThresholdMinutes ?? DEFAULT_STALE_MINUTES;
  const evaluatedAtMs = Date.parse(input.evaluatedAtIso);
  const istHour = getIstHour(input.evaluatedAtIso);

  const measuredOrReported = input.observations.filter(
    (o) =>
      o.observationKind === "MEASURED" ||
      o.observationKind === "REPORTED" ||
      o.observationKind === "SIMULATED",
  );
  const implicitForecasts = input.observations.filter(
    (o) => o.observationKind === "FORECAST",
  );
  const allForecasts = [...(input.forecasts ?? []), ...implicitForecasts];

  // Pick freshest observation per metric without blending stale records as fresh
  const sortedObs = [...measuredOrReported].sort(
    (a, b) =>
      Date.parse(b.provenance.observedAtIso) -
      Date.parse(a.provenance.observedAtIso),
  );

  const latest = sortedObs[0] ?? null;
  const freshnessAgeMinutes =
    latest && !Number.isNaN(evaluatedAtMs)
      ? Math.max(
          0,
          Math.round(
            (evaluatedAtMs - Date.parse(latest.provenance.observedAtIso)) /
              60_000,
          ),
        )
      : null;
  const isStale =
    freshnessAgeMinutes !== null && freshnessAgeMinutes > staleThreshold;

  const measuredVisibilityMeters =
    sortedObs.find((o) => o.measuredVisibilityMeters !== null)
      ?.measuredVisibilityMeters ?? null;
  const temperatureC =
    sortedObs.find((o) => o.temperatureC !== null)?.temperatureC ?? null;
  const dewPointC =
    sortedObs.find((o) => o.dewPointC !== null)?.dewPointC ?? null;
  const dewPointSpreadC =
    temperatureC !== null && dewPointC !== null
      ? Math.round((temperatureC - dewPointC) * 10) / 10
      : null;
  const humidityPercent =
    sortedObs.find((o) => o.humidityPercent !== null)?.humidityPercent ?? null;
  const reportedFogCategory =
    sortedObs.find((o) => o.reportedFogCategory !== null)
      ?.reportedFogCategory ?? null;

  const warningRank: Record<string, number> = {
    NONE: 0,
    GREEN: 1,
    YELLOW: 2,
    ORANGE: 3,
    RED: 4,
  };
  let worstWarning: NormalizedWeatherObservation["warningLevel"] = null;
  let warningSummary: string | null = null;
  for (const o of sortedObs) {
    if (
      o.warningLevel &&
      (worstWarning === null ||
        (warningRank[o.warningLevel] ?? 0) > (warningRank[worstWarning] ?? 0))
    ) {
      worstWarning = o.warningLevel;
      warningSummary = o.warningSummary;
    }
  }

  const forecastFogCategories = [
    ...new Set(
      allForecasts
        .map((f) => f.reportedFogCategory)
        .filter((v): v is string => Boolean(v)),
    ),
  ];
  const forecastWarnings = [
    ...new Set(
      allForecasts
        .map((f) => f.warningLevel)
        .filter(
          (v): v is NonNullable<NormalizedWeatherObservation["warningLevel"]> =>
            Boolean(v),
        ),
    ),
  ];
  const forecastSummaries = allForecasts
    .map((f) => f.warningSummary ?? f.weatherDescription)
    .filter((v): v is string => Boolean(v));

  const factors: FogEvidenceFactor[] = [];
  let score = 0;

  if (measuredVisibilityMeters !== null) {
    if (measuredVisibilityMeters < 50) {
      score += 45;
      factors.push({
        code: "MEASURED_VERY_DENSE_FOG",
        sourceKind: "OBSERVED",
        points: 45,
        detail: `Measured visibility ${measuredVisibilityMeters}m (<50m severe fog band).`,
      });
    } else if (measuredVisibilityMeters < 200) {
      score += 34;
      factors.push({
        code: "MEASURED_DENSE_FOG",
        sourceKind: "OBSERVED",
        points: 34,
        detail: `Measured visibility ${measuredVisibilityMeters}m (50–199m dense fog band).`,
      });
    } else if (measuredVisibilityMeters < 500) {
      score += 20;
      factors.push({
        code: "MEASURED_MODERATE_FOG",
        sourceKind: "OBSERVED",
        points: 20,
        detail: `Measured visibility ${measuredVisibilityMeters}m (200–499m moderate fog band).`,
      });
    } else if (measuredVisibilityMeters < 1000) {
      score += 10;
      factors.push({
        code: "MEASURED_MIST",
        sourceKind: "OBSERVED",
        points: 10,
        detail: `Measured visibility ${measuredVisibilityMeters}m (500–999m mist/shallow fog).`,
      });
    }
  } else if (reportedFogCategory) {
    const pts = reportedFogCategory.includes("VERY_DENSE")
      ? 35
      : reportedFogCategory.includes("DENSE")
        ? 26
        : reportedFogCategory.includes("MODERATE")
          ? 16
          : 10;
    score += pts;
    factors.push({
      code: "REPORTED_FOG_CATEGORY",
      sourceKind: "OBSERVED",
      points: pts,
      detail: `Reported fog category: ${reportedFogCategory} (no scalar meter visibility supplied).`,
    });
  }

  // Thermodynamic fog potential (NOT visibility measurement — weighted lower)
  if (humidityPercent !== null && humidityPercent >= 90 && dewPointSpreadC !== null && dewPointSpreadC <= 2) {
    score += 12;
    factors.push({
      code: "HIGH_HUMIDITY_SMALL_DEW_SPREAD",
      sourceKind: "OBSERVED",
      points: 12,
      detail: `Relative humidity ${humidityPercent}% and dew-point spread ${dewPointSpreadC}°C favor fog persistence (not a direct visibility measurement).`,
    });
  } else if (humidityPercent !== null && humidityPercent >= 85) {
    score += 5;
    factors.push({
      code: "ELEVATED_HUMIDITY",
      sourceKind: "OBSERVED",
      points: 5,
      detail: `Elevated relative humidity (${humidityPercent}%).`,
    });
  }

  if (worstWarning === "RED") {
    score += 22;
    factors.push({
      code: "OBSERVED_RED_WARNING",
      sourceKind: "OBSERVED",
      points: 22,
      detail: `Active RED district/station warning${warningSummary ? `: ${warningSummary}` : "."}`,
    });
  } else if (worstWarning === "ORANGE") {
    score += 14;
    factors.push({
      code: "OBSERVED_ORANGE_WARNING",
      sourceKind: "OBSERVED",
      points: 14,
      detail: `Active ORANGE district/station warning${warningSummary ? `: ${warningSummary}` : "."}`,
    });
  } else if (worstWarning === "YELLOW") {
    score += 7;
    factors.push({
      code: "OBSERVED_YELLOW_WARNING",
      sourceKind: "OBSERVED",
      points: 7,
      detail: `Active YELLOW advisory${warningSummary ? `: ${warningSummary}` : "."}`,
    });
  }

  // Forecast warnings carry smaller weight and are tagged FORECAST
  if (forecastWarnings.includes("RED") || forecastWarnings.includes("ORANGE")) {
    score += 8;
    factors.push({
      code: "FORECAST_SEVERE_ADVISORY",
      sourceKind: "FORECAST",
      points: 8,
      detail: "Forecast/nowcast includes ORANGE or RED weather warning (not yet measured).",
    });
  } else if (forecastFogCategories.length > 0) {
    score += 4;
    factors.push({
      code: "FORECAST_FOG_MENTION",
      sourceKind: "FORECAST",
      points: 4,
      detail: `Forecast/nowcast references fog category: ${forecastFogCategories.join(", ")}.`,
    });
  }

  // Diurnal North/East India winter fog peak window (23:00–09:00 IST)
  if (istHour >= 23 || istHour <= 8) {
    score += 8;
    factors.push({
      code: "DIURNAL_PEAK_FOG_WINDOW",
      sourceKind: "TEMPORAL",
      points: 8,
      detail: `Current hour (${String(istHour).padStart(2, "0")}:00 IST) falls within typical Northern/Eastern India winter radiation-fog window.`,
    });
  }

  if (
    typeof input.historicalAvgWinterDelayMinutes === "number" &&
    input.historicalAvgWinterDelayMinutes >= 30
  ) {
    const pts = input.historicalAvgWinterDelayMinutes >= 90 ? 12 : 6;
    score += pts;
    factors.push({
      code: "HISTORICAL_WINTER_DELAY_BASELINE",
      sourceKind: "HISTORICAL",
      points: pts,
      detail: `Historical baseline winter delay of ${input.historicalAvgWinterDelayMinutes}m supplied for corridor.`,
    });
  }

  const hasAnySignal = latest !== null || allForecasts.length > 0;
  const clampedScore = hasAnySignal ? clamp(Math.round(score), 0, 100) : 0;
  const riskTier: RiskTier | "UNKNOWN" =
    !hasAnySignal || (isStale && allForecasts.length === 0)
      ? "UNKNOWN"
      : scoreToTier(clampedScore);

  const modelLimitations = [
    "Deterministic transparent heuristic (not a trained ML model) because no lawfully licensed multi-season Indian Railways delay+visibility training corpus is currently attached for temporal validation.",
    "Correlation between fog indicators and train delays does not prove weather causation (delays may stem from signalling, congestion, or rolling-stock issues).",
  ];
  if (measuredVisibilityMeters === null) {
    modelLimitations.push(
      "Scalar measured visibility (meters) was unavailable from the upstream provider; humidity and dew-point spread were NOT converted into synthetic visibility.",
    );
  }
  if (isStale) {
    modelLimitations.push(
      `Latest weather observation is stale (${freshnessAgeMinutes}m old > ${staleThreshold}m threshold).`,
    );
  }

  return {
    corridorId: input.corridorId,
    stationCode: input.stationCode,
    evaluatedAtIso: input.evaluatedAtIso,
    istHour,
    modelType: "DETERMINISTIC_HEURISTIC_V1",
    observedConditions: {
      hasMeasuredWeather: sortedObs.some((o) => o.observationKind === "MEASURED"),
      hasMeasuredVisibility: measuredVisibilityMeters !== null,
      measuredVisibilityMeters,
      temperatureC,
      dewPointC,
      dewPointSpreadC,
      humidityPercent,
      reportedFogCategory,
      warningLevel: worstWarning,
      warningSummary,
      freshnessAgeMinutes,
      isStale,
      isSimulated: sortedObs.length > 0 && sortedObs.every((o) => o.provenance.isSimulated),
      sourceProviders: [...new Set(sortedObs.map((o) => o.provenance.sourceProvider))],
    },
    forecastConditions: {
      hasForecastOrNowcast: allForecasts.length > 0,
      fogCategories: forecastFogCategories,
      warningLevels: forecastWarnings,
      summaries: forecastSummaries,
    },
    derivedRiskEstimate: {
      heuristicScore: clampedScore,
      riskTier,
      calibratedProbability: null,
      probabilityDisclaimer:
        "No calibrated probability is published without temporally validated historical railway delay data.",
      causalDisclaimer:
        "Fog risk indicates environmental disruption potential only; it does not assert that weather caused any specific train delay.",
      factors,
      modelLimitations,
    },
  };
}
