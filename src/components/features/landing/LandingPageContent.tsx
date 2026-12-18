"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CloudFog } from "lucide-react";
import type { LandingRescueScenario } from "@/lib/services/operations-data";
import { Button } from "@/components/ui";
import { HeroJourneyVisual } from "./HeroJourneyVisual";
import { LandingNavbar } from "./LandingNavbar";
import { LandingRescuePreview } from "./LandingRescuePreview";

const PROOF_METRICS = [
  {
    value: "7",
    label: "Major northern and eastern hubs monitored",
  },
  {
    value: "18-25m",
    label: "Typical station platform transfer threshold",
  },
  {
    value: "4",
    label: "Stage pipeline: monitor, predict, recover, alert",
  },
  {
    value: "IST",
    label: "Corridor-aware scheduling across trunk routes",
  },
] as const;

const PROBLEM_ITEMS = [
  {
    num: "01",
    title: "Winter fog breaks trunk schedules",
    body: "Radiation fog across Kanpur, Prayagraj, Lucknow, and Delhi approaches forces speed restrictions before dawn, turning standard timings unreliable.",
  },
  {
    num: "02",
    title: "Delays compound downstream",
    body: "A 45-minute departure delay leaving Patna routinely expands past 120 minutes by the time trains hit congested northern junctions.",
  },
  {
    num: "03",
    title: "Platform transfers shrink silently",
    body: "Single-train trackers show minutes late, not whether a 20-minute station transfer requirement has already turned a connection negative.",
  },
  {
    num: "04",
    title: "Passengers learn at the junction",
    body: "By arrival at the transfer hub, alternate express services have often departed or closed boarding, leaving no time to reroute.",
  },
] as const;

interface PipelineStage {
  id: string;
  num: string;
  label: string;
  title: string;
  inputRead: string;
  ruleApplied: string;
  sampleReadout: string;
}

const PIPELINE_STAGES: readonly PipelineStage[] = [
  {
    id: "monitor",
    num: "01",
    label: "Monitor",
    title: "Ingest corridor visibility and train checkpoint delays",
    inputRead:
      "Station weather observations (visibility meters, dewpoint spread) and train stop delay updates via TrainDataProvider.",
    ruleApplied:
      "Normalize timestamps to UTC epoch milliseconds with explicit data freshness age and simulated/live provenance tags.",
    sampleReadout:
      '{"train":"FR-22401","checkpoint":"PRYJ","delayMins":125,"visibilityM":110,"freshness":"0m"}',
  },
  {
    id: "predict",
    num: "02",
    label: "Predict",
    title: "Score effective transfer buffers and connection risk",
    inputRead:
      "Incoming estimated arrival, outgoing scheduled departure, required station transfer time, and arrival uncertainty spread.",
    ruleApplied:
      "Compute effectiveBuffer = (outgoingSched - incomingEst) - minTransfer. Use Normal CDF when uncertainty exists; otherwise withhold probability and score heuristically.",
    sampleReadout:
      '{"effectiveBufferMins":-95,"riskTier":"CRITICAL","basis":"UNCERTAINTY_DISTRIBUTION","successProb":0.0}',
  },
  {
    id: "recover",
    num: "03",
    label: "Recover",
    title: "Search directed station graphs for feasible alternate paths",
    inputRead:
      "Non-cancelled train edges across all 7 hubs, maximum transfer count, and layover bounds.",
    ruleApplied:
      "Prune any connection with negative effective buffer, evaluate surviving paths via ConnectionRiskEngine, and rank by safety, duration, and transfer count.",
    sampleReadout:
      '{"topRoute":"FR-12393 (Direct)","transfers":0,"worstRisk":"LOW","score":94.2}',
  },
  {
    id: "notify",
    num: "04",
    label: "Notify",
    title: "Deliver actionable alerts before the passenger boards",
    inputRead:
      "Evaluated connection risk tier changes and user alert buffer thresholds.",
    ruleApplied:
      "Trigger EventBridge domain events when risk escalates to HIGH or CRITICAL, attaching direct recovery links to the notification payload.",
    sampleReadout:
      '{"event":"ConnectionRiskHigh","journeyId":"jrn-critical-pnbe-pryj-ndls","action":"Switch to FR-12393"}',
  },
];

