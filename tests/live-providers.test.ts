import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { createProviderHealthGetHandler } from "@/app/api/providers/health/route";
import { parseServerEnv } from "@/lib/aws/env";
import {
  CommercialRailApiProvider,
  CrisPravahRailwayProvider,
  evaluateRuntimeReadiness,
  ImdOfficialWeatherProvider,
  mapWithConcurrency,
  ProviderHttpError,
  providerFetchJson,
} from "@/lib/providers";

function makeJsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...(headers ?? {}) },
  });
}

describe("Live Authorized Providers & Mode Isolation", () => {
  it("IMD adapter exchanges OAuth JWT, sends X-API-KEY + Bearer, and NEVER fabricates numeric visibility", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (url.includes("/api/oauth/token.php")) {
        expect(headers.get("X-API-KEY")).toBe("test-imd-key");
        return makeJsonResponse({ access_token: "jwt-abc-123", expires_in: 3600 });
      }
      expect(headers.get("Authorization")).toBe("Bearer jwt-abc-123");
      expect(headers.get("X-API-KEY")).toBe("test-imd-key");

      if (url.includes("/api/v1/current_weather")) {
        return makeJsonResponse({
          data: [
            {
              Station_Code: "42182",
              Station_Name: "New Delhi Safdarjung",
              Date: "2026-12-18",
              Time: "06:30:00",
              Temperature: 7.4,
              Dew_Point: 6.9,
              Relative_Humidity: 96,
              Weather_Description: "Dense Fog",
              // Intentionally NO numeric visibility field
            },
            {
              Station_Code: "42492",
              Station_Name: "Patna",
              Date: "2026-12-18",
              Time: "06:30:00",
              Temperature: 8.1,
              visibility_m: 120,
              Weather_Description: "Dense Fog",
            },
          ],
        });
      }
      if (url.includes("/api/v1/stationnowcast")) {
        return makeJsonResponse({
          data: [
            {
              Obj_id: "NC-01",
              Station_Code: "42182",
              Date: "2026-12-18",
              Time: "07:00:00",
              Cat10: "Moderate dust/fog band",
              color: "ORANGE",
              warning: "Dense fog expected next 3 hours",
            },
          ],
        });
      }
      if (url.includes("/api/v1/districtwarnings")) {
        return makeJsonResponse({
          data: [
            {
              id: "WRN-1",
              District: "PATNA",
              Date: "2026-12-18",
              Color: "RED",
              Warning: "Very dense fog warning",
            },
          ],
        });
      }
      return makeJsonResponse({ data: [] });
    });

    const provider = new ImdOfficialWeatherProvider({
      apiKey: "test-imd-key",
      clientId: "imd-client",
      clientSecret: "imd-secret",
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowIso: () => "2026-12-18T01:30:00.000Z",
    });

    const current = await provider.getCurrentObservations(["42182", "42492"]);
    expect(current).toHaveLength(2);
    // Safdarjung had "Dense Fog" + 96% humidity, NO numeric visibility -> must remain null!
    expect(current[0].measuredVisibilityMeters).toBeNull();
    expect(current[0].reportedFogCategory).toBe("DENSE_FOG_REPORTED");
    expect(current[0].observationKind).toBe("MEASURED");
    // Patna explicitly supplied visibility_m: 120
    expect(current[1].measuredVisibilityMeters).toBe(120);

    const nowcasts = await provider.getStationNowcasts(["42182"]);
    expect(nowcasts).toHaveLength(1);
    expect(nowcasts[0].observationKind).toBe("FORECAST");
    expect(nowcasts[0].measuredVisibilityMeters).toBeNull();
    expect(nowcasts[0].warningLevel).toBe("ORANGE");

    const warnings = await provider.getDistrictWarnings();
    expect(warnings[0].warningLevel).toBe("RED");
    expect(warnings[0].measuredVisibilityMeters).toBeNull();

    const health = await provider.getHealth("2026-12-18T01:35:00.000Z");
    expect(health.state).toBe("HEALTHY");
    expect(health.isLiveVerified).toBe(true);
  });

  it("reports NOT_CONFIGURED when IMD or CRIS credentials are missing and never claims LIVE", async () => {
    const imd = new ImdOfficialWeatherProvider({});
    const imdHealth = await imd.getHealth();
    expect(imdHealth.state).toBe("NOT_CONFIGURED");
    expect(imdHealth.isLiveVerified).toBe(false);
    expect(imdHealth.missingCredentials).toEqual([
      "IMD_API_KEY",
      "IMD_OAUTH_CLIENT_ID",
      "IMD_OAUTH_CLIENT_SECRET",
    ]);
    await expect(imd.getCurrentObservations()).rejects.toThrow(ProviderHttpError);

    const cris = new CrisPravahRailwayProvider({});
    const crisHealth = await cris.getHealth();
    expect(crisHealth.state).toBe("NOT_CONFIGURED");
    expect(crisHealth.isLiveVerified).toBe(false);
    await expect(cris.getTrainRunningStatus("12309")).rejects.toThrow(
      ProviderHttpError,
    );
  });

  it("does NOT retry HTTP 401 auth errors and DOES retry HTTP 429 with Retry-After", async () => {
    let calls401 = 0;
    const sleepMock = vi.fn(async () => {});
    await expect(
      providerFetchJson("https://example.test/auth", {
        maxRetries: 3,
        fetchImpl: (async () => {
          calls401 += 1;
          return makeJsonResponse({ error: "unauthorized" }, 401);
        }) as unknown as typeof fetch,
        sleepImpl: sleepMock,
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_AUTH_ERROR", retryable: false });
    expect(calls401).toBe(1);
    expect(sleepMock).not.toHaveBeenCalled();

    let calls429 = 0;
    const ok = await providerFetchJson("https://example.test/rate", {
      maxRetries: 2,
      fetchImpl: (async () => {
        calls429 += 1;
        if (calls429 === 1) {
          return makeJsonResponse({ error: "slow down" }, 429, {
            "Retry-After": "1",
          });
        }
        return makeJsonResponse({ ok: true }, 200);
      }) as unknown as typeof fetch,
      sleepImpl: sleepMock,
    });
    expect(ok).toEqual({ ok: true });
    expect(calls429).toBe(2);
    expect(sleepMock).toHaveBeenCalledWith(1000);
  });

  it("respects concurrency cap during batch polling", async () => {
    let active = 0;
    let peak = 0;
    const out = await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (x) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
      return x * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it("CommercialRailApiProvider tags unofficial authority and honest LAST_REPORTED_STATION precision", async () => {
    const rail = new CommercialRailApiProvider({
      baseUrl: "https://rail-partner.example.test",
      apiKey: "paid-key-123",
      fetchImpl: (async () =>
        makeJsonResponse({
          trainNumber: "12309",
          corridorId: "cor-grand-chord",
          statusCode: "MODERATE_DELAY",
          delayMinutes: 55,
          lastReportedStationCode: "PRYJ",
          nextStationCode: "CNB",
          isCancelled: false,
          isDiverted: false,
          observedAtIso: "2026-12-18T01:20:00Z",
          stops: [],
        })) as unknown as typeof fetch,
      nowIso: () => "2026-12-18T01:25:00Z",
    });

    expect(rail.getCapabilities().isOfficialAuthority).toBe(false);
    const obs = await rail.getTrainRunningStatus("12309");
    expect(obs?.positionPrecision).toBe("LAST_REPORTED_STATION");
    expect(obs?.delayClassification).toBe("PROVIDER_REPORTED");
    expect(obs?.provenance.isSimulated).toBe(false);
    expect(obs?.latitude).toBeUndefined();
  });

  it("enforces LOCAL_DEMO, AWS_STAGING, and AWS_LIVE readiness with zero secret exposure in /api/providers/health", async () => {
    const localEnv = parseServerEnv({});
    expect(evaluateRuntimeReadiness(localEnv).runtimeMode).toBe("LOCAL_DEMO");
    expect(evaluateRuntimeReadiness(localEnv).readyForLive).toBe(false);

    const awsLiveMissing = parseServerEnv({
      FOGROUTE_DATA_MODE: "aws",
      FOGROUTE_RUNTIME_MODE: "AWS_LIVE",
      AWS_REGION: "eu-north-1",
      RAILWAY_PROVIDER: "seeded",
      WEATHER_PROVIDER: "seeded",
    });
    const report = evaluateRuntimeReadiness(awsLiveMissing);
    expect(report.readyForLive).toBe(false);
    expect(report.blockers.length).toBeGreaterThanOrEqual(2);

    const awsLiveReady = parseServerEnv({
      FOGROUTE_DATA_MODE: "aws",
      FOGROUTE_RUNTIME_MODE: "AWS_LIVE",
      AWS_REGION: "eu-north-1",
      RAILWAY_PROVIDER: "commercial_rail",
      RAILWAY_API_BASE_URL: "https://rail-partner.example.test",
      RAILWAY_API_KEY: "super-secret-rail-key",
      WEATHER_PROVIDER: "imd_official",
      IMD_API_KEY: "super-secret-imd-key",
      IMD_OAUTH_CLIENT_ID: "imd-client",
      IMD_OAUTH_CLIENT_SECRET: "super-secret-imd-secret",
    });
    expect(evaluateRuntimeReadiness(awsLiveReady).readyForLive).toBe(true);

    const handler = createProviderHealthGetHandler({
      getEnv: () => awsLiveReady,
    });
    const res = await handler(
      new NextRequest("http://localhost:3000/api/providers/health"),
    );
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(text).not.toContain("super-secret-rail-key");
    expect(text).not.toContain("super-secret-imd-key");
    expect(text).not.toContain("super-secret-imd-secret");
  });
});
