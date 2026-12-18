import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  requireVerifiedSession,
  type SessionVerifier,
} from "@/lib/aws/auth";
import { rejectClientSuppliedUserIdentity } from "@/lib/aws/cognito";
import { getSafeAwsConfigStatus } from "@/lib/aws/config";
import {
  listUserJourneys,
  type DynamoDeps,
} from "@/lib/aws/dynamodb";
import { getServerEnv, type ServerEnv } from "@/lib/aws/env";
import type { PublishEventDeps } from "@/lib/aws/eventbridge";
import { trackJourneyInAws } from "@/lib/aws/journey-tracking-service";
import {
  enforceRateLimit,
  type RateLimitDeps,
} from "@/lib/aws/rate-limit";
import { SeededWinterRailProvider } from "@/lib/providers";
import type { Connection, JourneyLeg } from "@/lib/types";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";
import { ValidationError } from "@/lib/utils/errors";
import { readJsonWithLimit } from "@/lib/utils/request-body";
import { diffMinutes } from "@/lib/utils/timezone";

const listJourneysQuerySchema = z.object({
  status: z
    .enum(["ACTIVE", "COMPLETED", "DISRUPTED", "ARCHIVED"])
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().trim().min(1).optional(),
});

const createJourneyBodySchema = z
  .object({
    userId: z.never().optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
    itineraryId: z.string().trim().min(1),
    label: z.string().trim().min(1).max(180).optional(),
    originCode: z.string().trim().min(2).toUpperCase(),
    destinationCode: z.string().trim().min(2).toUpperCase(),
    corridorId: z.string().trim().min(1).optional(),
    travelDateIst: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default("2026-12-18"),
    legs: z
      .array(
        z.object({
          trainNumber: z.string().trim().min(1),
          originCode: z.string().trim().min(2).toUpperCase(),
          destinationCode: z.string().trim().min(2).toUpperCase(),
        }),
      )
      .min(1),
  })
  .superRefine((data, ctx) => {
    if (data.originCode === data.destinationCode) {
      ctx.addIssue({
        code: "custom",
        path: ["destinationCode"],
        message: "Origin and destination must be different stations.",
      });
    }
  });

export interface JourneysRouteDeps {
  getEnv?: () => ServerEnv;
  sessionVerifier?: SessionVerifier;
  dynamo?: DynamoDeps;
  eventBridge?: PublishEventDeps;
  rateLimit?: RateLimitDeps;
  provider?: SeededWinterRailProvider;
}

