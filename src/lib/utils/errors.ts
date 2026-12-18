import { ZodError } from "zod";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "SESSION_EXPIRED"
  | "FORBIDDEN"
  | "AUTH_NOT_CONFIGURED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "CONFIGURATION_ERROR"
  | "PERSISTENCE_NOT_CONFIGURED"
  | "EXTERNAL_SERVICE_ERROR"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    options: {
      code?: ErrorCode;
      statusCode?: number;
      details?: unknown;
      isOperational?: boolean;
      cause?: unknown;
    } = {},
  ) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code ?? "INTERNAL_ERROR";
    this.statusCode = options.statusCode ?? 500;
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Invalid request input", details?: unknown) {
    super(message, {
      code: "VALIDATION_ERROR",
      statusCode: 400,
      details,
    });
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Requested resource was not found", details?: unknown) {
    super(message, {
      code: "NOT_FOUND",
      statusCode: 404,
      details,
    });
  }
}

export class ConfigurationError extends AppError {
  constructor(message = "Server configuration error", details?: unknown) {
    super(message, {
      code: "CONFIGURATION_ERROR",
      statusCode: 500,
      details,
    });
  }
}

export class ExternalServiceError extends AppError {
  constructor(message = "Upstream service call failed", details?: unknown) {
    super(message, {
      code: "EXTERNAL_SERVICE_ERROR",
      statusCode: 502,
      details,
    });
  }
}

export class UnauthorizedError extends AppError {
  constructor(
    message = "Authentication required",
    code:
      | "UNAUTHORIZED"
      | "SESSION_EXPIRED"
      | "AUTH_NOT_CONFIGURED" = "UNAUTHORIZED",
    details?: unknown,
  ) {
    super(message, {
      code,
      statusCode: 401,
      details,
    });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Request forbidden", details?: unknown) {
    super(message, {
      code: "FORBIDDEN",
      statusCode: 403,
      details,
    });
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource state conflict", details?: unknown) {
    super(message, {
      code: "CONFLICT",
      statusCode: 409,
      details,
    });
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = "Request payload exceeds maximum allowed size") {
    super(message, {
      code: "PAYLOAD_TOO_LARGE",
      statusCode: 413,
    });
  }
}

export class TooManyRequestsError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(
    message = "Too many requests. Please try again shortly.",
    retryAfterSeconds = 60,
  ) {
    super(message, {
      code: "RATE_LIMITED",
      statusCode: 429,
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface NormalizedError {
  code: ErrorCode;
  message: string;
  statusCode: number;
  details?: unknown;
}

export function normalizeError(error: unknown): NormalizedError {
  if (error instanceof AppError) {
    // Only ValidationError intentionally exposes structured input field issues;
    // internal Configuration/ExternalService details remain strictly in server logs.
    const exposeDetails =
      error.code === "VALIDATION_ERROR" && error.details !== undefined;
    return {
      code: error.code,
      message: error.message,
      statusCode: error.statusCode,
      ...(exposeDetails ? { details: error.details } : {}),
    };
  }

  if (error instanceof ZodError) {
    return {
      code: "VALIDATION_ERROR",
      message: "Input validation failed",
      statusCode: 400,
      details: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    };
  }

  return {
    code: "INTERNAL_ERROR",
    message: "An unexpected error occurred",
    statusCode: 500,
  };
}
