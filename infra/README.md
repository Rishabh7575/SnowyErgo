# FogRoute AWS SAM Infrastructure & Amplify Hosting Guide

This directory contains the AWS Serverless Application Model (SAM) template (`infra/template.yaml`) for deploying FogRoute's event-driven backend to your own AWS account, paired with `amplify.yml` for Next.js SSR hosting on AWS Amplify.

---

## 1. Architecture Overview

```text
EventBridge Schedule (rate(15 minutes))
        │
        ▼
[Lambda: ScheduledJourneyMonitor] ──► DynamoDB: FogRouteTelemetry (TTL 7d)
        │
        ▼ (TrainDisruptionDetected)
[EventBridge: FogRouteEventBus]
        │
        ▼
[Lambda: DisruptionProcessor] ──► Evaluates ACTIVE FogRouteJourneys (risk-engine.ts)
        │
        ▼ (ConnectionRiskUpdated)
[EventBridge: FogRouteEventBus]
        │
        ▼
[Lambda: ConnectionRiskEvaluator] ──► recovery-engine.ts + DynamoDB: FogRouteNotifications (TTL 30d)
        │
        └──► Amazon SNS: FogRouteAlertsTopic (Optional Email Alert on HIGH/CRITICAL)
```

- **No duplicated engine logic:** All three Lambda handlers import `evaluateJourneyConnections`, `recommendAlternativeRoutes`, and `SeededWinterRailProvider` directly from `src/lib/`.
- **Idempotency:** Telemetry writes and notification writes use DynamoDB `ConditionExpression` (`attribute_not_exists(...)`) so EventBridge retries never create duplicate alerts.

---

## 2. AWS Resources Defined in `infra/template.yaml`

| Service | Resource | Key Schema / Configuration |
| :--- | :--- | :--- |
| **DynamoDB** | `FogRouteJourneys` | `PK: userId`, `SK: journeyId`; GSIs `ByStatus`, `ByCorridorStatus`; On-Demand (`PAY_PER_REQUEST`); SSE enabled |
| **DynamoDB** | `FogRouteTelemetry` | `PK: trainId`, `SK: observedAt`; On-Demand; SSE enabled; 7-day TTL (`expiresAtEpoch`) |
| **DynamoDB** | `FogRouteNotifications` | `PK: userId`, `SK: notificationId`; On-Demand; SSE enabled; 30-day TTL (`expiresAtEpoch`) |
| **EventBridge** | `FogRouteEventBus` | Custom bus + rules for `JourneyTracked`, `TrainDisruptionDetected`, `ConnectionRiskUpdated`, plus `ScheduledMonitoringRule` |
| **Lambda** | `ScheduledJourneyMonitor` | Node.js 22 (`esbuild`), 256 MB, 30s timeout |
| **Lambda** | `DisruptionProcessor` | Node.js 22 (`esbuild`), 256 MB, 30s timeout |
| **Lambda** | `ConnectionRiskEvaluator` | Node.js 22 (`esbuild`), 256 MB, 30s timeout |
| **SNS** | `FogRouteAlertsTopic` | Optional email subscription via `NotificationEmail` parameter |
| **CloudWatch** | 3 Log Groups | 7-day retention (`/aws/lambda/<stack>-*`) |
| **IAM** | 3 Lambda Roles + `AmplifySSRComputeRole` | Least-privilege policies scoped to exact table, bus, topic, and log group ARNs |

---

## 3. Region Selection (No Hardcoded Region)

`infra/template.yaml` uses CloudFormation intrinsics (`${AWS::Region}`, `${AWS::AccountId}`) and never hardcodes a region. Before deploying, verify your AWS project's assigned home region via AWS CLI:

```powershell
aws configure get region --profile fogroute
aws sts get-caller-identity --profile fogroute
```

All regional resources (DynamoDB, EventBridge, Lambda, SNS, CloudWatch) deploy consistently into the region configured for your active AWS CLI profile or passed via `--region <assigned-region>`.

---

## 4. Optional SNS Email Alerts (`NotificationEmail`)

- `NotificationEmail` defaults to `""` (empty). When empty, **no** SNS email subscription is created.
- To enable email alerts on `HIGH` / `CRITICAL` connection risks, pass `--parameter-overrides NotificationEmail=you@example.com` during `sam deploy`.
- **Important:** After deployment, AWS SNS sends a **"AWS Notification - Subscription Confirmation"** email to that address. The recipient **must click "Confirm subscription"** before alerts will be delivered.

---

## 5. Deployment Prerequisites & Commands (Run When Ready)

1. Install **AWS CLI v2** and **AWS SAM CLI** (`winget install Amazon.AWSCLI` and `winget install Amazon.SAM-CLI`), plus **esbuild** (available via `npx` or global/dev install if SAM invokes local esbuild).
2. Authenticate via AWS Builder ID / SSO (`aws configure sso`) or scoped IAM CLI profile (`aws configure --profile fogroute`).
3. Validate, build, and deploy from the repository root:

```powershell
sam validate --template-file infra/template.yaml --lint
sam build --template-file infra/template.yaml
sam deploy --guided --template-file infra/template.yaml --profile fogroute
```

---

## 6. AWS Amplify Hosting Setup (GitHub)

1. Deploy `infra/template.yaml` first and note the CloudFormation Outputs (`AmplifySSRComputeRoleArn`, `EventBusName`, table names, `DeployedRegion`).
2. Open **AWS Amplify Console** in the **same AWS region** → **Create new app** → **GitHub**.
3. Authorize GitHub through the AWS Console OAuth flow (do **not** commit GitHub personal access tokens to this repository).
4. Select repository `SnowyErgo` and branch `main`. Amplify automatically detects `amplify.yml` at the repository root and configures Next.js SSR (`WEB_COMPUTE`).
5. Under **App settings → IAM roles**, attach `AmplifySSRComputeRoleArn` as the **SSR Compute Role**.
6. Under **App settings → Environment variables**, set:
   - `FOGROUTE_DATA_MODE=aws`
   - `DYNAMODB_TABLE_JOURNEYS=FogRouteJourneys`
   - `DYNAMODB_TABLE_TELEMETRY=FogRouteTelemetry`
   - `DYNAMODB_TABLE_NOTIFICATIONS=FogRouteNotifications`
   - `EVENTBRIDGE_BUS_NAME=FogRouteEventBus`
   *(Do NOT add `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY`; Amplify SSR uses the attached `AmplifySSRComputeRole`.)*

---

## 7. Expected Costs & Cost-Control Measures

- **DynamoDB:** `PAY_PER_REQUEST` (on-demand) — \$0 when idle; covered well within AWS Free Tier (25 GB storage + 25 WCU/RCU equivalent).
- **Lambda & EventBridge:** 256 MB memory, 30s timeout, `rate(15 minutes)` schedule (~2,880 invocations/month) — well inside AWS Lambda Free Tier (1M requests/month).
- **CloudWatch Logs:** 7-day retention prevents indefinite log storage accumulation.
- **No expensive resources:** Zero NAT gateways, zero VPC endpoints, zero provisioned throughput.

---

## 8. Verification & Cleanup

**Verify provisioning:**
```powershell
aws cloudformation describe-stacks --stack-name fogroute-stack --query "Stacks[0].Outputs"
```

**Delete all SAM resources cleanly after the hackathon:**
```powershell
sam delete --stack-name fogroute-stack --profile fogroute
```
And delete the Amplify app from **AWS Amplify Console → App settings → General → Delete app**.
