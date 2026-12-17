# FogRoute Intelligence Architecture

This document explains how FogRoute's pure railway intelligence layer evaluates connection risk, discovers and ranks recovery routes, handles simulated vs. live telemetry provenance, and integrates with future live railway APIs.

---

## 1. Connection Risk Engine (`src/lib/engines/risk-engine.ts`)

### Core Timing Calculation

Given:
- `incomingEstimatedArrivalIso` ($T_{\text{arr,est}}$)
- `outgoingScheduledDepartureIso` ($T_{\text{dep,sched}}$)
- `requiredTransferMinutes` ($M_{\text{xfer}}$ — minimum station transfer & platform change time)

FogRoute computes:

$$\text{Raw Estimated Wait} = \frac{T_{\text{dep,sched}} - T_{\text{arr,est}}}{60000}$$

$$\text{Effective Transfer Buffer} = \text{Raw Estimated Wait} - M_{\text{xfer}}$$

An effective transfer buffer $< 0$ means the passenger is projected to arrive after the minimum safe boarding/transfer cutoff, even if the incoming train technically arrives slightly before scheduled departure.

> **Design Note:** `evaluateConnectionRisk` compares against `outgoingScheduledDepartureIso` rather than assuming a connecting train will stay delayed, because connecting trains can partially recover time or depart from origin on schedule.

### Calibrated Probability vs. Heuristic Risk Score

FogRoute **never** attaches fabricated probabilities to risk labels:

1. **When a valid arrival uncertainty distribution is available** (`NORMAL` with $\sigma > 0$, or `EMPIRICAL_RANGE` with $p_{90} > p_{10}$ where $\sigma \approx (p_{90} - p_{10}) / 2.5631$) **and telemetry is not `MISSING`**:
   - Telemetry freshness (`FRESH` $\le 15\text{m}$, `AGING` $\le 30\text{m}$, `STALE` $> 30\text{m}$) conservatively widens $\sigma_{\text{eff}}$ to account for unmeasured delay drift since the last report.
   - Connection success probability is computed via the standard normal CDF:
     $$P(\text{success}) = \Phi\left(\frac{\text{Effective Transfer Buffer}}{\sigma_{\text{eff}}}\right)$$
   - `probabilityBasis` is set to `"UNCERTAINTY_DISTRIBUTION"`.

2. **When no uncertainty distribution is available OR telemetry is `MISSING`**:
   - `connectionSuccessProbability` is explicitly set to `null`.
   - `probabilityBasis` is set to `"HEURISTIC_SCORE_ONLY"`.
   - A transparent `heuristicRiskScore` ($0\text{--}100$) is calculated from:
     - Effective transfer buffer margin ($0\text{--}70$ points)
     - Historical winter on-time reliability penalty ($0\text{--}15$ points)
     - Station fog density penalty from `WeatherObservation` ($0\text{--}15$ points)
     - Telemetry freshness penalty (`+4` Aging, `+10` Stale, `+18` Missing)

### Risk Tier Classification

- **`CRITICAL`**: `effectiveTransferBufferMinutes < 0`, OR `connectionSuccessProbability < 0.25`, OR `heuristicRiskScore >= 75`.
- **`HIGH`**: `effectiveTransferBufferMinutes < 10`, OR `connectionSuccessProbability < 0.55`, OR `heuristicRiskScore >= 50`.
- **`MODERATE`**: `effectiveTransferBufferMinutes < 25`, OR `connectionSuccessProbability < 0.80`, OR `heuristicRiskScore >= 25`, OR telemetry is `STALE` / `MISSING`.
- **`LOW`**: `effectiveTransferBufferMinutes >= 25` with `FRESH`/`AGING` telemetry and low risk score.

---

## 2. Alternative Route / Recovery Engine (`src/lib/engines/recovery-engine.ts`)

### Directed Graph Model

- **Vertices**: Railway stations returned by `TrainDataProvider.listStations()`.
- **Directed Edges**: Every ordered pair of stops $(i < j)$ along each non-cancelled train in `TrainDataProvider.listTrains()`, carrying scheduled/estimated timestamps, estimated delay, uncertainty, and historical reliability.

### Search & Feasibility Pruning

