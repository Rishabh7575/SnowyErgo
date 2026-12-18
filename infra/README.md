# FogRoute AWS SAM Infrastructure & Amplify Hosting Guide

This directory contains the AWS Serverless Application Model (SAM) template (`infra/template.yaml`) for deploying FogRoute's event-driven backend to your own AWS account, paired with `amplify.yml` for Next.js SSR hosting on AWS Amplify.

---

## 1. Architecture Overview & Transactional Outbox Flow

```text
POST /api/journeys (Next.js SSR)
        │  [TransactWriteItems]
        ├──► DynamoDB: FogRouteJourneys (ACTIVE, trackingPublished: false)
        └──► DynamoDB: FogRouteOutbox (PENDING, outboxId: obx-tracked-<journeyId>)
                     │  DynamoDB Stream (Filter: status IN [PENDING, FAILED])
                     ▼
             [Lambda: OutboxPublisher] ──(PutEvents)──► [EventBridge: FogRouteEventBus]
                     │                                           │
                     └─ marks PUBLISHED / FAILED (+DLQ)          │
                                                                 ▼
EventBridge Schedule (rate(15m)) ──► [ScheduledJourneyMonitor] ──(TrainDisruptionDetected)──► EventBridge
        │  (also sweeps stale PENDING/FAILED outbox >60s)                                        │
        ▼                                                                                         ▼
DynamoDB: FogRouteTelemetry (TTL 7d)                                          [Lambda: DisruptionProcessor]
                                                                                     │  [TransactWriteItems]
                                                                                     ├──► FogRouteProcessedEvents (dedup, 14d TTL)
                                                                                     ├──► FogRouteJourneys (updated risk + epoch)
                                                                                     └──► FogRouteOutbox (if material transition)
                                                                                                   │ (ConnectionRiskUpdated)
                                                                                                   ▼
                                                                             [Lambda: ConnectionRiskEvaluator]
                                                                                     ├──► FogRouteProcessedEvents (JourneyTracked dedup)
                                                                                     ├──► FogRouteNotifications (PENDING -> SENT / FAILED)
                                                                                     └──► Amazon SNS: FogRouteAlertsTopic (At-Least-Once Email)
```

### Consistency, Idempotency & Recovery Guarantees
- **No duplicated engine logic:** All Lambda handlers import `evaluateJourneyConnections`, `recommendAlternativeRoutes`, and `SeededWinterRailProvider` directly from `src/lib/`.
- **Transactional Outbox (`FogRouteOutbox`):** `POST /api/journeys` and `DisruptionProcessor` persist domain state and outbox events atomically with `TransactWriteItems`, eliminating the DB-to-EventBridge dual-write failure window. `OutboxPublisher` consumes DynamoDB Streams (`ReportBatchItemFailures` + `LambdaAsyncFailureDLQ`) and marks outbox items `PUBLISHED` conditionally. Any stale `PENDING`/`FAILED` entries older than 60 seconds are swept by `ScheduledJourneyMonitor` via `ByStatus` GSI.
- **Consumer Idempotency (`FogRouteProcessedEvents` + Out-of-Order Guard):** Consumers atomically record `eventKey` (`ConditionExpression: attribute_not_exists(eventKey)`) inside `TransactWriteItems` or before processing. Additionally, `DisruptionProcessor` treats `delayMinutes` as a cumulative absolute delay from scheduled timetable timestamps (`scheduledArrivalIso + delayMinutes`) and skips events whose `observedAtIso` is older than the leg's recorded `observedAtIso`. Material risk transitions alone emit `ConnectionRiskUpdated`.
- **Notification Persistence & SNS At-Least-Once Semantics:** Notifications are durably persisted to `FogRouteNotifications` (`deliveryState: "PENDING"`, `attemptCount: 0`) **before** calling `sns:Publish`. Success records `deliveryState: "SENT"`, `snsMessageId`, and `lastAttemptedAtIso`; failures record `deliveryState: "FAILED"`, incremented `attemptCount`, and sanitized `lastError` before rethrowing for Lambda async retry (`MaximumRetryAttempts: 2`) -> `LambdaAsyncFailureDLQ`. Because SNS email dispatch is an external side effect without two-phase commit, a process crash strictly after `sns:Publish` succeeds and before DynamoDB records `"SENT"` can produce one duplicate email on retry (at-least-once delivery), while duplicate alerts with `"SENT"` status are suppressed.
- **DLQ Recovery Procedure:** Inspect messages in `EventBridgeDeliveryDLQ` or `LambdaAsyncFailureDLQ` via CloudWatch Alarm (`EventBridgeDeliveryDLQAlarm` / `LambdaAsyncFailureDLQAlarm` on `FogRouteOpsAlarmsTopic`), verify root cause in `/aws/lambda/<stack>-*` logs using structured correlation IDs, fix transient downstream limits, and redrive or replay the event cleanly — downstream consumers remain idempotent.
- **Operational & Cost Justification:** `FogRouteOutbox` and `FogRouteProcessedEvents` use On-Demand (`PAY_PER_REQUEST`) billing with TTL cleanup (30d and 14d), and `OutboxPublisher` uses a Stream `FilterCriteria` (`PENDING`/`FAILED` only) so `PUBLISHED` transitions incur zero extra Lambda invocations. This adds \$0 when idle and remains within AWS Free Tier (2.5M stream reads/mo, 1M Lambda requests/mo).

