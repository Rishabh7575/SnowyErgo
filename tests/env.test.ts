import { describe, expect, it } from "vitest";
import {
  buildAwsSdkClientConfig,
  getSafeAwsConfigStatus,
} from "@/lib/aws/config";
import { parseServerEnv } from "@/lib/aws/env";
import { ConfigurationError } from "@/lib/utils/errors";

describe("server environment validation", () => {
  it("applies safe defaults when optional variables are omitted", () => {
    const env = parseServerEnv({});

    expect(env.FOGROUTE_DATA_MODE).toBe("local");
    expect(env.AWS_REGION).toBe("ap-south-1");
    expect(env.DYNAMODB_TABLE_JOURNEYS).toBe("FogRoute_Journeys");
    expect(env.EVENTBRIDGE_BUS_NAME).toBe("fogroute-events");
    expect(env.AWS_ACCESS_KEY_ID).toBeUndefined();
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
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
      AWS_REGION: "us-east-1",
      AWS_ACCESS_KEY_ID: "AKIAEXAMPLE123",
      AWS_SECRET_ACCESS_KEY: "super-secret-value",
      DYNAMODB_ENDPOINT: "http://localhost:8000",
    });

    const sdkConfig = buildAwsSdkClientConfig(env);
    expect(sdkConfig.region).toBe("us-east-1");
    expect(sdkConfig.endpoint).toBe("http://localhost:8000");
    expect(sdkConfig.credentials?.accessKeyId).toBe("AKIAEXAMPLE123");

    const status = getSafeAwsConfigStatus(env);
    expect(status.hasExplicitCredentials).toBe(true);
    expect(status.hasCustomDynamoEndpoint).toBe(true);
    expect(JSON.stringify(status)).not.toContain("super-secret-value");
    expect(JSON.stringify(status)).not.toContain("AKIAEXAMPLE123");
  });
});
