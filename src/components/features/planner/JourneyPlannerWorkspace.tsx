"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  GitBranch,
  Scale,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type {
  ItineraryBadge,
  JourneyPlanResult,
  PlannedItinerary,
  TimePreferenceMode,
} from "@/lib/engines";
import type { Station, WeatherObservation } from "@/lib/types";
import {
  CorridorMap,
  type CorridorSegment,
} from "@/components/maps/CorridorMap";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataSourceBadge,
  ElevatedCard,
  EmptyState,
  ErrorState,
  RiskBadge,
  SectionHeader,
  Select,
  SkeletonCard,
  StatusIndicator,
  useToast,
} from "@/components/ui";
import { StationAutocomplete } from "@/components/features/trains/StationAutocomplete";
import {
  buildCsrfHeaders,
  useAuthSession,
} from "@/components/features/auth/AuthContext";
import { ItineraryComparisonPanel } from "./ItineraryComparisonPanel";
import { JourneyTimeline } from "./JourneyTimeline";

const BADGE_CLASSES: Record<ItineraryBadge, string> = {
  Fastest: "border-[#A1A1AA]/35 bg-[#A1A1AA]/10 text-[#A1A1AA]",
  "Most Reliable":
    "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
  "Fewest Transfers":
    "border-[#FAFAFA]/35 bg-[#FAFAFA]/10 text-[#FAFAFA]",
  Balanced: "border-amber-500/35 bg-amber-500/10 text-amber-300",
};

export interface JourneyPlannerWorkspaceProps {
  stations: Station[];
  weatherObservations: WeatherObservation[];
  initialPlan: JourneyPlanResult;
  initialError?: string | null;
}

