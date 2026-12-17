import type { NextRequest } from "next/server";
import { planJourneys } from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";
import { ValidationError } from "@/lib/utils/errors";

export const POST = withApiErrorHandling(async (request: NextRequest) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Request body must be a JSON object");
  }

  const provider = new SeededWinterRailProvider();
  const plan = await planJourneys(body as Record<string, unknown>, provider);

  return apiSuccess(plan, {
    dataSource: "seeded",
  });
});
