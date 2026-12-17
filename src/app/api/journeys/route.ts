import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSafeAwsConfigStatus } from "@/lib/aws/config";
import { SeededWinterRailProvider } from "@/lib/providers";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";
import { ValidationError } from "@/lib/utils/errors";

const saveJourneyContractSchema = z.object({
  itineraryId: z.string().trim().min(1),
  originCode: z.string().trim().min(2),
  destinationCode: z.string().trim().min(2),
  legs: z
    .array(
      z.object({
        trainNumber: z.string().trim().min(1),
        originCode: z.string().trim().min(2),
        destinationCode: z.string().trim().min(2),
      }),
    )
    .min(1),
});

export const GET = withApiErrorHandling(async () => {
  const awsStatus = getSafeAwsConfigStatus();
  const provider = new SeededWinterRailProvider();
  const journeys = await provider.listSampleJourneys();

  return apiSuccess(
    {
      journeys,
      persistence: {
        configured: awsStatus.dataMode === "aws",
        backend: "Amazon DynamoDB",
        tableName: awsStatus.tables.journeys,
        dataMode: awsStatus.dataMode,
      },
    },
    { dataSource: "seeded" },
  );
});

export const POST = withApiErrorHandling(async (request: NextRequest) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }

  const parsed = saveJourneyContractSchema.safeParse(body);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid journey payload",
      parsed.error.issues,
    );
  }

  const awsStatus = getSafeAwsConfigStatus();

  return NextResponse.json(
    {
      ok: false,
      error: {
        code: "PERSISTENCE_NOT_CONFIGURED",
        message:
          awsStatus.dataMode === "aws"
            ? "DynamoDB journey repository handler is not yet deployed in this build phase."
            : `AWS DynamoDB persistence is not configured yet (current mode: ${awsStatus.dataMode}). Target table: ${awsStatus.tables.journeys}.`,
        targetTable: awsStatus.tables.journeys,
        dataMode: awsStatus.dataMode,
      },
      meta: {
        generatedAt: new Date().toISOString(),
        requestId: crypto.randomUUID(),
      },
    },
    { status: 501 },
  );
});