---

## 2. AWS Resources Defined in `infra/template.yaml`

| Service | Resource | Key Schema / Configuration |
| :--- | :--- | :--- |
| **DynamoDB** | `FogRouteJourneys` | `PK: userId`, `SK: journeyId`; GSIs `ByStatus`, `ByCorridorStatus`; On-Demand; SSE; **PITR + DeletionProtection + Retain** |
| **DynamoDB** | `FogRouteTelemetry` | `PK: trainId`, `SK: observedAt`; On-Demand; SSE; **7-day TTL (`expiresAtEpoch`) + DeletionProtection + Retain (PITR disabled: ephemeral snapshots)** |
| **DynamoDB** | `FogRouteNotifications` | `PK: userId`, `SK: notificationId`; LSI `ByCreatedAt` (`createdAtIso`); On-Demand; SSE; **30-day TTL + PITR + DeletionProtection + Retain** |
| **DynamoDB** | `FogRouteOutbox` | `PK: outboxId`; GSI `ByStatus` (`status`, `createdAtIso`); Streams (`NEW_IMAGE`); On-Demand; SSE; **30-day TTL + PITR + DeletionProtection + Retain** |
| **DynamoDB** | `FogRouteProcessedEvents` | `PK: eventKey`; On-Demand; SSE; **14-day TTL + DeletionProtection + Retain (PITR disabled: transient dedup keys)** |
| **SQS** | `EventBridgeDeliveryDLQ`, `LambdaAsyncFailureDLQ` | 14-day retention (`1209600s`), SSE-SQS encrypted dead-letter queues for delivery vs execution failures |
| **EventBridge** | `FogRouteEventBus` | Custom bus + rules for `JourneyTracked`, `TrainDisruptionDetected`, `ConnectionRiskUpdated`, plus `ScheduledMonitoringRule` |
| **Lambda** | `ScheduledJourneyMonitor`, `DisruptionProcessor`, `ConnectionRiskEvaluator`, `OutboxPublisher` | Node.js 22 (`esbuild`), 256 MB, 30s timeout, guarded `ReservedConcurrentExecutions` (`2`/`5`/`5`/`5`, `MinValue: 1`) |
| **SNS** | `FogRouteAlertsTopic`, `FogRouteOpsAlarmsTopic` | Strictly separated user journey alerts (`NotificationEmail`) vs operational CloudWatch alarms (`OperationalAlertEmail`) |
| **CloudWatch** | 4 Log Groups + 14 Operational Alarms | 7-day log retention; DLQ, Error, Throttle & sustained Duration (>=24s) alarms with `TreatMissingData: notBreaching` |
| **Cognito** | `FogRouteUserPool`, `FogRouteUserPoolClient`, `FogRouteUserPoolDomain` | Email login & verification, public OAuth 2.0 Code + PKCE client (`GenerateSecret: false`), Hosted UI domain |
| **IAM** | 4 Lambda Roles + conditional `AmplifyGen3ExecutionRole` | `AmplifyGen3ExecutionRole` (`Condition: HasAmplifyAppName`) trusts `amplifygen3.amazonaws.com` with `SourceAccount` + `ArnLike` |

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

