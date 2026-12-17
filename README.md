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
- `npm run build` — Build production Next.js bundle
- `npm run start` — Start production server
- `npm run lint` — Run ESLint
- `npm run typecheck` — Run TypeScript compiler check (`tsc --noEmit`)
- `npm run test` — Run Vitest test suite

## Environment & Security Rules

- All AWS configuration (`AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, DynamoDB table names, EventBridge bus name) lives exclusively in server-only modules (`src/lib/aws/env.ts`, `src/lib/aws/config.ts`) guarded with `server-only`.
- Never prefix AWS credentials or table configuration with `NEXT_PUBLIC_`.
- In AWS Amplify / Lambda, prefer IAM execution roles over static access keys.
