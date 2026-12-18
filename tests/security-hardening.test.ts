import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { parseServerEnv } from "@/lib/aws/env";
import {
  enforceRateLimit,
  resolveTrustedClientKey,
} from "@/lib/aws/rate-limit";
import {
  ConfigurationError,
  PayloadTooLargeError,
  TooManyRequestsError,
} from "@/lib/utils/errors";
import { readJsonWithLimit } from "@/lib/utils/request-body";

describe("Security Hardening: Body Limits, Distributed Rate Limiting & OAuth Secret", () => {
  const awsEnv = parseServerEnv({
    FOGROUTE_DATA_MODE: "aws",
    AWS_REGION: "eu-north-1",
  });
  const localEnv = parseServerEnv({ FOGROUTE_DATA_MODE: "local" });

  it("extracts rightmost proxy-appended IP and ignores spoofed leading X-Forwarded-For values", () => {
    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 5.6.7.8, 203.0.113.42",
      },
    });
    expect(resolveTrustedClientKey(req)).toBe("203.0.113.42");
  });

  it("enforces DynamoDB distributed conditional rate limit in AWS mode and skips in local mode", async () => {
    const localRes = await enforceRateLimit(
      { policy: { scope: "auth-login", limit: 1, windowSeconds: 60 }, key: "ip-1" },
      { getEnv: () => localEnv },
    );
    expect(localRes.skipped).toBe(true);

    const mockDdb = {
      send: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(
          Object.assign(new Error("ConditionalCheckFailedException"), {
            name: "ConditionalCheckFailedException",
          }),
        ),
    };

    const ok = await enforceRateLimit(
      { policy: { scope: "auth-login", limit: 1, windowSeconds: 60 }, key: "ip-1" },
      { docClient: mockDdb, rateLimitsTable: "FogRouteRateLimits", getEnv: () => awsEnv },
    );
    expect(ok.allowed).toBe(true);

    await expect(
      enforceRateLimit(
        { policy: { scope: "auth-login", limit: 1, windowSeconds: 60 }, key: "ip-1" },
        { docClient: mockDdb, rateLimitsTable: "FogRouteRateLimits", getEnv: () => awsEnv },
      ),
    ).rejects.toThrow(TooManyRequestsError);
  });

  it("rejects oversized JSON request payloads by both Content-Length and actual UTF-8 byte length", async () => {
    const declaredBig = new NextRequest("http://localhost:3000/api/journeys", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "content-length": String(50_000),
      },
      body: JSON.stringify({ a: "ok" }),
    });
    await expect(readJsonWithLimit(declaredBig, 1024)).rejects.toThrow(
      PayloadTooLargeError,
    );

    const actualBig = new NextRequest("http://localhost:3000/api/journeys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: "x".repeat(2000) }),
    });
    await expect(readJsonWithLimit(actualBig, 1024)).rejects.toThrow(
      PayloadTooLargeError,
    );
  });

  it("rejects short OAUTH_COOKIE_SECRET values under 32 characters", () => {
    expect(() =>
      parseServerEnv({
        FOGROUTE_DATA_MODE: "aws",
        AWS_REGION: "eu-north-1",
        OAUTH_COOKIE_SECRET: "too-short",
      }),
    ).toThrow(ConfigurationError);
  });
});