## 7. AWS Amplify Gen 3 Hosting, Execution Role & Stack Update Sequence

- **Gen 3 Configuration (`amplify.jsonc`):** FogRoute uses `amplify.jsonc` with pinned `@aws-amplifygen3/adapter-nextjs@1.1.0` (`npx @aws-amplifygen3/adapter-nextjs build`), outputting `.amplify/` (`deployment-manifest.json`, `static/`, `compute/default/`) targeting **`NodeJs-24.x`**. (`amplify.yml` is retained only for legacy traditional Amplify Hosting fallback.)
- **Conditional Execution Role & Two-Step Provisioning Sequence:**
  1. **Initial backend deployment (no Amplify app yet):** Leave `AmplifyAppName=""` empty during the first `sam deploy`. The DynamoDB tables, Cognito User Pool, EventBridge bus, Lambda functions, SNS topics, and CloudWatch alarms deploy cleanly without needing the Amplify app yet.
  2. **Create your Amplify Gen 3 app** (note its exact `<AmplifyAppName>` and environment, e.g., `production`).
  3. **Update the SAM stack to provision `AmplifyGen3ExecutionRole`:**
     ```powershell
     sam deploy --template-file infra/template.yaml --parameter-overrides AmplifyAppName=<AmplifyAppName>
     ```
     This creates `AmplifyGen3ExecutionRole` trusting `amplifygen3.amazonaws.com` restricted with `aws:SourceAccount` and `ArnLike` on `arn:${AWS::Partition}:amplifygen3:${AWS::Region}:${AWS::AccountId}:app/${AmplifyAppName}/environment/*`, granting least-privilege permissions only to `FogRouteJourneys`, `FogRouteNotifications` (`ByCreatedAt`), `FogRouteEventBus`, and `/aws/amplifygen3/${AmplifyAppName}*` logs.
  4. **Attach the role & enable `full` permission mode manually (when ready to deploy):**
     ```powershell
     aws amplifygen3 env edit --app <AmplifyAppName> --env production --role-arn <AmplifyGen3ExecutionRoleArn>
     aws amplifygen3 update --app <AmplifyAppName> --env production --role-permissions-mode full
     ```
     *Why `full` mode?* Gen 3 defaults to `scoped` mode, which injects a session policy that strips direct DynamoDB and EventBridge SDK calls. Switching to `full` mode lets the runtime use the **least-privilege** `AmplifyGen3ExecutionRole` policy directly without granting `PowerUserAccess` or `AdministratorAccess`.

### Data Protection Strategy
- **Durable tables (`FogRouteJourneys`, `FogRouteNotifications`):** Enable `PointInTimeRecoveryEnabled: true`, `DeletionProtectionEnabled: true`, `DeletionPolicy: Retain`, and `UpdateReplacePolicy: Retain` so accidental stack deletion or corruption never wipes passenger journeys or notification records.
- **Transient telemetry table (`FogRouteTelemetry`):** Preserves `DeletionProtectionEnabled: true`, `DeletionPolicy: Retain`, and `UpdateReplacePolicy: Retain`, with 7-day TTL (`expiresAtEpoch`) and `PointInTimeRecoveryEnabled: false` because telemetry snapshots are short-lived and re-ingested every 15 minutes (eliminating continuous PITR storage costs on ephemeral data).
- **Safe Stack Deletion Note:** Because all 3 tables carry `DeletionProtectionEnabled: true` and `DeletionPolicy: Retain`, running `sam delete` leaves the DynamoDB tables protected and retained in your account until you manually disable deletion protection and remove them.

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
