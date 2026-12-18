import { NextResponse } from "next/server";
import type { DataSourceKind } from "@/lib/types";
import {
  normalizeError,
  TooManyRequestsError,
  type ErrorCode,
} from "@/lib/utils/errors";

export interface ApiResponseMeta {
  dataSource: DataSourceKind;
  generatedAt: string;
  requestId: string;
}

export interface ApiSuccessBody<T> {
  ok: true;
  data: T;
  meta: ApiResponseMeta;
}

export interface ApiErrorBody {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
  };
  meta: {
    generatedAt: string;
    requestId: string;
  };
}

function buildMeta(
  dataSource: DataSourceKind,
  requestId?: string,
): ApiResponseMeta {
  return {
    dataSource,
    generatedAt: new Date().toISOString(),
    requestId: requestId ?? crypto.randomUUID(),
  };
}

export function apiSuccess<T>(
  data: T,
  options: {
    status?: number;
    dataSource?: DataSourceKind;
    requestId?: string;
    headers?: HeadersInit;
  } = {},
): NextResponse<ApiSuccessBody<T>> {
  return NextResponse.json(
    {
      ok: true,
      data,
      meta: buildMeta(options.dataSource ?? "simulated", options.requestId),
    },
    {
      status: options.status ?? 200,
      headers: options.headers,
    },
  );
}

export function apiError(
  error: unknown,
  options: {
    requestId?: string;
    headers?: HeadersInit;
  } = {},
): NextResponse<ApiErrorBody> {
  const normalized = normalizeError(error);
  const responseHeaders = new Headers(options.headers);
  if (error instanceof TooManyRequestsError) {
    responseHeaders.set("Retry-After", String(error.retryAfterSeconds));
  }

  return NextResponse.json(
    {
      ok: false,
      error: {
        code: normalized.code,
        message: normalized.message,
        ...(normalized.details !== undefined
          ? { details: normalized.details }
          : {}),
      },
      meta: {
        generatedAt: new Date().toISOString(),
        requestId: options.requestId ?? crypto.randomUUID(),
      },
    },
    {
      status: normalized.statusCode,
      headers: responseHeaders,
    },
  );
}

export function withApiErrorHandling<TArgs extends unknown[]>(
  handler: (...args: TArgs) => Promise<Response>,
): (...args: TArgs) => Promise<Response> {
  return async (...args: TArgs) => {
    const requestId = crypto.randomUUID();
    try {
      return await handler(...args);
    } catch (error) {
      const normalized = normalizeError(error);
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: "ERROR",
          service: "FogRouteAPI",
          requestId,
          code: normalized.code,
          statusCode: normalized.statusCode,
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorMessage:
            error instanceof Error ? error.message : "Unhandled API error",
        }),
      );
      return apiError(error, { requestId });
    }
  };
}
