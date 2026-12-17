# FogRoute AWS SAM Infrastructure (`infra/`)

This directory is prepared for **AWS SAM** (`template.yaml`) provisioning in subsequent phases. No AWS resources are deployed in Phase 0.

## Planned Resources in `template.yaml`

1. **Amazon DynamoDB (On-Demand)**
   - `FogRoute_Journeys` (`PK: userId`, `SK: journeyId`, GSI `by-corridor-status`)
   - `FogRoute_TelemetrySnapshots` (`PK: corridorId`, `SK: timestampIso`, TTL enabled)
   - `FogRoute_Notifications` (`PK: userId`, `SK: createdAt#notificationId`)
   - `FogRoute_UserSettings` (`PK: userId`)

2. **Amazon EventBridge**
   - Custom Event Bus: `fogroute-events`
   - Scheduled Rule (`fogroute-fog-sweep`) triggering `fog-poller`
   - Event Rules routing `TelemetryUpdated` -> `risk-evaluator` and `ConnectionRiskHigh` -> `recovery-notifier`

3. **AWS Lambda**
   - `fog-poller`: Writes simulated corridor fog/delay snapshots to DynamoDB and emits `TelemetryUpdated`
   - `risk-evaluator`: Evaluates active tracked journeys on affected corridors and emits `ConnectionRiskHigh`
   - `recovery-notifier`: Computes ranked recovery routes and writes alert notifications to DynamoDB
