# FogRoute — Authorized Data Provider Evaluation & Integration Specification

This document records the authoritative evaluation of Indian Railways and India Meteorological Department (IMD) data sources for FogRoute. It strictly reflects official documentation and published terms—not marketing or SEO claims.

> **Core Policy:** FogRoute does **not** scrape NTES, IRCTC, or private endpoints, does **not** bypass authentication, and does **not** silently fall back from `AWS_LIVE` to seeded data.

---

## 1. Indian Railway Data Providers

| Candidate | Data Authority / Actual Source | Live Running Status? | Schedules & Station Master? | Cancellations / Diversions? | Auth Method | Commercial Use & Redistribution | Update Frequency / Latency | Rate Limits & SLA | Pricing / Credentials Required | Automated Server Polling Permitted? | Status in FogRoute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CRIS Project Pravah** (`https://www.cris.org.in/`) | **Official** — Centre for Railway Information Systems (Ministry of Railways) | Yes (authoritative NTES backend) | Yes | Yes | Enterprise API gateway (MoU-governed OAuth2/mTLS) | Restricted to formally empanelled partners under MoU/contract | Authoritative operational updates | Defined per partner contract | No public self-serve pricing; requires formal CRIS/Ministry of Railways agreement | Only under executed partner contract | Adapter contract implemented (`CrisPravahRailwayProvider`); reports `NOT_CONFIGURED` |
| **IRCTC B2B / Partner APIs** (`https://www.irctc.co.in/`) | **Official** — Indian Railway Catering and Tourism Corporation | Primarily ticketing/PNR; running status routed via NTES/CRIS agreements | Yes (inventory/trains) | Partial (PNR/train status) | Partner onboarding credentials & signed agreements | Strict ticketing/e-catering partner terms | Contract-defined | Contract-defined | Annual partner/agent licensing fees & deposits | Only for authorized B2B operations | Documented; not required for non-ticketing recovery scope |
| **Open Government Data (`data.gov.in`)** | **Official** — Ministry of Railways (NDSAP) | **No** (static dumps only) | Yes (periodic CSV/JSON timetables & station lists) | **No** | API key (open portal) | NDSAP open license with attribution | Periodic batch uploads (days/months) | Portal quota | Free registration | Batch download only (not live status) | Viable for future static station-master seed sync only |
| **ixigo / ConfirmTkt** (`Le Travenues Technology Ltd.`) | IRCTC Authorized B2C/B2B Partner + proprietary ML ETA | Yes (internal product) | Yes | Yes | Proprietary (no open public B2B running-status API) | Internal/commercial product terms | Near real-time | Not publicly offered | Private enterprise partnership required | Not publicly available | Not selectable without formal enterprise deal |
| **RailYatri** | IRCTC Authorized Partner + crowdsourced GPS/cell-tower | Yes (internal product) | Yes | Yes | Proprietary | Internal/commercial product terms | Near real-time | Not publicly offered | Private enterprise partnership required | Not publicly available | Not selectable without formal enterprise deal |
| **RailRadar / Commercial Aggregators** (e.g., `railradar.in`, RapidAPI listings) | **Unofficial / Independent** (crowdsourced GPS, aggregators; *not* affiliated with CRIS/IRCTC) | Yes (guidance only; can lag or fluctuate) | Yes | Partial/best-effort | `X-API-Key` header | Free tiers strictly **non-commercial**; paid tiers required for production commercial apps | Typically minutes (varies by crowdsourcing) | Free: ~500 req/mo (30 req/m); Paid: ~30k–500k req/mo (no CRIS SLA) | ₹0 (eval only) to ₹699–₹6,999+/mo | Paid commercial tiers only; check provider ToS | Generic adapter implemented (`CommercialRailApiProvider`); `isOfficialAuthority: false` |
| **`SeededWinterRailProvider`** | Curated FogRoute demo dataset | **Simulated** | Simulated | Simulated | None | Internal demo | Static deterministic snapshot | N/A | None | Local/staging demo only | Active in `LOCAL_DEMO` and explicit `AWS_STAGING` demo sweeps |

### Key Takeaways on Railway Authority
- **There is no open public official REST API** for live Indian Railways running status.
- Static timetable access (`data.gov.in`) must **never** be mistaken for live running status.
- Commercial aggregators (e.g., RailRadar / RapidAPI) explicitly state they are **not affiliated with Indian Railways/CRIS/IRCTC** and their ETAs are guidance only. FogRoute tags `CommercialRailApiProvider` with `isOfficialAuthority: false`.
- **Exact credentials needed for live railway mode:**
  - `cris_pravah`: `CRIS_PRAVAH_BASE_URL`, `CRIS_PRAVAH_CLIENT_ID`, `CRIS_PRAVAH_CLIENT_SECRET` (plus verified gateway schema & MoU).
  - `commercial_rail`: `RAILWAY_API_BASE_URL`, `RAILWAY_API_KEY`, optional `RAILWAY_AUTH_HEADER_NAME`, `RAILWAY_COMMERCIAL_PROVIDER_NAME` (must be a paid commercial tier permitting server-side polling).

