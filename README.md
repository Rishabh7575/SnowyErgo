# FogRoute – Intelligent Winter Journey Recovery System

FogRoute is a railway journey intelligence and connection-recovery platform built with Next.js App Router, TypeScript, Tailwind CSS, Recharts, React Leaflet, and AWS Serverless services (AWS Amplify, Amazon DynamoDB, Amazon EventBridge, and AWS Lambda).

> **Note:** Phase 0 and Phase 1 establish the project foundation, domain models, curated Northern/Eastern India winter rail dataset, `TrainDataProvider` abstraction, and pure Connection Risk & Alternative Route Recovery engines. See [docs/INTELLIGENCE_ARCHITECTURE.md](docs/INTELLIGENCE_ARCHITECTURE.md) for mathematical scoring details, assumptions, and live API migration notes.

## Tech Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript (`strict: true`), Tailwind CSS, Framer Motion, Lucide React, Recharts, Leaflet / React Leaflet
- **Validation & Testing:** Zod, Vitest
- **AWS Target Architecture:** AWS Amplify (SSR hosting), Amazon DynamoDB, Amazon EventBridge, AWS Lambda (provisioned via AWS SAM in `infra/`)

## Project Structure

```text
src/
├── app/                # Next.js App Router pages & API route handlers
├── components/
│   ├── ui/             # Reusable atomic UI primitives
│   ├── layout/         # Navigation shell & layout frames
│   ├── features/       # Domain-composed module components
│   ├── charts/         # Recharts visualization wrappers
│   └── maps/           # SSR-safe dynamic Leaflet/React-Leaflet components
└── lib/
    ├── types/          # Shared TypeScript interfaces & domain models
    ├── data/           # Curated corridor, station, and winter fog datasets
    ├── engines/        # Pure business logic (risk & recovery engines)
    ├── providers/      # Telemetry & weather provider abstractions
    ├── aws/            # Server-only env validation & AWS SDK configuration
    └── utils/          # Constants, error classes, API response helpers
tests/                  # Vitest unit & contract tests
infra/                  # Prepared for AWS SAM (template.yaml)
```

## Local Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and adjust values as needed:

   ```bash
   cp .env.example .env.local
   ```

3. Run the development server:

   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start Next.js development server
- `npm run build` — Build standard Next.js production bundle (`.next/`)
- `npm run build:amplify` — Build AWS Amplify Gen 3 deployment bundle via `@aws-amplifygen3/adapter-nextjs` (`.amplify/`)
- `npm run start` — Start production server
- `npm run lint` — Run ESLint
- `npm run typecheck` — Run TypeScript compiler check (`tsc --noEmit`)
- `npm run test` — Run Vitest test suite

## AWS Amplify Gen 3 Hosting vs. Legacy Amplify Hosting

FogRoute targets **AWS Amplify Gen 3** for Next.js 16.5.3 SSR hosting while keeping the AWS SAM backend (`infra/template.yaml`) independently deployable:

| Aspect | AWS Amplify Gen 3 (Primary) | Traditional Amplify Hosting (Legacy) |
| :--- | :--- | :--- |
| **Config file** | `amplify.jsonc` | `amplify.yml` (retained only for legacy fallback) |
| **Build command** | `npx @aws-amplifygen3/adapter-nextjs build` (`1.1.0`) | `npm run build` |
| **Build artifact** | `.amplify/` (`deployment-manifest.json`, `static/`, `compute/default/`) | `.next/` |
| **Server runtime** | `NodeJs-24.x` (native Next.js 16.2+ deployment adapter) | `WEB_COMPUTE` (documented up to Next.js 12–15) |
| **IAM access** | `aws amplifygen3 env edit --env production --role-arn <arn>` | Console SSR Compute Role (`AmplifySSRComputeRole`) |

### Gen 3 Deployment Prerequisites

1. **Deploy the AWS SAM backend independently (Step 1 — before creating the Amplify Gen 3 app):**
   ```powershell
   sam build --template-file infra/template.yaml
   sam deploy --guided --template-file infra/template.yaml --profile fogroute
   ```
   Leave `AmplifyAppName` blank on the initial deploy; pass `OperationalAlertEmail` if you want CloudWatch DLQ/Lambda alarm emails.
