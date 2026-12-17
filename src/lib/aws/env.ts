import "server-only";
import { z } from "zod";
import { ConfigurationError } from "@/lib/utils/errors";

const optionalNonEmpty = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined));

const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    FOGROUTE_DATA_MODE: z.enum(["local", "aws"]).default("local"),
    AWS_REGION: z.string().trim().min(1).default("ap-south-1"),
    AWS_ACCESS_KEY_ID: optionalNonEmpty,
    AWS_SECRET_ACCESS_KEY: optionalNonEmpty,
    AWS_SESSION_TOKEN: optionalNonEmpty,
    DYNAMODB_TABLE_JOURNEYS: z
      .string()
      .trim()
      .min(1)
      .default("FogRoute_Journeys"),
    DYNAMODB_TABLE_TELEMETRY: z
      .string()
      .trim()
      .min(1)
      .default("FogRoute_TelemetrySnapshots"),
    DYNAMODB_TABLE_NOTIFICATIONS: z
      .string()
      .trim()
      .min(1)
      .default("FogRoute_Notifications"),
    DYNAMODB_TABLE_SETTINGS: z
      .string()
      .trim()
      .min(1)
      .default("FogRoute_UserSettings"),
    DYNAMODB_ENDPOINT: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .pipe(z.string().url().optional()),
    EVENTBRIDGE_BUS_NAME: z
      .string()
      .trim()
      .min(1)
      .default("fogroute-events"),
    EVENTBRIDGE_SOURCE: z
      .string()
      .trim()
      .min(1)
      .default("fogroute.platform"),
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
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(
  rawEnv: Record<string, string | undefined>,
): ServerEnv {
  const result = serverEnvSchema.safeParse({
    NODE_ENV: rawEnv.NODE_ENV || undefined,
    FOGROUTE_DATA_MODE: rawEnv.FOGROUTE_DATA_MODE || undefined,
    AWS_REGION: rawEnv.AWS_REGION || undefined,
    AWS_ACCESS_KEY_ID: rawEnv.AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: rawEnv.AWS_SECRET_ACCESS_KEY,
    AWS_SESSION_TOKEN: rawEnv.AWS_SESSION_TOKEN,
    DYNAMODB_TABLE_JOURNEYS: rawEnv.DYNAMODB_TABLE_JOURNEYS || undefined,
    DYNAMODB_TABLE_TELEMETRY: rawEnv.DYNAMODB_TABLE_TELEMETRY || undefined,
    DYNAMODB_TABLE_NOTIFICATIONS:
      rawEnv.DYNAMODB_TABLE_NOTIFICATIONS || undefined,
    DYNAMODB_TABLE_SETTINGS: rawEnv.DYNAMODB_TABLE_SETTINGS || undefined,
    DYNAMODB_ENDPOINT: rawEnv.DYNAMODB_ENDPOINT,
    EVENTBRIDGE_BUS_NAME: rawEnv.EVENTBRIDGE_BUS_NAME || undefined,
    EVENTBRIDGE_SOURCE: rawEnv.EVENTBRIDGE_SOURCE || undefined,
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
