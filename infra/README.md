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
| **Cognito** | `FogRouteUserPool`, `FogRouteUserPoolClient`, `FogRouteUserPoolDomain` | Email login & verification, public OAuth 2.0 Code + PKCE client (`GenerateSecret: false`), Hosted UI domain |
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

## 6. Amazon Cognito Authentication & Callback Configuration

FogRoute uses **Amazon Cognito Hosted UI** with **OAuth 2.0 Authorization Code Grant + PKCE** (`GenerateSecret: false`) and verifies access tokens server-side with `aws-jwt-verify`.

### Required Server-Only Environment Variables
After `sam deploy`, copy these outputs into `.env.local` (or AWS Amplify SSR Environment Variables — **never prefix with `NEXT_PUBLIC_`**):

```text
COGNITO_USER_POOL_ID=<CognitoUserPoolId>
COGNITO_CLIENT_ID=<CognitoUserPoolClientId>
COGNITO_DOMAIN=<CognitoHostedUiDomain>
COGNITO_REDIRECT_URI=http://localhost:3000/api/auth/callback
COGNITO_LOGOUT_URI=http://localhost:3000/
```

### Local Sign-In Workflow
1. Ensure `COGNITO_REDIRECT_URI=http://localhost:3000/api/auth/callback` and `COGNITO_LOGOUT_URI=http://localhost:3000/` match your deployed SAM parameters (these are the template defaults).
2. Note on cookie security: Auth routes issue tokens exclusively inside `HttpOnly; Secure; SameSite=Lax` cookies (`fogroute_access_token` on `Path=/`, `fogroute_refresh_token` strictly on `Path=/api/auth`). Modern browsers (Chrome/Edge/Firefox) treat `http://localhost` as a trustworthy secure context for `Secure` cookies; use `http://localhost:3000` (not `127.0.0.1`).
3. Visit `http://localhost:3000/settings` (or click **Sign In** in the top navigation bar) to trigger `GET /api/auth/login`, sign in/register on Cognito Hosted UI, verify email, and return via `GET /api/auth/callback`.

### Adding the Production AWS Amplify Callback URL
Once AWS Amplify creates your app URL (for example `https://main.<appId>.amplifyapp.com`):
1. Update the SAM stack with both local and Amplify URLs passed in `CognitoCallbackUrls` and `CognitoLogoutUrls`:
   ```powershell
   sam deploy --template-file infra/template.yaml --parameter-overrides `
     CognitoCallbackUrls="http://localhost:3000/api/auth/callback,https://main.<appId>.amplifyapp.com/api/auth/callback" `
     CognitoLogoutUrls="http://localhost:3000/,https://main.<appId>.amplifyapp.com/"
   ```
2. In **AWS Amplify Console -> Environment variables**, set the Amplify production URL values:
   - `COGNITO_REDIRECT_URI=https://main.<appId>.amplifyapp.com/api/auth/callback`
   - `COGNITO_LOGOUT_URI=https://main.<appId>.amplifyapp.com/`
   alongside `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`, `FOGROUTE_DATA_MODE=aws`, `AWS_REGION`, table names, and `EVENTBRIDGE_BUS_NAME`.

---

## 7. AWS Amplify Gen 3 Hosting Setup & Compatibility Notes

- **Gen 3 Configuration (`amplify.jsonc`):** FogRoute uses `amplify.jsonc` with pinned `@aws-amplifygen3/adapter-nextjs@1.1.0` (`npx @aws-amplifygen3/adapter-nextjs build`), outputting `.amplify/` (`deployment-manifest.json`, `static/`, `compute/default/`) targeting the **`NodeJs-24.x`** runtime.
- **Legacy Config (`amplify.yml`):** `amplify.yml` (Node 22, `.next` artifact) is retained solely for legacy traditional Amplify Hosting compatibility and is superseded by `amplify.jsonc` on Amplify Gen 3.
- **Next.js 16.5.3 Native Adapter:** `@aws-amplifygen3/adapter-nextjs@1.1.0` natively hooks Next.js 16.2+ via `NEXT_ADAPTER_PATH` (`cacheComponents: true` and `partialPrefetching: true` compiled cleanly with zero Edge runtime routes).
- **Gen 3 IAM Access & Blocker Note:** Do not assume traditional `AmplifySSRComputeRole` automatically applies. In Gen 3, explicitly attach an IAM execution role per environment (`aws amplifygen3 env edit --env production --role-arn <AmplifySSRComputeRoleArn>`) and verify whether the environment's service principal requires `amplify.amazonaws.com` or `amplifygen3.amazonaws.com`. If custom IAM role attachment for DynamoDB/EventBridge is blocked in a Gen 3 account/region, place an Amazon API Gateway HTTP API + Cognito JWT authorizer in front of Lambda functions so SSR routes forward verified user tokens over HTTPS without direct AWS SDK IAM credentials in the SSR compute container.

---

## 8. Expected Costs & Cost-Control Measures

- **DynamoDB:** `PAY_PER_REQUEST` (on-demand) — \$0 when idle; covered well within AWS Free Tier (25 GB storage + 25 WCU/RCU equivalent).
- **Lambda & EventBridge:** 256 MB memory, 30s timeout, `rate(15 minutes)` schedule (~2,880 invocations/month) — well inside AWS Lambda Free Tier (1M requests/month).
- **CloudWatch Logs:** 7-day retention prevents indefinite log storage accumulation.
- **No expensive resources:** Zero NAT gateways, zero VPC endpoints, zero provisioned throughput.

---

## 9. Verification & Cleanup

**Verify provisioning:**
```powershell
aws cloudformation describe-stacks --stack-name fogroute-stack --query "Stacks[0].Outputs"
```

**Delete all SAM resources cleanly after the hackathon:**
```powershell
sam delete --stack-name fogroute-stack --profile fogroute
```
And delete the Amplify app from **AWS Amplify Console → App settings → General → Delete app**.
