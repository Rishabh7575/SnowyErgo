import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("SAM Template Regression Checks (infra/template.yaml)", () => {
  const templatePath = path.resolve(
    import.meta.dirname,
    "../infra/template.yaml",
  );
  const template = fs.readFileSync(templatePath, "utf8");

  it("defines ByCreatedAt LSI on FogRouteNotificationsTable and indexes in AmplifySSRComputeRole", () => {
    expect(template).toContain("IndexName: ByCreatedAt");
    expect(template).toContain("AttributeName: createdAtIso");
    expect(template).toContain(
      '${FogRouteNotificationsTable.Arn}/index/*',
    );
  });

  it("defines separate SQS DLQs and retry policies for EventBridge delivery and Lambda execution failures", () => {
    expect(template).toContain("EventBridgeDeliveryDLQ:");
    expect(template).toContain("EventBridgeDeliveryDLQPolicy:");
    expect(template).toContain("LambdaAsyncFailureDLQ:");
    expect(template).toContain("DeadLetterConfig:");
    expect(template).toContain("EventInvokeConfig:");
    expect(template).toContain("MaximumRetryAttempts: 2");
    expect(template).toContain("sqs:SendMessage");
  });

  it("defines public PKCE Amazon Cognito UserPool, App Client (no secret), and Domain", () => {
    expect(template).toContain("FogRouteUserPool:");
    expect(template).toContain("FogRouteUserPoolClient:");
    expect(template).toContain("FogRouteUserPoolDomain:");
    expect(template).toContain("GenerateSecret: false");
    expect(template).toContain("CognitoCallbackUrls:");
    expect(template).toContain("CognitoDomainPrefix:");
  });
});
