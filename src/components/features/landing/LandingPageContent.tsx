"use client";

import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BellRing,
  CloudFog,
  Cpu,
  Database,
  GitBranch,
  Layers,
  Radar,
  ShieldAlert,
  Timer,
  Workflow,
} from "lucide-react";
import type { LandingRescueScenario } from "@/lib/services/operations-data";
import {
  Button,
  Card,
  CardContent,
  DataSourceBadge,
  ProgressIndicator,
  RiskBadge,
} from "@/components/ui";
import { HeroJourneyVisual } from "./HeroJourneyVisual";
import { LandingNavbar } from "./LandingNavbar";
import { LandingRescuePreview } from "./LandingRescuePreview";

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Monitor",
    description:
      "Continuously ingests train progress and winter corridor fog conditions via a clean TrainDataProvider boundary.",
    Icon: Radar,
  },
  {
    step: "02",
    title: "Predict",
    description:
      "Evaluates effective transfer buffers using arrival uncertainty distributions or transparent heuristic scoring.",
    Icon: ShieldAlert,
  },
  {
    step: "03",
    title: "Recover",
    description:
      "Traverses the directed station-train graph to prune impossible transfers and rank feasible alternative itineraries.",
    Icon: GitBranch,
  },
  {
    step: "04",
    title: "Notify",
    description:
      "Surfaces timely risk escalation alerts with concrete departure and buffer guidance before passengers reach the hub.",
    Icon: BellRing,
  },
];

