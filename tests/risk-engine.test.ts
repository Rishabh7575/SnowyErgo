import { describe, expect, it } from "vitest";
import {
  evaluateConnectionRisk,
  evaluateJourneyConnections,
} from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import { ValidationError } from "@/lib/utils/errors";

describe("Connection Risk Engine", () => {
  const provider = new SeededWinterRailProvider();
  const evaluatedAtIso = "2026-12-18T01:00:00.000Z"; // 06:30 IST

  it("1. classifies sufficient transfer time as LOW risk with calibrated probability", () => {
    // 09:20 IST arrival, 10:15 IST departure -> 55m raw wait - 20m transfer = 35m effective buffer
    const result = evaluateConnectionRisk({
      connectionId: "conn-sufficient",
      incomingScheduledArrivalIso: "2026-12-18T09:05:00+05:30",
      incomingEstimatedArrivalIso: "2026-12-18T09:20:00+05:30",
      outgoingScheduledDepartureIso: "2026-12-18T10:15:00+05:30",
      requiredTransferMinutes: 20,
      arrivalUncertainty: { model: "NORMAL", stdDevMinutes: 12 },
      observedAtIso: evaluatedAtIso,
      evaluatedAtIso,
      reliability: { historicalOnTimeRate: 0.85 },
    });

    expect(result.effectiveTransferBufferMinutes).toBe(35);
    expect(result.scheduledBufferMinutes).toBe(50);
    expect(result.riskTier).toBe("LOW");
    expect(result.probabilityBasis).toBe("UNCERTAINTY_DISTRIBUTION");
    expect(result.connectionSuccessProbability).not.toBeNull();
    expect(result.connectionSuccessProbability!).toBeGreaterThan(0.99);
    expect(result.dataFreshnessStatus).toBe("FRESH");
  });

  it("2. evaluates a moderate delay into MODERATE/HIGH risk based on shrunk buffer and uncertainty", async () => {
    const journey = await provider.getJourneyById(
      "jrn-moderate-pnbe-bsb-ndls",
    );
    expect(journey).not.toBeNull();

    const risks = await evaluateJourneyConnections(journey!, provider, {
      evaluatedAtIso,
    });
    expect(risks).toHaveLength(1);

    const risk = risks[0]!;
    // FR-14223 arrives BSB est 09:50 IST; FR-22435 departs 10:15 IST -> 25m raw - 20m = 5m effective
    expect(risk.effectiveTransferBufferMinutes).toBe(5);
    expect(["MODERATE", "HIGH"]).toContain(risk.riskTier);
    expect(risk.probabilityBasis).toBe("UNCERTAINTY_DISTRIBUTION");
    expect(risk.connectionSuccessProbability).toBeGreaterThan(0.5);
    expect(risk.connectionSuccessProbability).toBeLessThan(0.8);
  });

  it("3. flags a heavily disrupted connection as CRITICAL", async () => {
    const journey = await provider.getJourneyById(
      "jrn-critical-pnbe-pryj-ndls",
    );
    expect(journey).not.toBeNull();

    const risks = await evaluateJourneyConnections(journey!, provider, {
      evaluatedAtIso,
    });
    expect(risks).toHaveLength(1);

    const risk = risks[0]!;
    expect(risk.effectiveTransferBufferMinutes).toBeLessThan(0);
    expect(risk.riskTier).toBe("CRITICAL");
    expect(risk.connectionSuccessProbability).not.toBeNull();
    expect(risk.connectionSuccessProbability!).toBeLessThan(0.05);
    expect(risk.factors.some((f) => f.code === "BUFFER_DEFICIT")).toBe(true);
  });

  it("4a. handles missing telemetry honestly without fabricating calibrated probabilities", () => {
    const result = evaluateConnectionRisk({
      connectionId: "conn-missing-telemetry",
      incomingEstimatedArrivalIso: "2026-12-18T10:00:00+05:30",
      outgoingScheduledDepartureIso: "2026-12-18T10:50:00+05:30",
      requiredTransferMinutes: 20,
      arrivalUncertainty: { model: "NORMAL", stdDevMinutes: 10 },
      missingTelemetry: true,
      evaluatedAtIso,
    });

    expect(result.dataFreshnessStatus).toBe("MISSING");
    expect(result.freshnessAgeMinutes).toBeNull();
    expect(result.probabilityBasis).toBe("HEURISTIC_SCORE_ONLY");
    expect(result.connectionSuccessProbability).toBeNull();
    expect(result.riskTier).toBe("MODERATE");
    expect(result.factors.some((f) => f.code === "TELEMETRY_MISSING")).toBe(
      true,
    );
  });

  it("4b. penalizes stale telemetry by widening uncertainty and surfacing STALE status", () => {
    const fresh = evaluateConnectionRisk({
      connectionId: "conn-fresh",
      incomingEstimatedArrivalIso: "2026-12-18T10:00:00+05:30",
      outgoingScheduledDepartureIso: "2026-12-18T10:40:00+05:30",
      requiredTransferMinutes: 20, // 20m effective buffer
      arrivalUncertainty: { model: "NORMAL", stdDevMinutes: 10 },
      observedAtIso: "2026-12-18T00:55:00.000Z", // 5m old
      evaluatedAtIso,
    });

    const stale = evaluateConnectionRisk({
      connectionId: "conn-stale",
      incomingEstimatedArrivalIso: "2026-12-18T10:00:00+05:30",
      outgoingScheduledDepartureIso: "2026-12-18T10:40:00+05:30",
      requiredTransferMinutes: 20, // 20m effective buffer
      arrivalUncertainty: { model: "NORMAL", stdDevMinutes: 10 },
      observedAtIso: "2026-12-17T23:30:00.000Z", // 90m old
      evaluatedAtIso,
    });

    expect(fresh.dataFreshnessStatus).toBe("FRESH");
    expect(stale.dataFreshnessStatus).toBe("STALE");
    expect(stale.freshnessAgeMinutes).toBe(90);
    expect(stale.connectionSuccessProbability!).toBeLessThan(
      fresh.connectionSuccessProbability!,
    );
    expect(stale.factors.some((f) => f.code === "TELEMETRY_STALE")).toBe(true);
  });

  it("5. detects insufficient transfer time even when raw arrival precedes departure", () => {
    // Arrives 10:05, departs 10:15 (10m raw wait), but station transfer needs 20m -> -10m effective buffer
    const result = evaluateConnectionRisk({
      connectionId: "conn-insufficient-transfer",
      incomingEstimatedArrivalIso: "2026-12-18T10:05:00+05:30",
      outgoingScheduledDepartureIso: "2026-12-18T10:15:00+05:30",
      requiredTransferMinutes: 20,
      observedAtIso: evaluatedAtIso,
      evaluatedAtIso,
    });

    expect(result.effectiveTransferBufferMinutes).toBe(-10);
    expect(result.probabilityBasis).toBe("HEURISTIC_SCORE_ONLY");
    expect(result.connectionSuccessProbability).toBeNull();
    expect(result.riskTier).toBe("CRITICAL");
  });

  it("8. rejects incorrect or incomplete journey and connection inputs with ValidationError", async () => {
    expect(() =>
      evaluateConnectionRisk({
        connectionId: "",
        incomingEstimatedArrivalIso: "2026-12-18T10:00:00+05:30",
        outgoingScheduledDepartureIso: "2026-12-18T10:30:00+05:30",
        requiredTransferMinutes: 20,
      }),
    ).toThrow(ValidationError);

    expect(() =>
      evaluateConnectionRisk({
        connectionId: "conn-bad-date",
        incomingEstimatedArrivalIso: "not-a-timestamp",
        outgoingScheduledDepartureIso: "2026-12-18T10:30:00+05:30",
        requiredTransferMinutes: 20,
      }),
    ).toThrow(ValidationError);

    expect(() =>
      evaluateConnectionRisk({
        connectionId: "conn-negative-transfer",
        incomingEstimatedArrivalIso: "2026-12-18T10:00:00+05:30",
        outgoingScheduledDepartureIso: "2026-12-18T10:30:00+05:30",
        requiredTransferMinutes: -5,
      }),
    ).toThrow(ValidationError);

    const brokenJourney = await provider.getJourneyById(
      "jrn-normal-gaya-ndls",
    );
    brokenJourney!.legs = [];
    await expect(
      evaluateJourneyConnections(brokenJourney!, provider),
    ).rejects.toThrow(ValidationError);
  });
});
