import "server-only";
import { z } from "zod";
import { ConfigurationError } from "@/lib/utils/errors";

const optionalNonEmpty = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined));

const optionalUrl = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val.replace(/\/+$/, "") : undefined))
  .pipe(z.string().url().optional());

const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    FOGROUTE_DATA_MODE: z.enum(["local", "aws"]).default("local"),
    FOGROUTE_RUNTIME_MODE: z
      .enum(["LOCAL_DEMO", "AWS_STAGING", "AWS_LIVE"])
      .optional(),
    RAILWAY_PROVIDER: z
      .enum(["seeded", "cris_pravah", "commercial_rail"])
      .default("seeded"),
    WEATHER_PROVIDER: z
      .enum(["seeded", "imd_official"])
      .default("seeded"),
    AWS_REGION: optionalNonEmpty,
    AWS_ACCESS_KEY_ID: optionalNonEmpty,
    AWS_SECRET_ACCESS_KEY: optionalNonEmpty,
    AWS_SESSION_TOKEN: optionalNonEmpty,
    DYNAMODB_TABLE_JOURNEYS: z
      .string()
      .trim()
      .min(1)
      .default("FogRouteJourneys"),
    DYNAMODB_TABLE_TELEMETRY: z
      .string()
      .trim()
      .min(1)
      .default("FogRouteTelemetry"),
    DYNAMODB_TABLE_NOTIFICATIONS: z
      .string()
      .trim()
      .min(1)
      .default("FogRouteNotifications"),
    DYNAMODB_TABLE_OUTBOX: z
      .string()
      .trim()
      .min(1)
      .default("FogRouteOutbox"),
    DYNAMODB_TABLE_RATE_LIMITS: z
      .string()
      .trim()
      .min(1)
      .default("FogRouteRateLimits"),
    DYNAMODB_TABLE_PROVIDER_OBSERVATIONS: z
      .string()
      .trim()
      .min(1)
      .default("FogRouteProviderObservations"),
    DYNAMODB_TABLE_PROVIDER_HEALTH: z
      .string()
      .trim()
      .min(1)
      .default("FogRouteProviderHealth"),
    DYNAMODB_ENDPOINT: optionalUrl,
    EVENTBRIDGE_BUS_NAME: z
      .string()
      .trim()
      .min(1)
      .default("FogRouteEventBus"),
    EVENTBRIDGE_SOURCE: z
      .string()
      .trim()
      .min(1)
      .default("fogroute.platform"),
    COGNITO_USER_POOL_ID: optionalNonEmpty,
    COGNITO_CLIENT_ID: optionalNonEmpty,
    COGNITO_DOMAIN: optionalUrl,
    COGNITO_REDIRECT_URI: optionalUrl,
    COGNITO_LOGOUT_URI: optionalUrl,
    OAUTH_COOKIE_SECRET: optionalNonEmpty,
    IMD_API_BASE_URL: optionalUrl,
    IMD_API_KEY: optionalNonEmpty,
    IMD_OAUTH_CLIENT_ID: optionalNonEmpty,
    IMD_OAUTH_CLIENT_SECRET: optionalNonEmpty,
    IMD_OAUTH_TOKEN_URL: optionalUrl,
    IMD_STATION_IDS: optionalNonEmpty,
    CRIS_PRAVAH_BASE_URL: optionalUrl,
    CRIS_PRAVAH_CLIENT_ID: optionalNonEmpty,
    CRIS_PRAVAH_CLIENT_SECRET: optionalNonEmpty,
    RAILWAY_API_BASE_URL: optionalUrl,
    RAILWAY_API_KEY: optionalNonEmpty,
    RAILWAY_AUTH_HEADER_NAME: optionalNonEmpty,
    RAILWAY_COMMERCIAL_PROVIDER_NAME: optionalNonEmpty,
    PROVIDER_REQUEST_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(30000)
      .default(8000),
    PROVIDER_MAX_RETRIES: z.coerce.number().int().min(0).max(4).default(2),
  })
  .superRefine((data, ctx) => {
    const hasKeyId = Boolean(data.AWS_ACCESS_KEY_ID);
    const hasSecretKey = Boolean(data.AWS_SECRET_ACCESS_KEY);

    if (hasKeyId !== hasSecretKey) {
      ctx.addIssue({
        code: "custom",
        path: [hasKeyId ? "AWS_SECRET_ACCESS_KEY" : "AWS_ACCESS_KEY_ID"],
        message:
          "AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must either both be set or both be omitted (for IAM role auth).",
      });
    }

    if (data.FOGROUTE_DATA_MODE === "aws" && !data.AWS_REGION) {
      ctx.addIssue({
        code: "custom",
        path: ["AWS_REGION"],
        message:
          "AWS_REGION (or AWS_DEFAULT_REGION) must be configured when FOGROUTE_DATA_MODE=aws.",
      });
    }

    if (
      (data.FOGROUTE_RUNTIME_MODE === "AWS_STAGING" ||
        data.FOGROUTE_RUNTIME_MODE === "AWS_LIVE") &&
      !data.AWS_REGION
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["AWS_REGION"],
        message:
          "AWS_REGION (or AWS_DEFAULT_REGION) must be configured for AWS_STAGING or AWS_LIVE mode.",
      });
    }

    const cognitoFields = [
      "COGNITO_USER_POOL_ID",
      "COGNITO_CLIENT_ID",
      "COGNITO_DOMAIN",
      "COGNITO_REDIRECT_URI",
    ] as const;
    const setCognitoFields = cognitoFields.filter((k) => Boolean(data[k]));
    if (
      setCognitoFields.length > 0 &&
      setCognitoFields.length < cognitoFields.length
    ) {
      for (const field of cognitoFields) {
        if (!data[field]) {
          ctx.addIssue({
            code: "custom",
            path: [field],
            message: `${field} is required when Amazon Cognito authentication is partially configured.`,
          });
        }
      }
    }

    if (data.OAUTH_COOKIE_SECRET && data.OAUTH_COOKIE_SECRET.length < 32) {
      ctx.addIssue({
        code: "custom",
        path: ["OAUTH_COOKIE_SECRET"],
        message:
          "OAUTH_COOKIE_SECRET must be at least 32 characters long for HMAC-SHA256 signing.",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function isCognitoConfigured(env: ServerEnv): boolean {
  return Boolean(
    env.COGNITO_USER_POOL_ID &&
      env.COGNITO_CLIENT_ID &&
      env.COGNITO_DOMAIN &&
      env.COGNITO_REDIRECT_URI,
  );
}

export function resolveRuntimeMode(
  env: ServerEnv,
): "LOCAL_DEMO" | "AWS_STAGING" | "AWS_LIVE" {
  if (env.FOGROUTE_RUNTIME_MODE) {
    return env.FOGROUTE_RUNTIME_MODE;
  }
  return env.FOGROUTE_DATA_MODE === "aws" ? "AWS_STAGING" : "LOCAL_DEMO";
}

export function getMissingImdCredentials(env: ServerEnv): string[] {
  const missing: string[] = [];
  if (!env.IMD_API_KEY) missing.push("IMD_API_KEY");
  if (!env.IMD_OAUTH_CLIENT_ID) missing.push("IMD_OAUTH_CLIENT_ID");
  if (!env.IMD_OAUTH_CLIENT_SECRET) missing.push("IMD_OAUTH_CLIENT_SECRET");
  return missing;
}

export function getMissingRailwayCredentials(env: ServerEnv): string[] {
  if (env.RAILWAY_PROVIDER === "cris_pravah") {
    const missing: string[] = [];
    if (!env.CRIS_PRAVAH_BASE_URL) missing.push("CRIS_PRAVAH_BASE_URL");
    if (!env.CRIS_PRAVAH_CLIENT_ID) missing.push("CRIS_PRAVAH_CLIENT_ID");
    if (!env.CRIS_PRAVAH_CLIENT_SECRET)
      missing.push("CRIS_PRAVAH_CLIENT_SECRET");
    return missing;
  }
  if (env.RAILWAY_PROVIDER === "commercial_rail") {
    const missing: string[] = [];
    if (!env.RAILWAY_API_BASE_URL) missing.push("RAILWAY_API_BASE_URL");
    if (!env.RAILWAY_API_KEY) missing.push("RAILWAY_API_KEY");
    return missing;
  }
  return [];
}

export function parseServerEnv(
  rawEnv: Record<string, string | undefined>,
): ServerEnv {
  const result = serverEnvSchema.safeParse({
    NODE_ENV: rawEnv.NODE_ENV || undefined,
    FOGROUTE_DATA_MODE: rawEnv.FOGROUTE_DATA_MODE || undefined,
    FOGROUTE_RUNTIME_MODE: rawEnv.FOGROUTE_RUNTIME_MODE || undefined,
    RAILWAY_PROVIDER: rawEnv.RAILWAY_PROVIDER || undefined,
    WEATHER_PROVIDER: rawEnv.WEATHER_PROVIDER || undefined,
    AWS_REGION: rawEnv.AWS_REGION || rawEnv.AWS_DEFAULT_REGION || undefined,
    AWS_ACCESS_KEY_ID: rawEnv.AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: rawEnv.AWS_SECRET_ACCESS_KEY,
    AWS_SESSION_TOKEN: rawEnv.AWS_SESSION_TOKEN,
    DYNAMODB_TABLE_JOURNEYS: rawEnv.DYNAMODB_TABLE_JOURNEYS || undefined,
    DYNAMODB_TABLE_TELEMETRY: rawEnv.DYNAMODB_TABLE_TELEMETRY || undefined,
    DYNAMODB_TABLE_NOTIFICATIONS:
      rawEnv.DYNAMODB_TABLE_NOTIFICATIONS || undefined,
    DYNAMODB_TABLE_OUTBOX: rawEnv.DYNAMODB_TABLE_OUTBOX || undefined,
    DYNAMODB_TABLE_RATE_LIMITS: rawEnv.DYNAMODB_TABLE_RATE_LIMITS || undefined,
    DYNAMODB_TABLE_PROVIDER_OBSERVATIONS:
      rawEnv.DYNAMODB_TABLE_PROVIDER_OBSERVATIONS || undefined,
    DYNAMODB_TABLE_PROVIDER_HEALTH:
      rawEnv.DYNAMODB_TABLE_PROVIDER_HEALTH || undefined,
    DYNAMODB_ENDPOINT: rawEnv.DYNAMODB_ENDPOINT,
    EVENTBRIDGE_BUS_NAME: rawEnv.EVENTBRIDGE_BUS_NAME || undefined,
    EVENTBRIDGE_SOURCE: rawEnv.EVENTBRIDGE_SOURCE || undefined,
    COGNITO_USER_POOL_ID: rawEnv.COGNITO_USER_POOL_ID,
    COGNITO_CLIENT_ID: rawEnv.COGNITO_CLIENT_ID,
    COGNITO_DOMAIN: rawEnv.COGNITO_DOMAIN,
    COGNITO_REDIRECT_URI: rawEnv.COGNITO_REDIRECT_URI,
    COGNITO_LOGOUT_URI: rawEnv.COGNITO_LOGOUT_URI,
    OAUTH_COOKIE_SECRET: rawEnv.OAUTH_COOKIE_SECRET,
    IMD_API_BASE_URL: rawEnv.IMD_API_BASE_URL,
    IMD_API_KEY: rawEnv.IMD_API_KEY,
    IMD_OAUTH_CLIENT_ID: rawEnv.IMD_OAUTH_CLIENT_ID,
    IMD_OAUTH_CLIENT_SECRET: rawEnv.IMD_OAUTH_CLIENT_SECRET,
    IMD_OAUTH_TOKEN_URL: rawEnv.IMD_OAUTH_TOKEN_URL,
    IMD_STATION_IDS: rawEnv.IMD_STATION_IDS,
    CRIS_PRAVAH_BASE_URL: rawEnv.CRIS_PRAVAH_BASE_URL,
    CRIS_PRAVAH_CLIENT_ID: rawEnv.CRIS_PRAVAH_CLIENT_ID,
    CRIS_PRAVAH_CLIENT_SECRET: rawEnv.CRIS_PRAVAH_CLIENT_SECRET,
    RAILWAY_API_BASE_URL: rawEnv.RAILWAY_API_BASE_URL,
    RAILWAY_API_KEY: rawEnv.RAILWAY_API_KEY,
    RAILWAY_AUTH_HEADER_NAME: rawEnv.RAILWAY_AUTH_HEADER_NAME,
    RAILWAY_COMMERCIAL_PROVIDER_NAME: rawEnv.RAILWAY_COMMERCIAL_PROVIDER_NAME,
    PROVIDER_REQUEST_TIMEOUT_MS:
      rawEnv.PROVIDER_REQUEST_TIMEOUT_MS || undefined,
    PROVIDER_MAX_RETRIES: rawEnv.PROVIDER_MAX_RETRIES || undefined,
  });

  if (!result.success) {
    throw new ConfigurationError(
      "Invalid server environment configuration",
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  return result.data;
}

export function getServerEnv(): ServerEnv {
  return parseServerEnv(process.env);
}
