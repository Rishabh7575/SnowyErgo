import { describe, expect, it } from "vitest";
import {
  buildAwsSdkClientConfig,
  getSafeAwsConfigStatus,
} from "@/lib/aws/config";
import { parseServerEnv } from "@/lib/aws/env";
import { ConfigurationError } from "@/lib/utils/errors";

describe("server environment validation", () => {
  it("applies infra-aligned defaults in local mode without hardcoding a region", () => {
    const env = parseServerEnv({});

    expect(env.FOGROUTE_DATA_MODE).toBe("local");
    expect(env.AWS_REGION).toBeUndefined();
    expect(env.DYNAMODB_TABLE_JOURNEYS).toBe("FogRouteJourneys");
    expect(env.DYNAMODB_TABLE_TELEMETRY).toBe("FogRouteTelemetry");
    expect(env.DYNAMODB_TABLE_NOTIFICATIONS).toBe("FogRouteNotifications");
    expect(env.EVENTBRIDGE_BUS_NAME).toBe("FogRouteEventBus");
    expect(env.AWS_ACCESS_KEY_ID).toBeUndefined();
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
  });

  it("requires AWS_REGION (or AWS_DEFAULT_REGION) when FOGROUTE_DATA_MODE=aws", () => {
    expect(() =>
      parseServerEnv({
        FOGROUTE_DATA_MODE: "aws",
      }),
    ).toThrow(ConfigurationError);

    const viaDefault = parseServerEnv({
      FOGROUTE_DATA_MODE: "aws",
      AWS_DEFAULT_REGION: "eu-north-1",
    });
    expect(viaDefault.AWS_REGION).toBe("eu-north-1");
  });

  it("rejects partial AWS credentials", () => {
    expect(() =>
      parseServerEnv({
        AWS_ACCESS_KEY_ID: "AKIAEXAMPLE123",
      }),
    ).toThrow(ConfigurationError);
  });

  it("rejects invalid DYNAMODB_ENDPOINT URLs", () => {
    expect(() =>
      parseServerEnv({
        DYNAMODB_ENDPOINT: "not-a-valid-url",
      }),
    ).toThrow(ConfigurationError);
  });

  it("builds client config and omits secrets from safe status output", () => {
    const env = parseServerEnv({
      FOGROUTE_DATA_MODE: "aws",
      AWS_REGION: "eu-north-1",
      AWS_ACCESS_KEY_ID: "AKIAEXAMPLE123",
      AWS_SECRET_ACCESS_KEY: "super-secret-value",
      DYNAMODB_ENDPOINT: "http://localhost:8000",
    });

    const sdkConfig = buildAwsSdkClientConfig(env);
    expect(sdkConfig.region).toBe("eu-north-1");
    expect(sdkConfig.endpoint).toBe("http://localhost:8000");
    expect(sdkConfig.credentials?.accessKeyId).toBe("AKIAEXAMPLE123");

    const status = getSafeAwsConfigStatus(env);
    expect(status.region).toBe("eu-north-1");
    expect(status.hasExplicitCredentials).toBe(true);
    expect(status.hasCustomDynamoEndpoint).toBe(true);
    expect(JSON.stringify(status)).not.toContain("super-secret-value");
    expect(JSON.stringify(status)).not.toContain("AKIAEXAMPLE123");
  });

  it("rejects partial Cognito configuration and sets authConfigured accurately", () => {
    expect(() =>
      parseServerEnv({
        FOGROUTE_DATA_MODE: "aws",
        AWS_REGION: "eu-north-1",
        COGNITO_USER_POOL_ID: "eu-north-1_TestPool",
      }),
    ).toThrow(ConfigurationError);

    const withCognito = parseServerEnv({
      FOGROUTE_DATA_MODE: "aws",
      AWS_REGION: "eu-north-1",
      COGNITO_USER_POOL_ID: "eu-north-1_TestPool",
      COGNITO_CLIENT_ID: "client123",
      COGNITO_DOMAIN: "https://fogroute-test.auth.eu-north-1.amazoncognito.com/",
      COGNITO_REDIRECT_URI: "http://localhost:3000/api/auth/callback",
    });
    expect(withCognito.COGNITO_DOMAIN).toBe(
      "https://fogroute-test.auth.eu-north-1.amazoncognito.com",
    );
    expect(getSafeAwsConfigStatus(withCognito).authConfigured).toBe(true);
  });
});
