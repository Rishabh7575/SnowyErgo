import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/trains/search/route";
import { SeededWinterRailProvider } from "@/lib/providers";
import {
  getTrainDetail,
  searchTrains,
} from "@/lib/services/train-search-service";
import { NotFoundError, ValidationError } from "@/lib/utils/errors";

describe("Train Search & Detail Service", () => {
  const provider = new SeededWinterRailProvider();

  it("filters by origin, destination, and sorts by delay descending", async () => {
    const res = await searchTrains(
      {
        origin: "PNBE",
        destination: "NDLS",
        sortBy: "delay",
        sortDir: "desc",
      },
      provider,
    );

    expect(res.totalCount).toBe(2);
    expect(res.trains[0]?.trainNumber).toBe("FR-22401");
    expect(res.trains[1]?.trainNumber).toBe("FR-12393");
    expect(res.trains[0]?.isSimulated).toBe(true);
  });

  it("supports text query across train number, name, and station codes", async () => {
    const res = await searchTrains({ q: "Shatabdi" }, provider);
    expect(res.totalCount).toBe(2);
    expect(
      res.trains.every((t) => t.trainName.toLowerCase().includes("shatabdi")),
    ).toBe(true);
  });

  it("rejects identical origin and destination or unknown stations", async () => {
    await expect(
      searchTrains({ origin: "PNBE", destination: "PNBE" }, provider),
    ).rejects.toThrow(ValidationError);

    await expect(
      searchTrains({ origin: "INVALID" }, provider),
    ).rejects.toThrow(ValidationError);
  });

  it("builds complete train detail timeline with PASSED, CURRENT, UPCOMING states", async () => {
    const detail = await getTrainDetail("trn-fr-22401", provider);

    expect(detail.train.trainNumber).toBe("FR-22401");
    expect(detail.stationTimeline).toHaveLength(5);
    expect(detail.stationTimeline[0]?.checkpointState).toBe("PASSED");
    expect(detail.stationTimeline[1]?.checkpointState).toBe("CURRENT"); // BSB
    expect(detail.stationTimeline[2]?.checkpointState).toBe("UPCOMING");
    expect(detail.corridorIntelligence.affectedStations.length).toBeGreaterThan(
      0,
    );
    expect(detail.operationalInsights.isSimulated).toBe(true);
  });

  it("throws NotFoundError for unknown train IDs", async () => {
    await expect(getTrainDetail("trn-unknown", provider)).rejects.toThrow(
      NotFoundError,
    );
  });

  it("serves validated responses from GET /api/trains/search", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/trains/search?origin=PNBE&destination=NDLS",
    );
    const response = await GET(req);
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.meta.dataSource).toBe("seeded");
    expect(body.data.totalCount).toBe(2);

    const badReq = new NextRequest(
      "http://localhost:3000/api/trains/search?origin=PNBE&destination=PNBE",
    );
    const badRes = await GET(badReq);
    expect(badRes.status).toBe(400);
    const badBody = await badRes.json();
    expect(badBody.ok).toBe(false);
    expect(badBody.error.code).toBe("VALIDATION_ERROR");
  });
});