export function JourneyPlannerWorkspace({
  stations,
  weatherObservations,
  initialPlan,
  initialError = null,
}: JourneyPlannerWorkspaceProps) {
  const { pushToast } = useToast();
  const auth = useAuthSession();

  const [originCode, setOriginCode] = React.useState(
    initialPlan.query.originCode,
  );
  const [destinationCode, setDestinationCode] = React.useState(
    initialPlan.query.destinationCode,
  );
  const [journeyDate, setJourneyDate] = React.useState(
    initialPlan.query.journeyDate,
  );
  const [timeMode, setTimeMode] = React.useState<TimePreferenceMode>(
    initialPlan.query.timePreferenceMode,
  );
  const [preferredTimeHm, setPreferredTimeHm] = React.useState(
    initialPlan.query.preferredTimeHm ?? "05:00",
  );
  const [maxTransfers, setMaxTransfers] = React.useState(
    String(initialPlan.query.maxTransfers),
  );
  const [maxWaitMinutes, setMaxWaitMinutes] = React.useState(
    String(initialPlan.query.maxWaitMinutes),
  );
  const [preferredBufferMinutes, setPreferredBufferMinutes] = React.useState(
    String(initialPlan.query.preferredBufferMinutes),
  );
  const [viaStationCode, setViaStationCode] = React.useState(
    initialPlan.query.viaStationCode ?? "",
  );

  const [planResult, setPlanResult] =
    React.useState<JourneyPlanResult>(initialPlan);
  const [selectedId, setSelectedId] = React.useState<string>(
    initialPlan.itineraries[0]?.itineraryId ?? "",
  );
  const [compareIds, setCompareIds] = React.useState<string[]>(() =>
    initialPlan.itineraries.slice(0, 2).map((i) => i.itineraryId),
  );
  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(
    initialError,
  );
  const [persistenceNote, setPersistenceNote] = React.useState<{
    tone: "success" | "warning" | "auth";
    title: string;
    message: string;
  } | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  const selectedItinerary: PlannedItinerary | null =
    planResult.itineraries.find((i) => i.itineraryId === selectedId) ??
    planResult.itineraries[0] ??
    null;

  const comparedItineraries = React.useMemo(
    () =>
      compareIds
        .map((id) =>
          planResult.itineraries.find((i) => i.itineraryId === id),
        )
        .filter((i): i is PlannedItinerary => Boolean(i)),
    [compareIds, planResult.itineraries],
  );

  async function runPlanSearch(overrides?: {
    originCode?: string;
    destinationCode?: string;
    viaStationCode?: string;
    preferredTimeHm?: string;
  }) {
    const nextOrigin = overrides?.originCode ?? originCode;
    const nextDest = overrides?.destinationCode ?? destinationCode;
    const nextVia = overrides?.viaStationCode ?? viaStationCode;
    const nextTime = overrides?.preferredTimeHm ?? preferredTimeHm;

    if (!nextOrigin || !nextDest) {
      setErrorMessage("Please select both origin and destination stations.");
      return;
    }
    if (nextOrigin === nextDest) {
      setErrorMessage("Origin and destination stations must be different.");
      return;
    }
    if (nextVia && (nextVia === nextOrigin || nextVia === nextDest)) {
      setErrorMessage(
        "Via station must be different from origin and destination.",
      );
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setPersistenceNote(null);

    try {
      const res = await fetch("/api/journeys/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originCode: nextOrigin,
          destinationCode: nextDest,
          journeyDate,
          timePreferenceMode: timeMode,
          preferredTimeHm: nextTime || undefined,
          maxTransfers: Number(maxTransfers),
          maxWaitMinutes: Number(maxWaitMinutes),
          preferredBufferMinutes: Number(preferredBufferMinutes),
          viaStationCode: nextVia || undefined,
        }),
      });

      const json = (await res.json()) as
        | { ok: true; data: JourneyPlanResult }
        | { ok: false; error: { message: string } };

      if (!res.ok || !json.ok) {
        throw new Error(
          !json.ok ? json.error.message : "Failed to plan journey.",
        );
      }

      setPlanResult(json.data);
      setSelectedId(json.data.itineraries[0]?.itineraryId ?? "");
      setCompareIds(
        json.data.itineraries.slice(0, 2).map((i) => i.itineraryId),
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Journey planning request failed",
      );
    } finally {
      setIsLoading(false);
    }
  }

  function handleSwap() {
    setOriginCode(destinationCode);
    setDestinationCode(originCode);
  }

  function toggleCompare(itineraryId: string) {
    setCompareIds((prev) => {
      if (prev.includes(itineraryId)) {
        return prev.filter((id) => id !== itineraryId);
      }
      if (prev.length >= 3) {
        pushToast({
          title: "Comparison Limit Reached",
          description: "Remove one itinerary before comparing another (max 3).",
          tone: "warning",
        });
        return prev;
      }
      return [...prev, itineraryId];
    });
  }

  async function handleSaveJourneyContract() {
    if (!selectedItinerary) return;
    setIsSaving(true);
    setPersistenceNote(null);

    try {
      const res = await fetch("/api/journeys", {
        method: "POST",
        credentials: "same-origin",
        headers: buildCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          itineraryId: selectedItinerary.itineraryId,
          originCode: selectedItinerary.journey.originCode,
          destinationCode: selectedItinerary.journey.destinationCode,
          legs: selectedItinerary.legs.map((l) => ({
            trainNumber: l.trainNumber,
            originCode: l.originCode,
            destinationCode: l.destinationCode,
          })),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { created: boolean; eventId?: string };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.ok) {
        if (res.status === 401) {
          const isAuthNotConfigured =
            json.error?.code === "AUTH_NOT_CONFIGURED";
          const msg =
            json.error?.message ??
            "Sign in with Amazon Cognito to save tracked journeys.";
          setPersistenceNote({
            tone: isAuthNotConfigured ? "warning" : "auth",
            title: isAuthNotConfigured
              ? "Authentication Not Configured"
              : json.error?.code === "SESSION_EXPIRED"
                ? "Session Expired"
                : "Sign-In Required",
            message: msg,
          });
          pushToast({
            title: isAuthNotConfigured
              ? "Authentication Not Configured"
              : "Sign-In Required",
            description: msg,
            tone: "warning",
          });
          return;
        }
        const msg =
          json.error?.message ??
          "AWS DynamoDB persistence is not configured yet.";
        setPersistenceNote({
          tone: "warning",
          title: "Persistence Not Yet Configured",
          message: msg,
        });
        pushToast({
          title: "AWS Persistence Not Yet Configured",
          description: msg,
          tone: "warning",
        });
        return;
      }

      const successMsg = json.data?.created
        ? "Journey saved to Amazon DynamoDB and JourneyTracked event published."
        : "Journey already tracked in Amazon DynamoDB.";
      setPersistenceNote({
        tone: "success",
        title: "Journey Tracked in AWS",
        message: successMsg,
      });
      pushToast({
        title: "Journey Tracked",
        description: successMsg,
        tone: "success",
      });
    } catch {
      setPersistenceNote({
        tone: "warning",
        title: "Persistence Request Failed",
        message: "Unable to reach /api/journeys persistence contract.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  const mapSegments: CorridorSegment[] = React.useMemo(() => {
    if (!selectedItinerary) return [];
    return selectedItinerary.legs.map((leg, idx) => {
      const riskAfter = selectedItinerary.connectionRisks[idx];
      const status: CorridorSegment["status"] =
        leg.estimatedDelayMinutes >= 60 || riskAfter?.riskTier === "CRITICAL"
          ? "high-risk"
          : leg.estimatedDelayMinutes >= 25 || riskAfter?.riskTier === "HIGH"
            ? "disrupted"
            : "normal";

      return {
        id: `selected-${leg.legId}`,
        label: `Leg ${idx + 1}: ${leg.trainNumber} (${leg.originCode} → ${leg.destinationCode})`,
        stationCodes: [leg.originCode, leg.destinationCode],
        status,
      };
    });
  }, [selectedItinerary]);

  return (
    <div className="space-y-6">
      {/* Demo Environment Banner */}
      <div className="flex flex-col justify-between gap-2 rounded-xl border border-[#A1A1AA]/30 bg-[#111113] px-4 py-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2.5">
          <StatusIndicator status="SIMULATED" />
          <span className="text-xs font-semibold text-[#FAFAFA]">
            DEMONSTRATION ENVIRONMENT — SIMULATED TRAIN TELEMETRY
          </span>
        </div>
        <DataSourceBadge sourceType="seeded" isSimulated />
      </div>

      {/* A. Journey Input Panel */}
      <Card className="border-[#27272A] bg-[#111113] p-5 sm:p-6">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#FAFAFA]">
              Intelligent Multi-Leg Journey Planner
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Discovers feasible direct &amp; connecting itineraries, prunes
              impossible layovers, and evaluates transfer risk via
              ConnectionRiskEngine.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setOriginCode("PNBE");
                setDestinationCode("NDLS");
                setViaStationCode("");
                setPreferredTimeHm("05:00");
                void runPlanSearch({
                  originCode: "PNBE",
                  destinationCode: "NDLS",
                  viaStationCode: "",
                  preferredTimeHm: "05:00",
                });
              }}
              className="rounded-full border border-[#27272A] bg-[#09090B] px-2.5 py-1 text-[11px] text-[#A1A1AA] hover:border-[#FAFAFA]/50 hover:text-[#FAFAFA] cursor-pointer"
            >
              PNBE → NDLS
            </button>
            <button
              type="button"
              onClick={() => {
                setOriginCode("GAYA");
                setDestinationCode("NDLS");
                setViaStationCode("");
                setPreferredTimeHm("05:30");
                void runPlanSearch({
                  originCode: "GAYA",
                  destinationCode: "NDLS",
                  viaStationCode: "",
                  preferredTimeHm: "05:30",
                });
              }}
              className="rounded-full border border-[#27272A] bg-[#09090B] px-2.5 py-1 text-[11px] text-[#A1A1AA] hover:border-[#FAFAFA]/50 hover:text-[#FAFAFA] cursor-pointer"
            >
              GAYA → NDLS
            </button>
            <button
              type="button"
              onClick={() => {
                setOriginCode("PNBE");
                setDestinationCode("NDLS");
                setViaStationCode("LKO");
                setPreferredTimeHm("05:00");
                void runPlanSearch({
                  originCode: "PNBE",
                  destinationCode: "NDLS",
                  viaStationCode: "LKO",
                  preferredTimeHm: "05:00",
                });
              }}
              className="rounded-full border border-[#27272A] bg-[#09090B] px-2.5 py-1 text-[11px] text-[#A1A1AA] hover:border-[#FAFAFA]/50 hover:text-[#FAFAFA] cursor-pointer"
            >
              PNBE → NDLS via LKO
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runPlanSearch();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
            <div className="md:col-span-3">
              <StationAutocomplete
                label="Origin Station"
                stations={stations}
                value={originCode}
                onChange={setOriginCode}
              />
            </div>

            <div className="flex items-center justify-center md:col-span-1">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={handleSwap}
                aria-label="Swap origin and destination"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </Button>
            </div>

            <div className="md:col-span-3">
              <StationAutocomplete
                label="Destination Station"
                stations={stations}
                value={destinationCode}
                onChange={setDestinationCode}
              />
            </div>

            <div className="md:col-span-3">
              <StationAutocomplete
                label="Optional Via Station"
                stations={stations}
                value={viaStationCode}
                onChange={setViaStationCode}
                placeholder="Any intermediate hub"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="planner-date"
                className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
              >
                Journey Date
              </label>
              <input
                id="planner-date"
                type="date"
                value={journeyDate}
                onChange={(e) => setJourneyDate(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#27272A] bg-[#18181B] px-3 text-sm text-[#FAFAFA] focus:border-[#FAFAFA]/60 focus:outline-none focus:ring-2 focus:ring-[#FAFAFA]/25"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
            <Select
              label="Time Constraint"
              value={timeMode}
              onChange={(e) =>
                setTimeMode(e.target.value as TimePreferenceMode)
              }
              options={[
                { value: "DEPART_AFTER", label: "Depart After" },
                { value: "ARRIVE_BY", label: "Arrive By" },
              ]}
            />

            <div>
              <label
                htmlFor="planner-time"
                className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
              >
                Preferred Time (IST)
              </label>
              <input
                id="planner-time"
                type="time"
                value={preferredTimeHm}
                onChange={(e) => setPreferredTimeHm(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#27272A] bg-[#18181B] px-3 text-sm text-[#FAFAFA] focus:border-[#FAFAFA]/60 focus:outline-none focus:ring-2 focus:ring-[#FAFAFA]/25"
              />
            </div>

            <Select
              label="Max Transfers"
              value={maxTransfers}
              onChange={(e) => setMaxTransfers(e.target.value)}
              options={[
                { value: "0", label: "Direct only (0)" },
                { value: "1", label: "Up to 1 transfer" },
                { value: "2", label: "Up to 2 transfers" },
                { value: "3", label: "Up to 3 transfers" },
              ]}
            />

            <Select
              label="Max Layover Wait"
              value={maxWaitMinutes}
              onChange={(e) => setMaxWaitMinutes(e.target.value)}
              options={[
                { value: "120", label: "2 hours (120m)" },
                { value: "240", label: "4 hours (240m)" },
                { value: "360", label: "6 hours (360m)" },
                { value: "540", label: "9 hours (540m)" },
              ]}
            />

            <Select
              label="Preferred Buffer"
              value={preferredBufferMinutes}
              onChange={(e) => setPreferredBufferMinutes(e.target.value)}
              options={[
                { value: "15", label: "15 minutes" },
                { value: "20", label: "20 minutes" },
                { value: "30", label: "30 minutes" },
                { value: "45", label: "45 minutes" },
                { value: "60", label: "60 minutes" },
              ]}
            />

            <Button
              type="submit"
              isLoading={isLoading}
              className="h-9 w-full"
              leftIcon={<Sparkles className="h-4 w-4" />}
            >
              Find Safe Routes
            </Button>
          </div>
        </form>
      </Card>

      {errorMessage && (
        <ErrorState
          title="Journey Planning Error"
          message={errorMessage}
          onRetry={() => void runPlanSearch()}
        />
      )}

      {/* Results Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A1A1AA]">
        <span>
          <strong className="text-[#FAFAFA]">
            {planResult.itineraries.length} feasible itinerary
            {planResult.itineraries.length === 1 ? "" : " options"}
          </strong>{" "}
          from {planResult.originStation.code} to{" "}
          {planResult.destinationStation.code}
          {planResult.excludedImpossibleCount > 0 &&
            ` (${planResult.excludedImpossibleCount} impossible transfer paths excluded)`}
        </span>
        <span>Evaluated via JourneyPlannerEngine + ConnectionRiskEngine</span>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : planResult.itineraries.length === 0 ? (
        <EmptyState
          title="No feasible itineraries found"
          description="All candidate connections either violated minimum station transfer times or exceeded your max transfers/time window. Try relaxing max transfers, increasing wait time, or clearing the via station."
        />
      ) : (
        <>
          {/* C. Candidate Itineraries */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {planResult.itineraries.map((itin) => {
              const selected =
                selectedItinerary?.itineraryId === itin.itineraryId;
              const inCompare = compareIds.includes(itin.itineraryId);

              return (
                <Card
                  key={itin.itineraryId}
                  interactive
                  className={
                    selected ? "border-[#FAFAFA] bg-[#18181B]" : undefined
                  }
                >
                  <CardContent className="p-4 sm:p-5 space-y-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {itin.badges.map((badge) => (
                            <span
                              key={badge}
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${BADGE_CLASSES[badge]}`}
                            >
                              {badge}
                            </span>
                          ))}
                        </div>
                        <p className="font-mono text-sm font-semibold text-[#FAFAFA]">
                          {itin.legs.map((l) => l.trainNumber).join(" → ")}
                        </p>
                        <p className="text-xs text-[#A1A1AA]">
                          {itin.stopSequenceAllLegs.join(" • ")}
                        </p>
                      </div>
                      <RiskBadge tier={itin.worstRiskTier} />
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#27272A] bg-[#09090B] p-3 text-xs sm:grid-cols-4">
                      <div>
                        <span className="block text-[10px] text-[#A1A1AA]">
                          Departure
                        </span>
                        <span className="font-mono font-semibold text-[#FAFAFA]">
                          {itin.scheduledDepartureIst}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#A1A1AA]">
                          Est. Arrival
                        </span>
                        <span className="font-mono font-semibold text-amber-300">
                          {itin.estimatedArrivalIst.replace("18 Dec 2026, ", "")}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#A1A1AA]">
                          Duration
                        </span>
                        <span className="font-mono font-semibold text-[#FAFAFA]">
                          {Math.floor(itin.totalDurationMinutes / 60)}h{" "}
                          {itin.totalDurationMinutes % 60}m
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#A1A1AA]">
                          Eff. Buffer
                        </span>
                        <span className="font-mono font-semibold text-[#FAFAFA]">
                          {itin.minEffectiveBufferMinutes === null
                            ? "Direct"
                            : `+${Math.round(itin.minEffectiveBufferMinutes)}m`}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-[#A1A1AA]">
                      {itin.recommendationExplanation}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[#A1A1AA]">
                        Freshness: {itin.freshnessStatus} • Confidence:{" "}
                        {itin.dataConfidence}
                      </span>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant={inCompare ? "secondary" : "ghost"}
                          size="sm"
                          onClick={() => toggleCompare(itin.itineraryId)}
                          leftIcon={<Scale className="h-3.5 w-3.5" />}
                        >
                          {inCompare ? "Comparing" : "Compare"}
                        </Button>
                        <Button
                          type="button"
                          variant={selected ? "primary" : "outline"}
                          size="sm"
                          onClick={() => setSelectedId(itin.itineraryId)}
                        >
                          {selected ? "Selected" : "Inspect"}
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* G. Comparison Panel */}
          <ItineraryComparisonPanel
            itineraries={comparedItineraries}
            onRemove={(id) =>
              setCompareIds((prev) => prev.filter((item) => item !== id))
            }
            onSelect={(id) => setSelectedId(id)}
          />

          {/* D + E + F + H. Selected Itinerary Deep-Dive */}
          {selectedItinerary && (
            <div className="space-y-6">
              <SectionHeader
                title={`Selected Itinerary: ${selectedItinerary.legs.map((l) => l.trainNumber).join(" → ")}`}
                subtitle="Interactive leg timeline, ConnectionRiskEngine breakdown, and dynamic route map"
                badge={<RiskBadge tier={selectedItinerary.worstRiskTier} />}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      isLoading={isSaving}
                      onClick={handleSaveJourneyContract}
                      leftIcon={<BookmarkCheck className="h-3.5 w-3.5" />}
                    >
                      Save Journey (AWS Contract)
                    </Button>
                    {selectedItinerary.worstRiskTier !== "LOW" && (
                      <Link href="/alternatives">
                        <Button
                          size="sm"
                          leftIcon={<GitBranch className="h-3.5 w-3.5" />}
                          rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                        >
                          Recovery Options
                        </Button>
                      </Link>
                    )}
                  </div>
                }
              />

              {persistenceNote && (
                <div
                  role="status"
                  className={
                    persistenceNote.tone === "success"
                      ? "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs text-emerald-200"
                      : "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200"
                  }
                >
                  <div className="flex items-start gap-2.5">
                    {persistenceNote.tone === "success" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    )}
                    <div>
                      <p className="font-semibold">{persistenceNote.title}</p>
                      <p className="mt-0.5 opacity-90">
                        {persistenceNote.message}
                      </p>
                    </div>
                  </div>
                  {persistenceNote.tone === "auth" && auth.authConfigured && (
                    <Button
                      size="sm"
                      onClick={() => auth.signIn("/planner")}
                    >
                      Sign In with Cognito
                    </Button>
                  )}
                </div>
              )}

              {/* E. Journey Timeline */}
              <Card>
                <CardHeader>
                  <CardTitle>Interactive Journey Timeline</CardTitle>
                  <CardDescription>
                    Click any train leg to expand scheduled vs. projected
                    timings and data provenance
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <JourneyTimeline
                    legs={selectedItinerary.legs}
                    connections={selectedItinerary.connections}
                    connectionRisks={selectedItinerary.connectionRisks}
                  />
                </CardContent>
              </Card>

              {/* D. Connection Intelligence + F. Route Map */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                <ElevatedCard className="xl:col-span-6">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[#FAFAFA]" />
                      Connection Intelligence
                    </CardTitle>
                    <CardDescription>
                      Evaluated directly via evaluateJourneyConnections
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {selectedItinerary.connectionRisks.length === 0 ? (
                      <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                        <div>
                          <p className="text-sm font-semibold text-emerald-200">
                            Direct Service — Zero Transfer Risk
                          </p>
                          <p className="mt-1 text-xs text-emerald-200/80">
                            Single-train itinerary eliminates intermediate
                            platform transfer exposure.
                          </p>
                        </div>
                      </div>
                    ) : (
                      selectedItinerary.connectionRisks.map((risk, idx) => {
                        const conn = selectedItinerary.connections[idx];
                        return (
                          <div
                            key={risk.connectionId}
                            className="space-y-3 rounded-xl border border-[#27272A] bg-[#111113] p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-xs font-semibold text-[#FAFAFA]">
                                  Transfer at{" "}
                                  {conn?.transferWindow.transferStationName ??
                                    conn?.transferStationCode}
                                </p>
                                <p className="text-[11px] text-[#A1A1AA]">
                                  Freshness: {risk.dataFreshnessStatus}
                                </p>
                              </div>
                              <RiskBadge tier={risk.riskTier} />
                            </div>

                            <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#27272A] bg-[#09090B] p-2.5 text-xs">
                              <div>
                                <span className="block text-[10px] text-[#A1A1AA]">
                                  Eff. Buffer
                                </span>
                                <span className="font-mono font-semibold text-[#FAFAFA]">
                                  +{risk.effectiveTransferBufferMinutes}m
                                </span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-[#A1A1AA]">
                                  Success Prob.
                                </span>
                                <span className="font-mono font-semibold text-[#A1A1AA]">
                                  {risk.probabilityBasis ===
                                    "UNCERTAINTY_DISTRIBUTION" &&
                                  risk.connectionSuccessProbability !== null
                                    ? `${Math.round(risk.connectionSuccessProbability * 100)}%`
                                    : "Heuristic only"}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-[#A1A1AA]">
                                  Heuristic Risk
                                </span>
                                <span className="font-mono font-semibold text-[#FAFAFA]">
                                  {risk.heuristicRiskScore}/100
                                </span>
                              </div>
                            </div>

                            <p className="text-xs leading-relaxed text-[#A1A1AA]">
                              {risk.explanation}
                            </p>

                            <div className="space-y-1.5">
                              {risk.factors.map((factor) => (
                                <div
                                  key={factor.code}
                                  className="flex items-start justify-between gap-2 rounded-lg bg-[#09090B]/70 px-2.5 py-1.5 text-[11px]"
                                >
                                  <span className="font-medium text-[#FAFAFA]">
                                    {factor.label}
                                  </span>
                                  <span className="text-right text-[#A1A1AA]">
                                    {factor.detail}
                                  </span>
                                </div>
                              ))}
                            </div>

                            <p className="flex items-center gap-1.5 text-xs font-medium text-[#FAFAFA]">
                              <Clock className="h-3.5 w-3.5 shrink-0" />
                              {risk.recommendedAction}
                            </p>
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </ElevatedCard>

                {/* F. Dynamic Route Map */}
                <Card className="xl:col-span-6">
                  <CardHeader>
                    <CardTitle>Selected Itinerary Route Map</CardTitle>
                    <CardDescription>
                      Highlights origin, transfer hubs, destination, and leg
                      disruption severity (not live train GPS)
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <CorridorMap
                      stations={stations}
                      segments={mapSegments}
                      weatherObservations={weatherObservations}
                      heightClass="h-[380px]"
                    />
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
