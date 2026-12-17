import { describe, expect, it } from "vitest";
import { SeededWinterRailProvider } from "@/lib/providers";
import { formatIstDateTime, formatIstTime } from "@/lib/utils/timezone";

describe("SeededWinterRailProvider and timezone utilities", () => {
  const provider = new SeededWinterRailProvider();

  it("includes all 7 Northern & Eastern India corridor stations with simulated metadata", async () => {
    const stations = await provider.listStations();
    const codes = stations.map((s) => s.code);

    expect(codes).toEqual(
      expect.arrayContaining([
        "PNBE",
        "NDLS",
        "CNB",
        "PRYJ",
        "BSB",
        "LKO",
        "GAYA",
      ]),
    );
    expect(provider.isSimulated).toBe(true);

    const trains = await provider.listTrains({
      originCode: "PNBE",
      destinationCode: "NDLS",
    });
    expect(trains.length).toBeGreaterThanOrEqual(2);
    for (const train of trains) {
      expect(train.metadata.isSimulated).toBe(true);
      expect(train.metadata.sourceType).toBe("seeded");
    }
  });

  it("formats UTC ISO timestamps into Asia/Kolkata (IST) display strings", () => {
    const formattedDateTime = formatIstDateTime("2026-12-18T01:00:00.000Z");
    const formattedTime = formatIstTime("2026-12-18T01:00:00.000Z");

    expect(formattedDateTime).toContain("06:30");
    expect(formattedDateTime).toContain("IST");
    expect(formattedTime).toBe("06:30 IST");
  });
});