async function hydrateLegsAndConnections(
  input: z.output<typeof createJourneyBodySchema>,
  provider: SeededWinterRailProvider,
): Promise<{
  legs: JourneyLeg[];
  connections: Connection[];
  corridorId: string;
}> {
  const stations = await provider.listStations();
  const stationByCode = new Map(stations.map((s) => [s.code, s]));

  const legs: JourneyLeg[] = [];
  for (let i = 0; i < input.legs.length; i++) {
    const reqLeg = input.legs[i]!;
    const train = await provider.getTrainById(reqLeg.trainNumber);
    if (!train) {
      throw new ValidationError(
        `Unknown train "${reqLeg.trainNumber}" in journey legs`,
      );
    }
    const originIdx = train.stops.findIndex(
      (s) => s.stationCode === reqLeg.originCode,
    );
    const destIdx = train.stops.findIndex(
      (s) => s.stationCode === reqLeg.destinationCode,
    );
    const originStop = train.stops[originIdx];
    const destStop = train.stops[destIdx];

    if (
      originIdx === -1 ||
      destIdx === -1 ||
      originIdx >= destIdx ||
      !originStop?.scheduledDepartureIso ||
      !destStop?.scheduledArrivalIso
    ) {
      throw new ValidationError(
        `Invalid segment ${reqLeg.originCode}->${reqLeg.destinationCode} for train ${reqLeg.trainNumber}`,
      );
    }

    legs.push({
      legId: `leg-${train.trainNumber.toLowerCase()}-${i}`,
      legIndex: i,
      trainId: train.trainId,
      trainNumber: train.trainNumber,
      trainName: train.trainName,
      originCode: reqLeg.originCode,
      destinationCode: reqLeg.destinationCode,
      scheduledDepartureIso: originStop.scheduledDepartureIso,
      estimatedDepartureIso:
        originStop.estimatedDepartureIso ?? originStop.scheduledDepartureIso,
      scheduledArrivalIso: destStop.scheduledArrivalIso,
      estimatedArrivalIso:
        destStop.estimatedArrivalIso ?? destStop.scheduledArrivalIso,
      estimatedDelayMinutes:
        destStop.arrivalDelayMinutes ?? train.status.delayMinutes,
      arrivalUncertainty: train.status.uncertainty,
      corridorId: train.corridorId,
      statusCode: train.status.statusCode,
      metadata: train.metadata,
    });
  }

  const connections: Connection[] = [];
  for (let i = 0; i < legs.length - 1; i++) {
    const incoming = legs[i]!;
    const outgoing = legs[i + 1]!;
    const station = stationByCode.get(incoming.destinationCode);
    const requiredTransferMinutes = station?.defaultTransferMinutes ?? 20;

    connections.push({
      connectionId: `conn-${i + 1}-${incoming.trainNumber}-${outgoing.trainNumber}`,
      incomingLegId: incoming.legId,
      outgoingLegId: outgoing.legId,
      transferStationCode: incoming.destinationCode,
      transferWindow: {
        transferStationCode: incoming.destinationCode,
        transferStationName: station?.name ?? incoming.destinationCode,
        incomingArrivalScheduledIso: incoming.scheduledArrivalIso,
        incomingArrivalEstimatedIso: incoming.estimatedArrivalIso,
        outgoingDepartureScheduledIso: outgoing.scheduledDepartureIso,
        outgoingDepartureEstimatedIso: outgoing.estimatedDepartureIso,
        requiredTransferMinutes,
        scheduledBufferMinutes:
          Math.round(
            (diffMinutes(
              incoming.scheduledArrivalIso,
              outgoing.scheduledDepartureIso,
            ) -
              requiredTransferMinutes) *
              100,
          ) / 100,
        effectiveBufferMinutes:
          Math.round(
            (diffMinutes(
              incoming.estimatedArrivalIso,
              outgoing.scheduledDepartureIso,
            ) -
              requiredTransferMinutes) *
              100,
          ) / 100,
        platformChangeLikely: true,
      },
    });
  }

  const corridorId =
    input.corridorId ?? legs[0]?.corridorId ?? "cor-gangetic-trunk";

  return { legs, connections, corridorId };
}

export function createJourneysGetHandler(deps: JourneysRouteDeps = {}) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    const awsStatus = getSafeAwsConfigStatus(env);
    rejectClientSuppliedUserIdentity(request);

    const sp = request.nextUrl.searchParams;
    const parsedQuery = listJourneysQuerySchema.safeParse({
      status: sp.get("status") ?? undefined,
      limit: sp.get("limit") ?? undefined,
      cursor: sp.get("cursor") ?? undefined,
    });
    if (!parsedQuery.success) {
      throw new ValidationError(
        parsedQuery.error.issues[0]?.message ?? "Invalid query parameters",
        parsedQuery.error.issues,
      );
    }

    if (env.FOGROUTE_DATA_MODE === "local") {
      const provider = deps.provider ?? new SeededWinterRailProvider();
      const journeys = await provider.listSampleJourneys();

      return apiSuccess(
        {
          journeys,
          nextCursor: null,
          hasMore: false,
          persistence: {
            configured: false,
            backend: "Amazon DynamoDB",
            tableName: awsStatus.tables.journeys,
            dataMode: awsStatus.dataMode,
          },
        },
        { dataSource: "seeded" },
      );
    }

    // AWS mode: fail closed without a verified session, never fall back to seeded data
    const session = await requireVerifiedSession(
      request,
      deps.sessionVerifier,
    );

    const result = await listUserJourneys(
      {
        userId: session.userId,
        status: parsedQuery.data.status,
        limit: parsedQuery.data.limit,
        cursor: parsedQuery.data.cursor,
      },
      {
        docClient: deps.dynamo?.docClient,
        journeysTable:
          deps.dynamo?.journeysTable ?? env.DYNAMODB_TABLE_JOURNEYS,
      },
    );

    return apiSuccess(
      {
        journeys: result.items,
        nextCursor: result.nextCursor,
        hasMore: result.hasMore,
        persistence: {
          configured: true,
          backend: "Amazon DynamoDB",
          tableName: awsStatus.tables.journeys,
          dataMode: awsStatus.dataMode,
        },
      },
      { dataSource: "dynamodb" },
    );
  });
}

