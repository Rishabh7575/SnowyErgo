import type { NextRequest } from "next/server";
import { getServerEnv, type ServerEnv } from "@/lib/aws/env";
import { collectProviderHealthSnapshot } from "@/lib/providers";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private, must-revalidate",
  Pragma: "no-cache",
} as const;

export interface ProviderHealthRouteDeps {
  getEnv?: () => ServerEnv;
}

/**
 * Non-sensitive diagnostics endpoint reporting runtime mode (`LOCAL_DEMO`,
 * `AWS_STAGING`, `AWS_LIVE`), readiness blockers, provider connection health,
 * observation freshness thresholds, and required missing credential NAMES
 * (never credential values).
 */
export function createProviderHealthGetHandler(
  deps: ProviderHealthRouteDeps = {},
) {
  return withApiErrorHandling(async (request: NextRequest) => {
    void request;
    const env = (deps.getEnv ?? getServerEnv)();
    const snapshot = await collectProviderHealthSnapshot(env);

    return apiSuccess(
      {
        checkedAtIso: new Date().toISOString(),
        runtimeMode: snapshot.readiness.runtimeMode,
        readyForLive: snapshot.readiness.readyForLive,
        blockers: snapshot.readiness.blockers,
        railway: snapshot.railway,
        weather: snapshot.weather,
        capabilities: snapshot.capabilities,
      },
      {
        dataSource: env.FOGROUTE_DATA_MODE === "aws" ? "hybrid" : "seeded",
        headers: PRIVATE_NO_STORE_HEADERS,
      },
    );
  });
}

export const GET = createProviderHealthGetHandler();