2. **Provision & attach the least-privilege Gen 3 execution role (Step 2 — after creating the Amplify Gen 3 app):**
   - Update SAM with your Amplify Gen 3 app name (`AmplifyAppName`) so CloudFormation creates `AmplifyGen3ExecutionRole` (trusting `amplifygen3.amazonaws.com` with `aws:SourceAccount` and `ArnLike: arn:aws:amplifygen3:<region>:<account>:app/<app>/environment/*`):
     ```powershell
     sam deploy --template-file infra/template.yaml --parameter-overrides AmplifyAppName=<AmplifyAppName>
     ```
   - Attach the role to your Gen 3 environment and switch permission mode to `full` so the runtime can use the execution role's direct DynamoDB (`FogRouteJourneys`, `FogRouteNotifications/ByCreatedAt`) and EventBridge (`FogRouteEventBus`) permissions while the role itself remains least-privilege:
     ```powershell
     aws amplifygen3 env edit --app <AmplifyAppName> --env production --role-arn <AmplifyGen3ExecutionRoleArn>
     aws amplifygen3 update --app <AmplifyAppName> --env production --role-permissions-mode full
     ```
   - Never store `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` in frontend or `amplify.jsonc` env config.
3. **Configure Server-Only Environment Variables in Amplify Gen 3:**
   - `FOGROUTE_DATA_MODE=aws`
   - `AWS_REGION=<your-deployed-region>`
   - `DYNAMODB_TABLE_JOURNEYS=FogRouteJourneys`
   - `DYNAMODB_TABLE_TELEMETRY=FogRouteTelemetry`
   - `DYNAMODB_TABLE_NOTIFICATIONS=FogRouteNotifications`
   - `EVENTBRIDGE_BUS_NAME=FogRouteEventBus`
   - `EVENTBRIDGE_SOURCE=fogroute.platform`
   - `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`, `COGNITO_REDIRECT_URI`, `COGNITO_LOGOUT_URI`
4. **Register Production Cognito Callback URLs:**
   - Once Amplify assigns the production domain, re-run `sam deploy` with `CognitoCallbackUrls` and `CognitoLogoutUrls` including both `http://localhost:3000/...` and your `https://...` Amplify URL. See [infra/README.md](infra/README.md) for full steps.

## UI Module AWS Data Parity

| Route | Module | Local Seeded Mode | AWS Mode (`FOGROUTE_DATA_MODE=aws`) |
| :--- | :--- | :--- | :--- |
| `/dashboard` | Operational Dashboard | Seeded `DashboardCommandCentre` | Cognito-scoped `/api/overview` (tracked journeys, risk summary, alerts, missing-data counts; never falls back to seed data) |
| `/planner` | Multi-Leg Journey Planner | `SeededWinterRailProvider` graph planning | Same schedule planner + atomic `TransactWriteItems` save to `FogRouteJourneys` & `FogRouteOutbox` |
| `/tracking` | Journey Tracking | Seeded sample journeys | Persisted user journeys via `/api/overview` (legs, IST timings, transfer windows, risk status) |
| `/risk` | Connection Intelligence | Seeded risk evaluation | Server-evaluated connection risk factors, withholding calibrated probability when uncertainty/telemetry is missing |
| `/alternatives` | Recovery Routes | Seeded recovery routes | Server-ranked alternatives from `recovery-engine.ts` for MODERATE/HIGH/CRITICAL user journeys |
| `/weather` | Fog & Weather | Simulated hub observations | Explicitly labelled simulated provider observations (handles empty/missing weather safely) |
| `/analytics` | Operational Analytics | Seeded alert/risk breakdown | Deduplicated user alert counts, delivery states, date-range filter & sample-size notice |
| `/notifications` | Notification Centre | Seeded in-app demo alerts | Paginated DynamoDB inbox (`GET /api/notifications`), `PATCH` mark-read, explicit SNS email status vs in-app state |
| `/trains`, `/trains/[trainId]` | Train Discovery | `SeededWinterRailProvider` | Same provider abstraction (no live Indian Railways API fabricated) |
| `/settings` | Account & Session | Local status display | Amazon Cognito Hosted UI Sign In / Refresh / Sign Out status panel |

## Environment & Security Rules

- All AWS configuration (`AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, DynamoDB table names, EventBridge bus name, and Amazon Cognito configuration `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`, `COGNITO_REDIRECT_URI`, `COGNITO_LOGOUT_URI`) lives exclusively in server-only modules (`src/lib/aws/env.ts`, `src/lib/aws/config.ts`, `src/lib/aws/cognito.ts`) guarded with `server-only`.
- Authentication uses Amazon Cognito Hosted UI (OAuth 2.0 Authorization Code + PKCE) with tokens stored strictly in `Secure; HttpOnly; SameSite=Lax` cookies, cryptographic JWT verification via `aws-jwt-verify`, and double-submit CSRF protection on state-changing requests.
- Never prefix AWS credentials or Cognito configuration with `NEXT_PUBLIC_`.
- In AWS Amplify / Lambda, prefer IAM execution roles over static access keys. See [infra/README.md](infra/README.md) for full Cognito and Amplify setup steps.
