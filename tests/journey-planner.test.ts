import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST as planPost } from "@/app/api/journeys/plan/route";
import { POST as saveJourneyPost } from "@/app/api/journeys/route";
import { SEEDED_TRAINS } from "@/lib/data";
import { planJourneys } from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import { ValidationError } from "@/lib/utils/errors";

describe("Journey Planner Engine & APIs", () => {
  const provider = new SeededWinterRailProvider();

  it("discovers direct and multi-leg routes, excludes impossible transfers, and assigns justified badges", async () => {
    const res = await planJourneys(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        journeyDate: "2026-12-18",
        timePreferenceMode: "DEPART_AFTER",
        preferredTimeHm: "05:00",
        maxTransfers: 2,
        maxWaitMinutes: 360,
        preferredBufferMinutes: 20,
      },
      provider,
    );

    expect(res.itineraries.length).toBeGreaterThanOrEqual(2);
    expect(res.excludedImpossibleCount).toBeGreaterThan(0);

    // Must contain a direct 0-transfer option (FR-12393)
    const direct = res.itineraries.find((i) => i.transferCount === 0);
    expect(direct).toBeDefined();
    expect(direct!.badges).toContain("Fewest Transfers");

    // Must not contain any connection with negative effective buffer
    for (const itin of res.itineraries) {
      for (const risk of itin.connectionRisks) {
        expect(risk.effectiveTransferBufferMinutes).toBeGreaterThanOrEqual(0);
      }
    }

    // Deterministic repeatability
    const res2 = await planJourneys(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        journeyDate: "2026-12-18",
        timePreferenceMode: "DEPART_AFTER",
        preferredTimeHm: "05:00",
      },
      provider,
    );
    expect(res2.itineraries.map((i) => i.itineraryId)).toEqual(
      res.itineraries.map((i) => i.itineraryId),
    );
  });

  it("supports direct-only mode (maxTransfers = 0) and optional viaStationCode filtering", async () => {
    const directOnly = await planJourneys(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        maxTransfers: 0,
      },
      provider,
    );
    expect(directOnly.itineraries.every((i) => i.transferCount === 0)).toBe(
      true,
    );

    const viaLucknow = await planJourneys(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        viaStationCode: "LKO",
        maxTransfers: 2,
      },
      provider,
    );
    expect(viaLucknow.itineraries.length).toBeGreaterThanOrEqual(1);
    for (const itin of viaLucknow.itineraries) {
      expect(itin.stopSequenceAllLegs).toContain("LKO");
    }
  });

  it("returns zero itineraries when departure/arrival window yields no feasible paths", async () => {
    const lateDepart = await planJourneys(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        timePreferenceMode: "DEPART_AFTER",
        preferredTimeHm: "23:30",
      },
      provider,
    );
    expect(lateDepart.itineraries).toEqual([]);

    const impossibleArrive = await planJourneys(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        timePreferenceMode: "ARRIVE_BY",
        preferredTimeHm: "08:00",
      },
      provider,
    );
    expect(impossibleArrive.itineraries).toEqual([]);
  });

  it("handles missing schedules, missing telemetry, and duplicate train entries gracefully", async () => {
    const baseTrain = structuredClone(SEEDED_TRAINS[2]!); // FR-12393
    // Duplicate train entry to verify deduplication
    const duplicateTrain = structuredClone(baseTrain);
    // Train with a stop missing scheduledArrivalIso & unavailable telemetry
    const missingSchedTrain = structuredClone(SEEDED_TRAINS[5]!); // FR-14223
    missingSchedTrain.stops[1]!.scheduledArrivalIso = undefined;
    missingSchedTrain.metadata.availability = "UNAVAILABLE";

    const customProvider = new SeededWinterRailProvider({
      trains: [baseTrain, duplicateTrain, missingSchedTrain],
    });

    const res = await planJourneys(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        maxTransfers: 1,
      },
      customProvider,
    );

    const ids = res.itineraries.map((i) => i.itineraryId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(res.itineraries.length).toBe(1);
  });

  it("rejects identical origin/destination or invalid via station", async () => {
    await expect(
      planJourneys(
        {
          originCode: "PNBE",
          destinationCode: "PNBE",
        },
        provider,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      planJourneys(
        {
          originCode: "PNBE",
          destinationCode: "NDLS",
          viaStationCode: "PNBE",
        },
        provider,
      ),
    ).rejects.toThrow(ValidationError);
  });

  it("validates POST /api/journeys/plan and reports 501 persistence not configured on POST /api/journeys", async () => {
    const planReq = new NextRequest("http://localhost:3000/api/journeys/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        originCode: "PNBE",
        destinationCode: "NDLS",
        maxTransfers: 2,
      }),
    });
    const planRes = await planPost(planReq);
    expect(planRes.status).toBe(200);
    const planJson = await planRes.json();
    expect(planJson.ok).toBe(true);
    expect(planJson.data.itineraries.length).toBeGreaterThanOrEqual(1);

    const saveReq = new NextRequest("http://localhost:3000/api/journeys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        itineraryId: "itin-fr-12393",
        originCode: "PNBE",
        destinationCode: "NDLS",
        legs: [
          {
            trainNumber: "FR-12393",
            originCode: "PNBE",
            destinationCode: "NDLS",
          },
        ],
      }),
    });
    const saveRes = await saveJourneyPost(saveReq);
    expect(saveRes.status).toBe(501);
    const saveJson = await saveRes.json();
    expect(saveJson.ok).toBe(false);
    expect(saveJson.error.code).toBe("PERSISTENCE_NOT_CONFIGURED");
  });
});
