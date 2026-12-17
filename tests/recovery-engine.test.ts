import { describe, expect, it } from "vitest";
import { recommendAlternativeRoutes } from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import { ValidationError } from "@/lib/utils/errors";

describe("Alternative Route / Recovery Engine", () => {
  const provider = new SeededWinterRailProvider();
  const referenceIso = provider.getReferenceTimeIso(); // 2026-12-18T01:00:00.000Z (06:30 IST)

  it("6. finds, validates, and deterministically ranks multiple feasible alternative routes", async () => {
    const rec = await recommendAlternativeRoutes(
      {
        journeyId: "jrn-critical-pnbe-pryj-ndls",
        originCode: "PNBE",
        destinationCode: "NDLS",
        earliestDepartureIso: "2026-12-18T06:00:00+05:30",
        maxTransfers: 2,
        originalDurationMinutes: 840,
        originalWorstRisk: "CRITICAL",
        excludedTrainSequences: [["FR-22401", "FR-12417"]],
        evaluatedAtIso: referenceIso,
      },
      provider,
    );

    expect(rec.feasibleAlternativesFound).toBe(true);
    expect(rec.alternatives.length).toBeGreaterThanOrEqual(2);
    expect(rec.metadata.isSimulated).toBe(true);

    // Every recommended route must respect minimum transfer requirements (no negative buffers)
    for (const alt of rec.alternatives) {
      expect(alt.legs[0]?.originCode).toBe("PNBE");
      expect(alt.legs[alt.legs.length - 1]?.destinationCode).toBe("NDLS");
      for (const risk of alt.connectionRisks) {
        expect(risk.effectiveTransferBufferMinutes).toBeGreaterThanOrEqual(0);
      }
      expect(alt.whyRecommended.length).toBeGreaterThan(10);
    }

    // Verify deterministic descending score ordering
    for (let i = 1; i < rec.alternatives.length; i++) {
      expect(rec.alternatives[i - 1]!.routeScore).toBeGreaterThanOrEqual(
        rec.alternatives[i]!.routeScore,
      );
    }

    // Direct Rajdhani FR-12393 should be among top options with 0 transfers
    const direct = rec.alternatives.find((a) => a.transferCount === 0);
    expect(direct).toBeDefined();
    expect(direct!.legs[0]?.trainNumber).toBe("FR-12393");
  });

  it("7. returns feasibleAlternativesFound=false when no feasible alternative route exists", async () => {
    // Departure window late at night after all seeded departures
    const rec = await recommendAlternativeRoutes(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        earliestDepartureIso: "2026-12-18T23:30:00+05:30",
        maxTransfers: 2,
        evaluatedAtIso: referenceIso,
      },
      provider,
    );

    expect(rec.feasibleAlternativesFound).toBe(false);
    expect(rec.alternatives).toEqual([]);
    expect(rec.fallbackAdvice).toBeTruthy();
  });

  it("8. rejects invalid origin/destination or malformed recovery search parameters", async () => {
    await expect(
      recommendAlternativeRoutes(
        {
          originCode: "PNBE",
          destinationCode: "PNBE",
          earliestDepartureIso: "2026-12-18T06:00:00+05:30",
        },
        provider,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      recommendAlternativeRoutes(
        {
          originCode: "UNKNOWN",
          destinationCode: "NDLS",
          earliestDepartureIso: "2026-12-18T06:00:00+05:30",
        },
        provider,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      recommendAlternativeRoutes(
        {
          originCode: "PNBE",
          destinationCode: "NDLS",
          earliestDepartureIso: "invalid-date",
        },
        provider,
      ),
    ).rejects.toThrow(ValidationError);
  });
});
