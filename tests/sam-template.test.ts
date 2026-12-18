import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("SAM Template Regression Checks (infra/template.yaml)", () => {
  const templatePath = path.resolve(
    import.meta.dirname,
    "../infra/template.yaml",
  );
  const template = fs.readFileSync(templatePath, "utf8");

  it("defines ByCreatedAt LSI on FogRouteNotificationsTable with exact index ARN scoping", () => {
    expect(template).toContain("IndexName: ByCreatedAt");
    expect(template).toContain("AttributeName: createdAtIso");
    expect(template).toContain(
      "${FogRouteNotificationsTable.Arn}/index/ByCreatedAt",
    );
    expect(template).not.toContain("/index/*");
  });

  it("defines separate SQS DLQs, retry policies, and scoped EventBridge DLQ source conditions", () => {
    expect(template).toContain("EventBridgeDeliveryDLQ:");
    expect(template).toContain("EventBridgeDeliveryDLQPolicy:");
    expect(template).toContain("LambdaAsyncFailureDLQ:");
    expect(template).toContain("DeadLetterConfig:");
    expect(template).toContain("EventInvokeConfig:");
    expect(template).toContain("MaximumRetryAttempts: 2");
    expect(template).toContain("sqs:SendMessage");
  });

  it("configures conditional AmplifyGen3ExecutionRole with amplifygen3 trust, SourceAccount, and ArnLike pattern", () => {
    expect(template).toContain("AmplifyAppName:");
    expect(template).toContain("HasAmplifyAppName:");
    expect(template).toContain("AmplifyGen3ExecutionRole:");
    expect(template).toContain("Condition: HasAmplifyAppName");
    expect(template).toContain("Service: amplifygen3.amazonaws.com");
    expect(template).toContain("aws:SourceAccount: !Ref AWS::AccountId");
    expect(template).toContain("ArnLike:");
    expect(template).toContain(
      "arn:${AWS::Partition}:amplifygen3:${AWS::Region}:${AWS::AccountId}:app/${AmplifyAppName}/environment/*",
    );
    expect(template).not.toContain("AmplifySSRComputeRole:");
    expect(template).not.toContain("Service: amplify.amazonaws.com");
    expect(template).not.toContain("PowerUserAccess");
    expect(template).not.toContain("AdministratorAccess");
  });

  it("enables DynamoDB PITR, deletion protection, and Retain policies appropriately across tables", () => {
    expect(template).toContain("DeletionPolicy: Retain");
    expect(template).toContain("UpdateReplacePolicy: Retain");
    expect(template).toContain("DeletionProtectionEnabled: true");
    expect(template).toContain("PointInTimeRecoveryEnabled: true");
    expect(template).toContain("PointInTimeRecoveryEnabled: false");
  });

  it("defines separate operational SNS alarms topic, DLQ/Lambda alarms, and guarded reserved concurrency", () => {
    expect(template).toContain("FogRouteOpsAlarmsTopic:");
    expect(template).toContain("OperationalAlertEmail:");
    expect(template).toContain("EventBridgeDeliveryDLQAlarm:");
    expect(template).toContain("LambdaAsyncFailureDLQAlarm:");
    expect(template).toContain("ScheduledJourneyMonitorErrorsAlarm:");
    expect(template).toContain("DisruptionProcessorErrorsAlarm:");
    expect(template).toContain("ConnectionRiskEvaluatorErrorsAlarm:");
    expect(template).toContain("ScheduledJourneyMonitorThrottlesAlarm:");
    expect(template).toContain("DisruptionProcessorThrottlesAlarm:");
    expect(template).toContain("ConnectionRiskEvaluatorThrottlesAlarm:");
    expect(template).toContain("ScheduledJourneyMonitorDurationAlarm:");
    expect(template).toContain("DisruptionProcessorDurationAlarm:");
    expect(template).toContain("ConnectionRiskEvaluatorDurationAlarm:");
    expect(template).toContain("ReservedConcurrentExecutions:");
    expect(template).toContain("ScheduledMonitorReservedConcurrency:");
    expect(template).toContain("MinValue: 1");
  });

  it("defines public PKCE Amazon Cognito UserPool, App Client (no secret), and Domain", () => {
    expect(template).toContain("FogRouteUserPool:");
    expect(template).toContain("FogRouteUserPoolClient:");
    expect(template).toContain("FogRouteUserPoolDomain:");
    expect(template).toContain("GenerateSecret: false");
    expect(template).toContain("CognitoCallbackUrls:");
    expect(template).toContain("CognitoDomainPrefix:");
  });

  it("defines DynamoDB Streams OutboxPublisher, FogRouteOutbox, FogRouteProcessedEvents, and prevents FAILED stream retry loops", () => {
    expect(template).toContain("FogRouteOutboxTable:");
    expect(template).toContain("FogRouteProcessedEventsTable:");
    expect(template).toContain("FogRouteRateLimitsTable:");
    expect(template).toContain("OutboxPublisherFunction:");
    expect(template).toContain("OutboxStreamMapping:");
    expect(template).toContain("StreamViewType: NEW_IMAGE");
    expect(template).toContain(
      'Pattern: \'{"eventName":["INSERT"],"dynamodb":{"NewImage":{"status":{"S":["PENDING"]}}}}\'',
    );
    expect(template).toContain("AccessTokenValidity: 15");
    expect(template).toContain("OutboxPublisherErrorsAlarm:");
    expect(template).toContain("OutboxPublisherThrottlesAlarm:");
    expect(template).toContain("OutboxPublisherDurationAlarm:");
  });

  it("defines live ingestion tables, disabled-by-default schedules, IngestionDLQ, and scoped least-privilege roles", () => {
    expect(template).toContain("FogRouteProviderObservationsTable:");
    expect(template).toContain("FogRouteProviderHealthTable:");
    expect(template).toContain("IngestionDLQ:");
    expect(template).toContain("IngestionDLQAlarm:");
    expect(template).toContain("RailwayDataIngestionFunction:");
    expect(template).toContain("WeatherDataIngestionFunction:");
    expect(template).toContain("RailwayDataIngestionErrorsAlarm:");
    expect(template).toContain("WeatherDataIngestionErrorsAlarm:");
    expect(template).toContain("EnableLiveRailwayIngestion:");
    expect(template).toContain("EnableLiveWeatherIngestion:");
    expect(template).toContain(
      'State: !If [LiveRailwayIngestionEnabled, "ENABLED", "DISABLED"]',
    );
    expect(template).toContain(
      'State: !If [LiveWeatherIngestionEnabled, "ENABLED", "DISABLED"]',
    );
  });
});
