import "server-only";
import {
  getServerEnv,
  isCognitoConfigured,
  type ServerEnv,
} from "@/lib/aws/env";
import { ConfigurationError } from "@/lib/utils/errors";

export interface AwsSdkClientConfig {
  region?: string;
  endpoint?: string;
  credentials?: {
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
  };
}

export interface DynamoTableNames {
  journeys: string;
  telemetry: string;
  notifications: string;
  outbox: string;
  rateLimits: string;
  providerObservations: string;
  providerHealth: string;
}

export interface EventBridgeConfig {
  busName: string;
  source: string;
}

export interface SafeAwsConfigStatus {
  dataMode: ServerEnv["FOGROUTE_DATA_MODE"];
  region: string | null;
  hasExplicitCredentials: boolean;
  hasCustomDynamoEndpoint: boolean;
  authConfigured: boolean;
  tables: DynamoTableNames;
  eventBridge: EventBridgeConfig;
}

export function buildAwsSdkClientConfig(env: ServerEnv): AwsSdkClientConfig {
  if (env.FOGROUTE_DATA_MODE === "aws" && !env.AWS_REGION) {
    throw new ConfigurationError(
      "AWS_REGION must be configured when FOGROUTE_DATA_MODE=aws",
    );
  }

  const config: AwsSdkClientConfig = {
    ...(env.AWS_REGION ? { region: env.AWS_REGION } : {}),
  };

  if (env.DYNAMODB_ENDPOINT) {
    config.endpoint = env.DYNAMODB_ENDPOINT;
  }

  if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
    config.credentials = {
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      ...(env.AWS_SESSION_TOKEN
        ? { sessionToken: env.AWS_SESSION_TOKEN }
        : {}),
    };
  }

  return config;
}

export function getAwsClientConfig(): AwsSdkClientConfig {
  return buildAwsSdkClientConfig(getServerEnv());
}

export function getDynamoTableNames(
  env: ServerEnv = getServerEnv(),
): DynamoTableNames {
  return {
    journeys: env.DYNAMODB_TABLE_JOURNEYS,
    telemetry: env.DYNAMODB_TABLE_TELEMETRY,
    notifications: env.DYNAMODB_TABLE_NOTIFICATIONS,
    outbox: env.DYNAMODB_TABLE_OUTBOX,
    rateLimits: env.DYNAMODB_TABLE_RATE_LIMITS,
    providerObservations: env.DYNAMODB_TABLE_PROVIDER_OBSERVATIONS,
    providerHealth: env.DYNAMODB_TABLE_PROVIDER_HEALTH,
  };
}

export function getEventBridgeConfig(
  env: ServerEnv = getServerEnv(),
): EventBridgeConfig {
  return {
    busName: env.EVENTBRIDGE_BUS_NAME,
    source: env.EVENTBRIDGE_SOURCE,
  };
}

/**
 * Returns non-sensitive AWS configuration metadata safe for server diagnostics.
 */
export function getSafeAwsConfigStatus(
  env: ServerEnv = getServerEnv(),
): SafeAwsConfigStatus {
  return {
    dataMode: env.FOGROUTE_DATA_MODE,
    region: env.AWS_REGION ?? null,
    hasExplicitCredentials: Boolean(
      env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY,
    ),
    hasCustomDynamoEndpoint: Boolean(env.DYNAMODB_ENDPOINT),
    authConfigured: isCognitoConfigured(env),
    tables: getDynamoTableNames(env),
    eventBridge: getEventBridgeConfig(env),
  };
}