export function LandingPageContent({
  scenarios,
}: {
  scenarios: readonly LandingRescueScenario[];
}) {
  return (
    <div className="min-h-screen bg-[#101827] text-[#F1F5F9]">
      <LandingNavbar />

      <main>
        {/* SECTION 1 — HERO */}
        <section className="relative border-b border-slate-400/15 py-16 sm:py-24">
          <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-6">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-2 rounded-full border border-[#00C2A8]/35 bg-[#00C2A8]/10 px-3 py-1 text-xs font-medium text-[#00C2A8]">
                  <CloudFog className="h-3.5 w-3.5" />
                  FogRoute • Intelligent Winter Journey Recovery
                </span>
              </div>

              <h1 className="text-3xl font-semibold tracking-tight text-[#F1F5F9] sm:text-5xl lg:leading-[1.12]">
                Winter fog shouldn&apos;t decide where your journey ends.
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-[#94A3B8] sm:text-base">
                FogRoute monitors railway disruptions, predicts connection risks
                and helps passengers recover their journeys before a missed
                connection becomes a stranded passenger.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link href="/planner">
                  <Button
                    size="lg"
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Plan Your Journey
                  </Button>
                </Link>
                <a href="#intelligence">
                  <Button variant="secondary" size="lg">
                    Explore the Intelligence
                  </Button>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-2 text-xs text-[#94A3B8]">
                <span>7 Northern &amp; Eastern Hubs</span>
                <span>•</span>
                <span>Asia/Kolkata (IST) Aware</span>
                <span>•</span>
                <span>Deterministic Graph Recovery</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <HeroJourneyVisual />
            </div>
          </div>
        </section>

        {/* SECTION 2 — PROBLEM STATEMENT */}
        <section
          id="problem"
          className="border-b border-slate-400/15 bg-[#131F30]/60 py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-5">
                <p className="text-xs font-semibold tracking-wider text-[#53B8E8] uppercase">
                  The Winter Rail Challenge
                </p>
                <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
                  Why winter fog turns routine transfers into stranded nights
                </h2>
                <p className="text-sm leading-relaxed text-[#94A3B8]">
                  Across Northern and Eastern India&apos;s Gangetic plain,
                  visibility drops below 50 meters before dawn. Single-train
                  status pages tell you a train is late—but never warn you when
                  your onward connection has already collapsed.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
                <Card>
                  <CardContent className="pt-5 space-y-2">
                    <CloudFog className="h-5 w-5 text-amber-400" />
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Winter fog disrupts railway schedules
                    </h3>
                    <p className="text-xs leading-relaxed text-[#94A3B8]">
                      Dense radiation fog forces speed restrictions across
                      Kanpur, Prayagraj, Lucknow, and Delhi approaches.
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="pt-5 space-y-2">
                    <Activity className="h-5 w-5 text-orange-400" />
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Delays propagate across corridors
                    </h3>
                    <p className="text-xs leading-relaxed text-[#94A3B8]">
                      A 45-minute delay leaving Patna compounds into 2+ hours by
                      the time trains hit congested trunk junctions.
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="pt-5 space-y-2">
                    <Timer className="h-5 w-5 text-[#53B8E8]" />
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Connecting trains add hidden uncertainty
                    </h3>
                    <p className="text-xs leading-relaxed text-[#94A3B8]">
                      Station platform transfers require 18–25 minutes—meaning a
                      &ldquo;10-minute layover&rdquo; is already impossible.
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="pt-5 space-y-2">
                    <ShieldAlert className="h-5 w-5 text-rose-400" />
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Passengers discover missed transfers too late
                    </h3>
                    <p className="text-xs leading-relaxed text-[#94A3B8]">
                      By arrival at the junction, alternative trains have often
                      already departed or filled up.
                    </p>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 — HOW FOGROUTE WORKS */}
        <section
          id="how-it-works"
          className="border-b border-slate-400/15 py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold tracking-wider text-[#00C2A8] uppercase">
                How FogRoute Works
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
                Four-stage intelligent journey protection
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              {HOW_IT_WORKS_STEPS.map((item) => {
                const Icon = item.Icon;
                return (
                  <Card key={item.step} className="relative overflow-hidden">
                    <CardContent className="pt-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00C2A8]/30 bg-[#00C2A8]/10 text-[#00C2A8]">
                          <Icon className="h-4 w-4" />
                        </div>
                        <span className="font-mono text-xs font-semibold text-[#53B8E8]">
                          STEP {item.step}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-[#F1F5F9]">
                        {item.title}
                      </h3>
                      <p className="text-xs leading-relaxed text-[#94A3B8]">
                        {item.description}
                      </p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION 4 — PRODUCT INTELLIGENCE */}
        <section
          id="intelligence"
          className="border-b border-slate-400/15 bg-[#131F30]/60 py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 space-y-10">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-semibold tracking-wider text-[#53B8E8] uppercase">
                  Product Intelligence
                </p>
                <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
                  Built for transfer safety, not vanity metrics
                </h2>
              </div>
              <Link href="/dashboard">
                <Button
                  variant="outline"
                  size="sm"
                  rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                >
                  Open Live Command Centre
                </Button>
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {/* 1. Train delay intelligence */}
              <Card>
                <CardContent className="pt-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Train delay intelligence
                    </h3>
                    <DataSourceBadge sourceType="seeded" />
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Tracks scheduled vs. estimated arrival across every stop with
                    explicit winter fog vulnerability profiles.
                  </p>
                  <div className="rounded-lg border border-slate-400/15 bg-[#101827] p-2.5 font-mono text-[11px] text-[#94A3B8]">
                    FR-22401 • BSB → PRYJ •{" "}
                    <span className="text-rose-400">+125m</span>
                  </div>
                </CardContent>
              </Card>

              {/* 2. Connection risk prediction */}
              <Card>
                <CardContent className="pt-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Connection risk prediction
                    </h3>
                    <RiskBadge tier="HIGH" compact />
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Computes calibrated Normal-CDF probabilities when arrival
                    uncertainty exists, and omits probability when data is missing.
                  </p>
                  <ProgressIndicator
                    value={64}
                    tone="high"
                    label="Heuristic / Uncertainty Risk"
                    showValue
                  />
                </CardContent>
              </Card>

              {/* 3. Transfer time assessment */}
              <Card>
                <CardContent className="pt-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Transfer time assessment
                    </h3>
                    <span className="font-mono text-xs text-[#53B8E8]">
                      20m min
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Subtracts station-specific platform transfer requirements
                    from raw layovers to surface true effective buffers.
                  </p>
                  <div className="rounded-lg border border-slate-400/15 bg-[#101827] p-2.5 font-mono text-[11px] text-[#94A3B8]">
                    25m wait − 20m xfer ={" "}
                    <span className="text-amber-300">+5m effective</span>
                  </div>
                </CardContent>
              </Card>

              {/* 4. Dynamic route recovery */}
              <Card>
                <CardContent className="pt-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Dynamic route recovery
                    </h3>
                    <RiskBadge tier="LOW" compact />
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Evaluates directed multi-leg paths across 7 hubs, pruning
                    impossible connections and ranking safe alternatives.
                  </p>
                  <div className="rounded-lg border border-[#00C2A8]/25 bg-[#00C2A8]/10 p-2.5 text-[11px] text-[#00C2A8]">
                    1. FR-12393 Direct (0 xfer) • Score 94.2
                  </div>
                </CardContent>
              </Card>

              {/* 5. Winter fog intelligence */}
              <Card>
                <CardContent className="pt-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Winter fog intelligence
                    </h3>
                    <span className="font-mono text-xs text-rose-300">
                      CNB 42m
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Maps meteorological visibility cutoffs (&lt;50m Severe,
                    &lt;200m Dense) and dewpoint spread onto corridor hubs.
                  </p>
                  <ProgressIndicator
                    value={95}
                    tone="critical"
                    label="Kanpur Fog Density Index"
                    showValue
                  />
                </CardContent>
              </Card>

              {/* 6. Intelligent notifications */}
              <Card>
                <CardContent className="pt-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Intelligent notifications
                    </h3>
                    <BellRing className="h-4 w-4 text-[#00C2A8]" />
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Triggers actionable alerts when effective buffers drop or
                    telemetry turns stale, linking straight to recovery routes.
                  </p>
                  <div className="rounded-lg border border-slate-400/15 bg-[#101827] p-2.5 text-[11px] text-[#F1F5F9]">
                    Switch to FR-12393 before boarding at PNBE →
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        {/* SECTION 5 — JOURNEY RESCUE PREVIEW */}
        <section
          id="rescue-preview"
          className="border-b border-slate-400/15 py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold tracking-wider text-[#00C2A8] uppercase">
                Interactive Journey Rescue Preview
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
                Explore how FogRoute protects threatened connections
              </h2>
              <p className="text-sm text-[#94A3B8]">
                Switch between simulated winter scenarios powered directly by
                FogRoute&apos;s ConnectionRiskEngine and RecoveryEngine.
              </p>
            </div>

            <LandingRescuePreview scenarios={scenarios} />
          </div>
        </section>

        {/* SECTION 6 — TECHNICAL TRUST */}
        <section
          id="architecture"
          className="border-b border-slate-400/15 bg-[#131F30]/60 py-16 sm:py-20"
        >
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold tracking-wider text-[#53B8E8] uppercase">
                Engineering Architecture
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
                Transparent models, clean boundaries, serverless scale
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="pt-5 space-y-2">
                  <Workflow className="h-5 w-5 text-[#00C2A8]" />
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">
                    Event-driven monitoring
                  </h3>
                  <p className="text-xs leading-relaxed text-[#94A3B8]">
                    Designed around Amazon EventBridge schedules and domain
                    events to re-evaluate active journeys asynchronously.
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-5 space-y-2">
                  <Layers className="h-5 w-5 text-[#53B8E8]" />
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">
                    Railway data abstraction
                  </h3>
                  <p className="text-xs leading-relaxed text-[#94A3B8]">
                    All engines consume the TrainDataProvider interface, keeping
                    simulated demo feeds isolated from future live APIs.
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-5 space-y-2">
                  <Cpu className="h-5 w-5 text-amber-400" />
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">
                    Connection intelligence
                  </h3>
                  <p className="text-xs leading-relaxed text-[#94A3B8]">
                    Separates calibrated uncertainty-based probabilities from
                    heuristic risk scores—never fabricating confidence.
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-5 space-y-2">
                  <Database className="h-5 w-5 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">
                    AWS serverless infrastructure
                  </h3>
                  <p className="text-xs leading-relaxed text-[#94A3B8]">
                    Architected for AWS Amplify SSR, AWS Lambda workers, Amazon
                    DynamoDB state, and Amazon EventBridge routing.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        {/* SECTION 7 — FINAL CTA */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto w-full max-w-4xl px-4 text-center sm:px-6">
            <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-4xl">
              Stay ahead of winter fog disruptions
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm text-[#94A3B8] sm:text-base">
              Inspect corridor conditions in the Operations Console or test
              multi-leg winter itineraries in the Journey Planner.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link href="/planner">
                <Button
                  size="lg"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Plan Your Journey
                </Button>
              </Link>
              <Link href="/dashboard">
                <Button variant="secondary" size="lg">
                  Open Operations Console
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-slate-400/15 bg-[#131F30] py-10">
        <div className="mx-auto flex w-full max-w-7xl flex-col justify-between gap-8 px-4 sm:flex-row sm:px-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <CloudFog className="h-4 w-4 text-[#00C2A8]" />
              <span className="text-sm font-semibold text-[#F1F5F9]">
                FogRoute
              </span>
            </div>
            <p className="max-w-xs text-xs text-[#94A3B8]">
              Intelligent Winter Journey Recovery System. Demonstration
              environment using seeded winter-fog railway telemetry.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 text-xs sm:grid-cols-3">
            <div className="space-y-2">
              <p className="font-semibold text-[#F1F5F9]">Operations</p>
              <ul className="space-y-1.5 text-[#94A3B8]">
                <li>
                  <Link href="/dashboard" className="hover:text-[#F1F5F9]">
                    Overview Console
                  </Link>
                </li>
                <li>
                  <Link href="/planner" className="hover:text-[#F1F5F9]">
                    Journey Planner
                  </Link>
                </li>
                <li>
                  <Link href="/trains" className="hover:text-[#F1F5F9]">
                    Train Search
                  </Link>
                </li>
                <li>
                  <Link href="/tracking" className="hover:text-[#F1F5F9]">
                    Live Tracking
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-[#F1F5F9]">Intelligence</p>
              <ul className="space-y-1.5 text-[#94A3B8]">
                <li>
                  <Link href="/risk" className="hover:text-[#F1F5F9]">
                    Connection Risk
                  </Link>
                </li>
                <li>
                  <Link href="/alternatives" className="hover:text-[#F1F5F9]">
                    Alternative Routes
                  </Link>
                </li>
                <li>
                  <Link href="/weather" className="hover:text-[#F1F5F9]">
                    Fog Intelligence
                  </Link>
                </li>
                <li>
                  <Link href="/analytics" className="hover:text-[#F1F5F9]">
                    Analytics
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-[#F1F5F9]">System</p>
              <ul className="space-y-1.5 text-[#94A3B8]">
                <li>
                  <Link href="/notifications" className="hover:text-[#F1F5F9]">
                    Notifications
                  </Link>
                </li>
                <li>
                  <Link href="/settings" className="hover:text-[#F1F5F9]">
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
