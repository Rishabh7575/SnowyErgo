import type { NextRequest } from "next/server";
import { getServerEnv } from "@/lib/aws/env";
import {
  enforceRateLimit,
  resolveTrustedClientKey,
} from "@/lib/aws/rate-limit";
import { planJourneys } from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";
import { ValidationError } from "@/lib/utils/errors";
import { readJsonWithLimit } from "@/lib/utils/request-body";

export const POST = withApiErrorHandling(async (request: NextRequest) => {
  const env = getServerEnv();
  if (env.FOGROUTE_DATA_MODE === "aws") {
    await enforceRateLimit(
      {
        policy: { scope: "journeys-plan", limit: 30, windowSeconds: 60 },
        key: resolveTrustedClientKey(request),
      },
      { getEnv: () => env },
    );
  }

  const body = await readJsonWithLimit(request, 32 * 1024);

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Request body must be a JSON object");
  }

  const provider = new SeededWinterRailProvider();
  const plan = await planJourneys(body as Record<string, unknown>, provider);

  return apiSuccess(plan, {
    dataSource: "seeded",
  });
});