---

## 2. Official Weather Provider: India Meteorological Department (IMD)

- **API Portal:** `https://api.imd.gov.in/public/index.php`
- **API Reference:** `https://api.imd.gov.in/public/api_reference.html`
- **OAuth Token Endpoint:** `POST https://api.imd.gov.in/api/oauth/token.php`

### Authentication & Operational Requirements
1. Registered account on the IMD API Management Platform (prioritized for `.gov.in`, `.nic.in`, and approved institutional/research accounts).
2. **Static outbound server IP whitelisting** (note: AWS Lambda needs a static egress IP / NAT Gateway *only* when live IMD IP whitelisting is enabled—not provisioned in the current cost-optimized SAM stack).
3. Dual authentication headers on every request:
   - `X-API-KEY: <IMD_API_KEY>`
   - `Authorization: Bearer <JWT>` acquired via `POST /api/oauth/token.php` with JSON body `{ "email": "<IMD_EMAIL>", "password": "<IMD_PASSWORD>" }`.
4. **Rate limits & polling:** No public `X-RateLimit-*` header is published. FogRoute defaults to **30-minute minimum polling intervals** (`WeatherIngestionScheduleExpression: rate(30 minutes)`) with bounded retries, exponential backoff + jitter, and HTTP `429 Retry-After` respect.

### Endpoints Integrated in `ImdOfficialWeatherProvider`
| Endpoint | FogRoute Method | `observationKind` | Notes on Visibility & Fog |
| --- | --- | --- | --- |
| `/api/v1/current_wx` | `getCurrentObservations()` | `MEASURED` | Records numeric `visibility` / `visibility_m` **only** if explicitly present; otherwise `measuredVisibilityMeters: null`. |
| `/api/v1/aws_data` | `getAwsArgObservations()` | `MEASURED` | Automatic Weather Station / Automatic Rain Gauge telemetry. |
| `/api/v1/stationnowcast` | `getStationNowcasts()` | `FORECAST` | Categorical codes (`Cat5`, `Cat10`) preserved in `reportedFogCategory`; **never** converted into fabricated meter readings. |
| `/api/v1/districtwarning` | `getDistrictWarnings()` | `REPORTED` | Multi-hazard alerts (`YELLOW`/`ORANGE`/`RED`). |
| `/api/v1/cityforecast` | `getForecasts()` | `FORECAST` | Multi-day city forecasts, kept strictly separate from measured observations. |

### Exact Credentials Required
- `IMD_API_KEY`
- `IMD_EMAIL`
- `IMD_PASSWORD`
- Optional: `IMD_API_BASE_URL`, `IMD_OAUTH_TOKEN_URL`, `IMD_STATION_IDS`

### Data Integrity & Redistribution Notice
- Weather data belongs to the **India Meteorological Department (Ministry of Earth Sciences, Govt. of India)**.
- `commercialRedistribution` is marked `false` in provider capabilities until explicit IMD licensing terms confirm commercial redistribution rights.
- FogRoute **never** synthesizes numeric visibility meters from relative humidity, temperature, dew point, or text strings like `"Shallow Fog"`.

---

## 3. Application Mode Matrix

| Mode | Persistence | Railway Provider | Weather Provider | Fallback to Seeded? | Readiness Gate |
| --- | --- | --- | --- | --- | --- |
| `LOCAL_DEMO` | In-memory / seeded | `SeededWinterRailProvider` | Simulated winter observations | N/A (demo mode) | Always ready offline |
| `AWS_STAGING` | Real AWS DynamoDB / EventBridge / SNS / SQS | Explicit (`seeded`, `cris_pravah`, or `commercial_rail`) | Explicit (`seeded` or `imd_official`) | Never silently switches providers | Ready once AWS region & DynamoDB configured |
| `AWS_LIVE` | Real AWS DynamoDB / EventBridge / SNS / SQS | Verified `cris_pravah` or `commercial_rail` only | Verified `imd_official` only | **Strictly forbidden** | Fails readiness (`readyForLive: false`) with explicit blocker list when credentials/verification missing |

## 4. Current Readiness Verdict

- **`LOCAL_DEMO`:** Ready.
- **`AWS_STAGING`:** Code & SAM infrastructure ready (not yet deployed).
- **`AWS_LIVE`:** **Not ready** until authorized railway credentials (paid commercial tier or CRIS Project Pravah MoU) and official IMD API credentials + whitelisted egress IP are provisioned.