export function createJourneysPostHandler(deps: JourneysRouteDeps = {}) {
  return withApiErrorHandling(async (request: NextRequest) => {
    const env = (deps.getEnv ?? getServerEnv)();
    const awsStatus = getSafeAwsConfigStatus(env);
    rejectClientSuppliedUserIdentity(request);

    const body = await readJsonWithLimit(request, 32 * 1024);

    if (
      body &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      "userId" in body
    ) {
      throw new ValidationError(
        "userId must not be supplied in the request body; user identity is derived strictly from the verified server session.",
      );
    }

    const parsed = createJourneyBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid journey payload",
        parsed.error.issues,
      );
    }

    if (env.FOGROUTE_DATA_MODE === "local") {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "PERSISTENCE_NOT_CONFIGURED",
            message: `AWS DynamoDB persistence is not enabled in local mode (current mode: ${awsStatus.dataMode}). Target table: ${awsStatus.tables.journeys}.`,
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
    }

    // AWS mode: fail closed without a verified server-side session
    const session = await requireVerifiedSession(
      request,
      deps.sessionVerifier,
    );

    if (deps.rateLimit?.docClient || !deps.sessionVerifier) {
      await enforceRateLimit(
        {
          policy: { scope: "journeys-write", limit: 20, windowSeconds: 60 },
          key: session.userId,
        },
        { ...deps.rateLimit, getEnv: () => env },
      );
    }

    const provider = deps.provider ?? new SeededWinterRailProvider();
    const { legs, connections, corridorId } = await hydrateLegsAndConnections(
      parsed.data,
      provider,
    );

    const label =
      parsed.data.label ??
      `${parsed.data.originCode} to ${parsed.data.destinationCode} (${legs.map((l) => l.trainNumber).join(" -> ")})`;

    const tracked = await trackJourneyInAws(
      {
        userId: session.userId,
        idempotencyKey: parsed.data.idempotencyKey ?? parsed.data.itineraryId,
        label,
        originCode: parsed.data.originCode,
        destinationCode: parsed.data.destinationCode,
        corridorId,
        travelDateIst: parsed.data.travelDateIst,
        legs,
        connections,
      },
      {
        docClient: deps.dynamo?.docClient,
        journeysTable:
          deps.dynamo?.journeysTable ?? env.DYNAMODB_TABLE_JOURNEYS,
        outboxTable: deps.dynamo?.outboxTable ?? env.DYNAMODB_TABLE_OUTBOX,
        eventBridge: {
          client: deps.eventBridge?.client,
          busName:
            deps.eventBridge?.busName ?? env.EVENTBRIDGE_BUS_NAME,
          source: deps.eventBridge?.source ?? env.EVENTBRIDGE_SOURCE,
        },
      },
    );

    return apiSuccess(
      {
        created: tracked.created,
        journey: tracked.journey,
        eventId: tracked.eventId,
        dataMode: env.FOGROUTE_DATA_MODE,
      },
      {
        status: tracked.created ? 201 : 200,
        dataSource: "dynamodb",
      },
    );
  });
}

export const GET = createJourneysGetHandler();
export const POST = createJourneysPostHandler();