1. Depth-first search explores simple (acyclic) station paths from `originCode` to `destinationCode` up to `maxTransfers + 1` legs.
2. First-leg departures earlier than `earliestDepartureIso` are skipped.
3. For every intermediate transfer station:
   - The candidate connection is evaluated through `evaluateConnectionRisk(...)`.
   - **Impossible transfers (`effectiveTransferBufferMinutes < 0`) and excessive layovers (`> maxWaitAtTransferMinutes`) are pruned immediately.**
4. If no path survives pruning, the engine returns `feasibleAlternativesFound: false`, `alternatives: []`, and actionable `fallbackAdvice`.

### Deterministic Ranking (`routeScore` 0–100)

Feasible paths are scored and deterministically sorted using:
- **Connection Safety (45 pts + up to 5 pts buffer bonus)**: `LOW = 45`, `MODERATE = 30`, `HIGH = 14`, `CRITICAL = 0`.
- **Total Duration Efficiency (30 pts)**: Scaled relative to the fastest feasible itinerary (`30 * (fastestDuration / routeDuration)`).
- **Transfer Simplicity (15 pts)**: `0 transfers = 15`, `1 transfer = 9`, `2 transfers = 4`.
- **Train Reliability (10 pts)**: Mean `reliabilityScore * 10` across legs.

---

## 3. Data Provenance, Assumptions & Limitations

### What Comes from Simulated / Seeded Data
All datasets in `src/lib/data/` (`SEEDED_STATIONS`, `SEEDED_TRAINS`, `SEEDED_WEATHER_OBSERVATIONS`, `SEEDED_DELAY_OBSERVATIONS`, `SEEDED_JOURNEYS`) and `SeededWinterRailProvider` are **synthetic winter demonstration records** covering Patna (`PNBE`), Gaya (`GAYA`), Varanasi (`BSB`), Prayagraj (`PRYJ`), Lucknow (`LKO`), Kanpur (`CNB`), and New Delhi (`NDLS`). Every record carries `DataSourceMetadata` with:
- `isSimulated: true`
- `sourceType: "seeded"`
- `disclaimer: "Simulated winter-fog demonstration dataset; not live Indian Railways or IMD telemetry."`

### Key Assumptions & Limitations
1. **Gaussian residual error**: When `NORMAL` or `EMPIRICAL_RANGE` uncertainty is supplied, arrival residuals around `incomingEstimatedArrivalIso` are approximated as normally distributed; real rail delays can exhibit heavier positive right tails during severe fog blockages.
2. **Station-level default transfer times**: Uses station default transfer durations (18–25 minutes) rather than platform-specific walking distances or mobility-assistance requirements.
3. **Seat availability & fare classes**: Phase 1 recovery graphs evaluate topological and temporal feasibility; seat inventory and ticket pricing are out of scope until booking/availability integration.
4. **Timezone handling**: All calculations operate in UTC epoch milliseconds; display formatting uses `Asia/Kolkata` (`IST`, UTC+05:30).

---

## 4. Migrating to Live Railway & Weather APIs

Both `risk-engine.ts` and `recovery-engine.ts` depend solely on the `TrainDataProvider` interface (`src/lib/providers/train-data-provider.ts`). To integrate live railway and meteorological APIs:

1. **Implement `TrainDataProvider`** (e.g., `LiveIndianRailProvider`) in `src/lib/providers/`:
   - Set `readonly isSimulated = false`.
   - Populate `DataSourceMetadata` with `sourceType: "live_api"`, actual upstream `observedAtIso`, `fetchedAtIso`, computed `freshnessAgeMinutes`, and `availability` (`DEGRADED`/`STALE`/`UNAVAILABLE` on upstream timeouts or partial feeds).
2. **Supply real `ArrivalUncertainty`** where historical corridor variance or ML delay-quantile predictions are available; omit `uncertainty` when unavailable so the risk engine automatically falls back to `HEURISTIC_SCORE_ONLY`.
3. **Wire server-side API credentials** exclusively in `src/lib/aws/` or server-only provider modules (never in client bundles).
4. **Zero engine rewrites required**: `evaluateJourneyConnections` and `recommendAlternativeRoutes` automatically consume the live provider instance.
