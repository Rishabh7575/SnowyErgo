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
| **DynamoDB** | `FogRouteNotifications` | `PK: userId`, `SK: notificationId`; LSI `ByCreatedAt` (`createdAtIso`); On-Demand; SSE enabled; 30-day TTL (`expiresAtEpoch`) |
| **SQS** | `EventBridgeDeliveryDLQ`, `LambdaAsyncFailureDLQ` | 14-day retention (`1209600s`), SSE-SQS encrypted dead-letter queues for delivery vs execution failures |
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

## 6. AWS Amplify Hosting Setup & Compatibility Notes

- **Node.js Runtime:** `amplify.yml` pins **Node.js 22** (`nvm install 22 && nvm use 22`) before `npm ci` and `npm run build`.
- **Next.js 16.5.3 SSR Preflight Status:** The repository runs `next@16.5.3` with `cacheComponents: true` and `partialPrefetching: true` (`next.config.ts`). AWS Amplify Hosting (`WEB_COMPUTE`) officially documents Next.js 12–15 SSR adapters; **Next.js 16.5.3 SSR runtime compatibility in Amplify has not yet been verified against a live Amplify deployment**.
- **Safest Verification Path:**
  1. Deploy `infra/template.yaml` first and note Outputs (`AmplifySSRComputeRoleArn`, `EventBusName`, table names, `DeployedRegion`).
  2. Connect repository `SnowyErgo` (`main`) in **AWS Amplify Console** (same region as the SAM stack) using GitHub OAuth (never store tokens in the repo).
  3. Attach `AmplifySSRComputeRoleArn` as the **SSR Compute Role** and configure `FOGROUTE_DATA_MODE=aws` + table/bus env vars.
  4. Verify SSR routes (`/`, `/dashboard`, `/trains`, `/planner`, `/api/journeys`) in the live Amplify preview. If Amplify's SSR packager rejects Next 16 experimental flags, test removing `cacheComponents`/`partialPrefetching` in a feature branch or deploying via OpenNext / containerized SSR.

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