const CAPABILITY_ROWS = [
  {
    code: "CAP-01",
    title: "Train delay tracking",
    summary:
      "Compares scheduled and estimated arrival at every intermediate stop with explicit winter fog vulnerability weights.",
    readout: "FR-22401 / BSB -> PRYJ / +125m",
  },
  {
    code: "CAP-02",
    title: "Connection risk scoring",
    summary:
      "Computes calibrated Normal CDF success probability when uncertainty distributions exist, and falls back to transparent heuristic scoring otherwise.",
    readout: "CRITICAL / -95m effective buffer",
  },
  {
    code: "CAP-03",
    title: "Transfer time assessment",
    summary:
      "Subtracts station-specific platform walking minimums (18 to 25m) from raw layover windows before classifying feasibility.",
    readout: "25m layover - 20m min = +5m",
  },
  {
    code: "CAP-04",
    title: "Dynamic route recovery",
    summary:
      "Traverses directed train-leg graphs to eliminate impossible transfers and rank feasible direct or multi-leg options.",
    readout: "1. FR-12393 Direct / 0 transfers",
  },
  {
    code: "CAP-05",
    title: "Winter fog classification",
    summary:
      "Maps station visibility thresholds (<50m Severe, <200m Dense, <500m Moderate) directly onto corridor network segments.",
    readout: "CNB 42m / PRYJ 110m / NDLS 140m",
  },
  {
    code: "CAP-06",
    title: "Actionable alerts",
    summary:
      "Routes escalation alerts with concrete departure times and recovery route links before passengers reach the junction.",
    readout: "Alert -> /alternatives?journeyId=...",
  },
] as const;

const ARCHITECTURE_ITEMS = [
  {
    tag: "EVENT BRIDGE",
    title: "Event-driven monitoring",
    body: "Amazon EventBridge schedules periodic corridor sweeps and routes domain events asynchronously.",
  },
  {
    tag: "ABSTRACTION",
    title: "Railway data provider boundary",
    body: "Engines read solely from TrainDataProvider, keeping simulated demo feeds isolated from future live feeds.",
  },
  {
    tag: "RISK ENGINE",
    title: "Honest uncertainty handling",
    body: "Calibrated probability is emitted only when arrival uncertainty exists; stale or missing feeds omit false precision.",
  },
  {
    tag: "AWS SERVERLESS",
    title: "Amplify, Lambda, DynamoDB, SNS",
    body: "Built to run Next.js SSR on Amplify with DynamoDB state tables, Lambda evaluators, and SNS passenger alerts.",
  },
] as const;

export function LandingPageContent({
  scenarios,
}: {
  scenarios: readonly LandingRescueScenario[];
}) {
  const [activeStageId, setActiveStageId] = React.useState(
    PIPELINE_STAGES[0]!.id,
  );
  const activeStage =
    PIPELINE_STAGES.find((s) => s.id === activeStageId) ?? PIPELINE_STAGES[0]!;

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <LandingNavbar />

      <main>
        {/* SECTION 1 — HERO */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-6">
              <p className="font-mono text-xs tracking-widest text-[#71717A] uppercase">
                NORTH &amp; EAST CORRIDOR MONITOR
              </p>

              <h1 className="text-3xl font-semibold tracking-[-0.03em] leading-[1.08] text-[#FAFAFA] sm:text-5xl">
                Winter fog breaks train connections. Recover them early.
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-[#A1A1AA] sm:text-base">
                FogRoute tracks cascading fog delays across Gangetic plain
                junctions, flags transfer deficits in real time, and surfaces
                viable alternate trains before arrival.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link href="/planner">
                  <Button
                    size="lg"
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Plan Journey
                  </Button>
                </Link>
                <Link href="/dashboard">
                  <Button variant="secondary" size="lg">
                    Open Console
                  </Button>
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6">
              <HeroJourneyVisual />
            </div>
          </div>
        </section>

        {/* MID-PAGE PROOF STRIP */}
        <section
          aria-label="System coverage metrics"
          className="border-y border-[#27272A] bg-[#111113]/50"
        >
          <div className="mx-auto grid w-full max-w-7xl grid-cols-2 divide-y divide-[#27272A] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            {PROOF_METRICS.map((item) => (
              <div key={item.value} className="px-4 py-6 sm:px-6">
                <p className="font-mono text-2xl font-semibold tracking-tight text-[#FAFAFA] tabular-nums">
                  {item.value}
                </p>
                <p className="mt-1 text-xs text-[#71717A]">{item.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 2 — PROBLEM GRID (EDITORIAL 2x2) */}
        <section
          id="problem"
          className="border-b border-[#27272A] py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-4">
                <p className="font-mono text-xs tracking-widest text-[#71717A] uppercase">
                  Failure Modes
                </p>
                <h2 className="text-2xl font-semibold tracking-[-0.03em] leading-[1.12] text-[#FAFAFA] sm:text-3xl">
                  Why standard train trackers miss broken connections
                </h2>
                <p className="text-sm leading-relaxed text-[#A1A1AA]">
                  Single-train status pages report minutes late in isolation.
                  They do not compute whether your onward transfer window has
                  already closed.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:col-span-8">
                {PROBLEM_ITEMS.map((item) => (
                  <div
                    key={item.num}
                    className="border-t border-[#27272A] pt-4"
                  >
                    <span className="font-mono text-xs text-[#71717A] tabular-nums">
                      {item.num}
                    </span>
                    <h3 className="mt-2 text-sm font-semibold text-[#FAFAFA]">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                      {item.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 — INTERACTIVE 4-STAGE PIPELINE */}
        <section
          id="how-it-works"
          className="border-b border-[#27272A] bg-[#111113]/40 py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl space-y-8 px-4 sm:px-6">
            <div className="max-w-2xl space-y-2">
              <p className="font-mono text-xs tracking-widest text-[#71717A] uppercase">
                How It Works
              </p>
              <h2 className="text-2xl font-semibold tracking-[-0.03em] leading-[1.12] text-[#FAFAFA] sm:text-3xl">
                Four-stage connection protection pipeline
              </h2>
            </div>

            <div className="rounded-lg border border-[#27272A] bg-[#111113]">
              {/* Stepper Tabs */}
              <div
                role="tablist"
                aria-label="Pipeline stages"
                className="grid grid-cols-2 border-b border-[#27272A] sm:grid-cols-4"
              >
                {PIPELINE_STAGES.map((stage) => {
                  const active = stage.id === activeStage.id;
                  return (
                    <button
                      key={stage.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setActiveStageId(stage.id)}
                      className={`flex items-center gap-2.5 border-b-2 px-4 py-3.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? "border-[#FAFAFA] bg-[#18181B] text-[#FAFAFA]"
                          : "border-transparent text-[#71717A] hover:bg-[#18181B]/40 hover:text-[#A1A1AA]"
                      }`}
                    >
                      <span className="font-mono tabular-nums">
                        {stage.num}
                      </span>
                      <span>{stage.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Detail Panel */}
              <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-7">
                  <h3 className="text-lg font-semibold tracking-tight text-[#FAFAFA]">
                    {activeStage.title}
                  </h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3.5">
                      <p className="font-mono text-[10px] tracking-wider text-[#71717A] uppercase">
                        Input Read
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                        {activeStage.inputRead}
                      </p>
                    </div>
                    <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3.5">
                      <p className="font-mono text-[10px] tracking-wider text-[#71717A] uppercase">
                        Rule Applied
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                        {activeStage.ruleApplied}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-md border border-[#27272A] bg-[#09090B] p-4 lg:col-span-5">
                  <p className="font-mono text-[10px] tracking-wider text-[#71717A] uppercase">
                    Example Payload Readout
                  </p>
                  <pre className="mt-2 overflow-x-auto font-mono text-xs leading-relaxed text-[#FAFAFA] tabular-nums">
                    {activeStage.sampleReadout}
                  </pre>
                  <p className="mt-3 text-[11px] text-[#71717A]">
                    Deterministic output from src/lib/engines.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4 — CAPABILITIES */}
        <section
          id="intelligence"
          className="border-b border-[#27272A] py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl space-y-10 px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl space-y-2">
                <p className="font-mono text-xs tracking-widest text-[#71717A] uppercase">
                  Capabilities
                </p>
                <h2 className="text-2xl font-semibold tracking-[-0.03em] leading-[1.12] text-[#FAFAFA] sm:text-3xl">
                  Built for transfer safety, not vanity metrics
                </h2>
              </div>
              <Link href="/dashboard">
                <Button
                  variant="secondary"
                  size="sm"
                  rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                >
                  Open Operations Console
                </Button>
              </Link>
            </div>

            <div className="grid grid-cols-1 divide-y divide-[#27272A] rounded-lg border border-[#27272A] bg-[#111113] md:grid-cols-2 md:divide-x md:divide-y-0 lg:grid-cols-3">
              {CAPABILITY_ROWS.map((cap, idx) => (
                <div
                  key={cap.code}
                  className={`flex flex-col justify-between gap-4 p-5 ${
                    idx >= 3 ? "lg:border-t lg:border-[#27272A]" : ""
                  } ${idx >= 2 ? "md:border-t md:border-[#27272A] lg:border-t-0" : ""}`}
                >
                  <div className="space-y-2">
                    <span className="font-mono text-[10px] tracking-wider text-[#71717A]">
                      {cap.code}
                    </span>
                    <h3 className="text-sm font-semibold text-[#FAFAFA]">
                      {cap.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-[#A1A1AA]">
                      {cap.summary}
                    </p>
                  </div>
                  <div className="rounded border border-[#27272A] bg-[#09090B] px-2.5 py-1.5 font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                    {cap.readout}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 5 — JOURNEY RESCUE PREVIEW */}
        <section
          id="rescue-preview"
          className="border-b border-[#27272A] bg-[#111113]/40 py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl space-y-8 px-4 sm:px-6">
            <div className="max-w-2xl space-y-2">
              <p className="font-mono text-xs tracking-widest text-[#71717A] uppercase">
                Corridor Rescue Preview
              </p>
              <h2 className="text-2xl font-semibold tracking-[-0.03em] leading-[1.12] text-[#FAFAFA] sm:text-3xl">
                Inspect live engine evaluations on winter scenarios
              </h2>
              <p className="text-sm text-[#A1A1AA]">
                Switch between simulated winter runs evaluated by
                ConnectionRiskEngine and RecoveryEngine.
              </p>
            </div>

            <LandingRescuePreview scenarios={scenarios} />
          </div>
        </section>

        {/* SECTION 6 — TECHNICAL TRUST */}
        <section
          id="architecture"
          className="border-b border-[#27272A] py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl space-y-10 px-4 sm:px-6">
            <div className="max-w-2xl space-y-2">
              <p className="font-mono text-xs tracking-widest text-[#71717A] uppercase">
                System Architecture
              </p>
              <h2 className="text-2xl font-semibold tracking-[-0.03em] leading-[1.12] text-[#FAFAFA] sm:text-3xl">
                Transparent models, clean boundaries, serverless scale
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {ARCHITECTURE_ITEMS.map((item) => (
                <div
                  key={item.tag}
                  className="border-t border-[#27272A] pt-4 space-y-2"
                >
                  <span className="font-mono text-[10px] tracking-wider text-[#71717A]">
                    {item.tag}
                  </span>
                  <h3 className="text-sm font-semibold text-[#FAFAFA]">
                    {item.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[#A1A1AA]">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 7 — FINAL CTA */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto w-full max-w-4xl px-4 text-center sm:px-6">
            <h2 className="text-2xl font-semibold tracking-[-0.03em] leading-[1.1] text-[#FAFAFA] sm:text-4xl">
              Stay ahead of winter fog disruptions
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm text-[#A1A1AA] sm:text-base">
              Inspect corridor conditions in the Operations Console or test
              multi-leg winter itineraries in the Journey Planner.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link href="/planner">
                <Button
                  size="lg"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Plan Journey
                </Button>
              </Link>
              <Link href="/dashboard">
                <Button variant="secondary" size="lg">
                  Open Console
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-[#27272A] bg-[#111113] py-10">
        <div className="mx-auto flex w-full max-w-7xl flex-col justify-between gap-8 px-4 sm:flex-row sm:px-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <CloudFog className="h-4 w-4 text-[#FAFAFA]" />
              <span className="text-sm font-semibold text-[#FAFAFA]">
                FogRoute
              </span>
            </div>
            <p className="max-w-xs text-xs text-[#71717A]">
              Winter journey recovery console. Running on simulated corridor
              scenarios using seeded Northern and Eastern India rail schedules.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 text-xs sm:grid-cols-3">
            <div className="space-y-2">
              <p className="font-semibold text-[#FAFAFA]">Operations</p>
              <ul className="space-y-1.5 text-[#71717A]">
                <li>
                  <Link href="/dashboard" className="hover:text-[#FAFAFA]">
                    Overview Console
                  </Link>
                </li>
                <li>
                  <Link href="/planner" className="hover:text-[#FAFAFA]">
                    Journey Planner
                  </Link>
                </li>
                <li>
                  <Link href="/trains" className="hover:text-[#FAFAFA]">
                    Train Search
                  </Link>
                </li>
                <li>
                  <Link href="/tracking" className="hover:text-[#FAFAFA]">
                    Live Tracking
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-[#FAFAFA]">Intelligence</p>
              <ul className="space-y-1.5 text-[#71717A]">
                <li>
                  <Link href="/risk" className="hover:text-[#FAFAFA]">
                    Connection Risk
                  </Link>
                </li>
                <li>
                  <Link href="/alternatives" className="hover:text-[#FAFAFA]">
                    Alternative Routes
                  </Link>
                </li>
                <li>
                  <Link href="/weather" className="hover:text-[#FAFAFA]">
                    Fog Intelligence
                  </Link>
                </li>
                <li>
                  <Link href="/analytics" className="hover:text-[#FAFAFA]">
                    Analytics
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-[#FAFAFA]">System</p>
              <ul className="space-y-1.5 text-[#71717A]">
                <li>
                  <Link href="/notifications" className="hover:text-[#FAFAFA]">
                    Notifications
                  </Link>
                </li>
                <li>
                  <Link href="/settings" className="hover:text-[#FAFAFA]">
                    Settings
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
