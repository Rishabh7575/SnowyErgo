"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpDown,
  Clock,
  CloudFog,
  History,
  Map as MapIcon,
  RotateCcw,
  Search,
  TrainFront,
} from "lucide-react";
import type { WeatherObservation } from "@/lib/types";
import type {
  TrainSearchResponseData,
  TrainSearchResultItem,
  TrainSortField,
} from "@/lib/services/train-search-service";
import { FOG_SEVERITY_STYLES } from "@/lib/design/tokens";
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
  EmptyState,
  ErrorState,
  SearchInput,
  Select,
  SkeletonCard,
  StatusIndicator,
} from "@/components/ui";
import { StationAutocomplete } from "./StationAutocomplete";

interface RecentTrainSearch {
  id: string;
  label: string;
  q?: string;
  origin?: string;
  destination?: string;
  date?: string;
}

const RECENT_SEARCHES_KEY = "fogroute.recent-train-searches";
const RECENT_EVENT = "fogroute-recent-searches-change";
const PAGE_SIZE = 5;

function subscribeRecent(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(RECENT_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(RECENT_EVENT, cb);
  };
}

let cachedRawRecent: string | null = null;
let cachedParsedRecent: RecentTrainSearch[] = [];

function getRecentSnapshot(): RecentTrainSearch[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (raw === cachedRawRecent) return cachedParsedRecent;
    cachedRawRecent = raw;
    cachedParsedRecent = raw ? (JSON.parse(raw) as RecentTrainSearch[]) : [];
    return cachedParsedRecent;
  } catch {
    return [];
  }
}

const EMPTY_RECENT: RecentTrainSearch[] = [];
function getRecentServerSnapshot(): RecentTrainSearch[] {
  return EMPTY_RECENT;
}

function saveRecentSearch(entry: RecentTrainSearch) {
  try {
    const current = getRecentSnapshot();
    const deduped = [entry, ...current.filter((item) => item.id !== entry.id)].slice(
      0,
      4,
    );
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(deduped));
    window.dispatchEvent(new Event(RECENT_EVENT));
  } catch {
    // Ignore storage failures
  }
}

const STATUS_STYLES: Record<
  TrainSearchResultItem["statusCode"],
  { label: string; badgeClass: string }
> = {
  ON_TIME: {
    label: "On Time (Sim)",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  SCHEDULED: {
    label: "Scheduled (Sim)",
    badgeClass: "border-slate-400/30 bg-slate-800 text-slate-300",
  },
  SLIGHT_DELAY: {
    label: "Slight Delay (Sim)",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  },
  MODERATE_DELAY: {
    label: "Moderate Delay (Sim)",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  HEAVY_DELAY: {
    label: "Heavy Delay (Sim)",
    badgeClass: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  },
  FOG_DIVERTED: {
    label: "Fog Diverted (Sim)",
    badgeClass: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  },
  CANCELLED: {
    label: "Cancelled (Sim)",
    badgeClass: "border-rose-500/40 bg-rose-500/20 text-rose-200",
  },
};

export interface TrainSearchWorkspaceProps {
  initialData: TrainSearchResponseData;
  weatherObservations: WeatherObservation[];
  initialError?: string | null;
}

export function TrainSearchWorkspace({
  initialData,
  weatherObservations,
  initialError = null,
}: TrainSearchWorkspaceProps) {
  const router = useRouter();
  const [data, setData] = React.useState<TrainSearchResponseData>(initialData);
  const [q, setQ] = React.useState(initialData.query.q ?? "");
  const [origin, setOrigin] = React.useState(initialData.query.origin ?? "");
  const [destination, setDestination] = React.useState(
    initialData.query.destination ?? "",
  );
  const [date, setDate] = React.useState(
    initialData.query.date ?? "2026-12-18",
  );
  const [corridorId, setCorridorId] = React.useState(
    initialData.query.corridorId ?? "",
  );
  const [status, setStatus] = React.useState<string>(
    initialData.query.status ?? "ALL",
  );
  const [sortBy, setSortBy] = React.useState<TrainSortField>(
    initialData.query.sortBy ?? "departure",
  );
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">(
    initialData.query.sortDir ?? "asc",
  );

  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(
    initialError,
  );
  const [previewTrainId, setPreviewTrainId] = React.useState<string | null>(
    initialData.trains[0]?.trainId ?? null,
  );
  const [page, setPage] = React.useState(1);

  const recentSearches = React.useSyncExternalStore(
    subscribeRecent,
    getRecentSnapshot,
    getRecentServerSnapshot,
  );

  const executeSearch = React.useCallback(
    async (overrides?: {
      q?: string;
      origin?: string;
      destination?: string;
      date?: string;
      corridorId?: string;
      status?: string;
      sortBy?: TrainSortField;
      sortDir?: "asc" | "desc";
      recordRecent?: boolean;
    }) => {
      const nextQ = overrides?.q ?? q;
      const nextOrigin = overrides?.origin ?? origin;
      const nextDestination = overrides?.destination ?? destination;
      const nextDate = overrides?.date ?? date;
      const nextCorridorId = overrides?.corridorId ?? corridorId;
      const nextStatus = overrides?.status ?? status;
      const nextSortBy = overrides?.sortBy ?? sortBy;
      const nextSortDir = overrides?.sortDir ?? sortDir;

      if (nextOrigin && nextDestination && nextOrigin === nextDestination) {
        setErrorMessage("Origin and destination stations must be different.");
        return;
      }

      setIsLoading(true);
      setErrorMessage(null);

      const params = new URLSearchParams();
      if (nextQ.trim()) params.set("q", nextQ.trim());
      if (nextOrigin) params.set("origin", nextOrigin);
      if (nextDestination) params.set("destination", nextDestination);
      if (nextDate) params.set("date", nextDate);
      if (nextCorridorId) params.set("corridorId", nextCorridorId);
      if (nextStatus && nextStatus !== "ALL") params.set("status", nextStatus);
      params.set("sortBy", nextSortBy);
      params.set("sortDir", nextSortDir);

      try {
        const res = await fetch(`/api/trains/search?${params.toString()}`);
        const json = (await res.json()) as
          | { ok: true; data: TrainSearchResponseData }
          | { ok: false; error: { message: string } };

        if (!res.ok || !json.ok) {
          throw new Error(
            !json.ok ? json.error.message : "Failed to search corridor trains.",
          );
        }

        setData(json.data);
        setPage(1);
        setPreviewTrainId(json.data.trains[0]?.trainId ?? null);
        router.replace(`/trains?${params.toString()}`, { scroll: false });

        if (
          overrides?.recordRecent &&
          (nextQ.trim() || nextOrigin || nextDestination)
        ) {
          const label =
            nextOrigin || nextDestination
              ? `${nextOrigin || "Any"} → ${nextDestination || "Any"}${nextQ.trim() ? ` (${nextQ.trim()})` : ""}`
              : nextQ.trim();
          saveRecentSearch({
            id: `${nextQ.trim()}|${nextOrigin}|${nextDestination}`,
            label,
            q: nextQ.trim() || undefined,
            origin: nextOrigin || undefined,
            destination: nextDestination || undefined,
            date: nextDate,
          });
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : "Unexpected search error",
        );
      } finally {
        setIsLoading(false);
      }
    },
    [q, origin, destination, date, corridorId, status, sortBy, sortDir, router],
  );

  function handleSwapStations() {
    setOrigin(destination);
    setDestination(origin);
  }

  function handleClearFilters() {
    setQ("");
    setOrigin("");
    setDestination("");
    setDate("2026-12-18");
    setCorridorId("");
    setStatus("ALL");
    setSortBy("departure");
    setSortDir("asc");
    void executeSearch({
      q: "",
      origin: "",
      destination: "",
      date: "2026-12-18",
      corridorId: "",
      status: "ALL",
      sortBy: "departure",
      sortDir: "asc",
    });
  }

  const totalPages = Math.max(1, Math.ceil(data.trains.length / PAGE_SIZE));
  const pagedTrains = React.useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return data.trains.slice(start, start + PAGE_SIZE);
  }, [data.trains, page]);

  const previewTrain =
    data.trains.find((t) => t.trainId === previewTrainId) ??
    pagedTrains[0] ??
    null;

  const mapSegments: CorridorSegment[] = React.useMemo(() => {
    if (!previewTrain) return [];
    const segStatus: CorridorSegment["status"] =
      previewTrain.delayMinutes >= 60
        ? "high-risk"
        : previewTrain.delayMinutes >= 25
          ? "disrupted"
          : "normal";

    return [
      {
        id: `preview-${previewTrain.trainId}`,
        label: `${previewTrain.trainNumber} — ${previewTrain.trainName}`,
        stationCodes: previewTrain.stopCodes,
        status: segStatus,
      },
    ];
  }, [previewTrain]);

  const hasActiveFilters = Boolean(
    q.trim() ||
      origin ||
      destination ||
      corridorId ||
      (status && status !== "ALL"),
  );

  return (
    <div className="space-y-6">
      {/* Honest Demo Banner */}
      <div className="flex flex-col justify-between gap-2 rounded-xl border border-[#53B8E8]/30 bg-[#131F30] px-4 py-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2.5">
          <StatusIndicator status="SIMULATED" />
          <span className="text-xs font-semibold text-[#F1F5F9]">
            DEMONSTRATION ENVIRONMENT — SIMULATED TRAIN TELEMETRY
          </span>
        </div>
        <DataSourceBadge sourceType="seeded" isSimulated />
      </div>

      {/* 1. Search Hero */}
      <Card className="border-slate-400/20 bg-gradient-to-br from-[#131F30] via-[#131F30] to-[#19283A] p-5 sm:p-6">
        <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#F1F5F9]">
              Discover Corridor Trains &amp; Fog Exposure
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Search simulated winter schedules across Northern &amp; Eastern
              Indian junctions. No ticket booking or live IRCTC claims.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeSearch({ recordRecent: true });
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
            <div className="md:col-span-3">
              <label className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
                Train Number or Name
              </label>
              <SearchInput
                value={q}
                onChange={setQ}
                placeholder="e.g. FR-22401, Rajdhani"
                aria-label="Train number or name"
              />
            </div>

            <div className="md:col-span-3">
              <StationAutocomplete
                label="Origin Station"
                stations={data.stations}
                value={origin}
                onChange={setOrigin}
                placeholder="From station (e.g. PNBE)"
              />
            </div>

            <div className="flex items-center justify-center md:col-span-1">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={handleSwapStations}
                aria-label="Swap origin and destination"
                title="Swap origin and destination"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </Button>
            </div>

            <div className="md:col-span-3">
              <StationAutocomplete
                label="Destination Station"
                stations={data.stations}
                value={destination}
                onChange={setDestination}
                placeholder="To station (e.g. NDLS)"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="train-search-date"
                className="mb-1.5 block text-xs font-medium text-[#94A3B8]"
              >
                Journey Date
              </label>
              <input
                id="train-search-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-400/20 bg-[#19283A] px-3 text-sm text-[#F1F5F9] focus:border-[#00C2A8]/60 focus:outline-none focus:ring-2 focus:ring-[#00C2A8]/25"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {recentSearches.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8]">
                  <History className="h-3.5 w-3.5" />
                  Recent:
                </span>
              )}
              {recentSearches.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setQ(item.q ?? "");
                    setOrigin(item.origin ?? "");
                    setDestination(item.destination ?? "");
                    if (item.date) setDate(item.date);
                    void executeSearch({
                      q: item.q ?? "",
                      origin: item.origin ?? "",
                      destination: item.destination ?? "",
                      date: item.date ?? date,
                    });
                  }}
                  className="rounded-full border border-slate-400/20 bg-[#101827] px-2.5 py-1 text-[11px] text-[#94A3B8] transition-colors hover:border-[#00C2A8]/40 hover:text-[#F1F5F9] cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearFilters}
                  leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                >
                  Clear Filters
                </Button>
              )}
              <Button
                type="submit"
                isLoading={isLoading}
                leftIcon={<Search className="h-4 w-4" />}
              >
                Search Trains
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {/* Filter & Sort Controls */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-400/15 bg-[#131F30] p-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
          <span className="font-semibold text-[#F1F5F9]">
            {data.totalCount} train{data.totalCount === 1 ? "" : "s"} found
          </span>
          <span>•</span>
          <span>Timetable date {date} (IST)</span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:items-center">
          <Select
            aria-label="Filter by corridor"
            value={corridorId}
            onChange={(e) => {
              setCorridorId(e.target.value);
              void executeSearch({ corridorId: e.target.value });
            }}
            options={[
              { value: "", label: "All Corridors" },
              ...data.corridors.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />

          <Select
            aria-label="Filter by operating status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              void executeSearch({ status: e.target.value });
            }}
            options={[
              { value: "ALL", label: "All Statuses" },
              { value: "ON_TIME", label: "On Time (Sim)" },
              { value: "SLIGHT_DELAY", label: "Slight Delay (Sim)" },
              { value: "MODERATE_DELAY", label: "Moderate Delay (Sim)" },
              { value: "HEAVY_DELAY", label: "Heavy Delay (Sim)" },
            ]}
          />

          <div className="flex items-center gap-2">
            <Select
              aria-label="Sort results by"
              value={sortBy}
              onChange={(e) => {
                const next = e.target.value as TrainSortField;
                setSortBy(next);
                void executeSearch({ sortBy: next });
              }}
              options={[
                { value: "departure", label: "Sort: Departure" },
                { value: "arrival", label: "Sort: Est. Arrival" },
                { value: "duration", label: "Sort: Duration" },
                { value: "delay", label: "Sort: Delay" },
              ]}
            />
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={() => {
                const nextDir = sortDir === "asc" ? "desc" : "asc";
                setSortDir(nextDir);
                void executeSearch({ sortDir: nextDir });
              }}
              aria-label={`Sort direction: ${sortDir}`}
              title={`Sort ${sortDir === "asc" ? "ascending" : "descending"}`}
            >
              <ArrowUpDown className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {errorMessage && (
        <ErrorState
          title="Search validation error"
          message={errorMessage}
          onRetry={() => void executeSearch()}
        />
      )}

      {/* Results + Map Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-7 min-w-0">
          {isLoading ? (
            <div className="space-y-3">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : data.trains.length === 0 ? (
            <EmptyState
              title="No trains match your search"
              description="Try swapping stations, clearing the corridor/status filters, or searching across all 7 Northern & Eastern winter hubs."
              action={
                <Button variant="secondary" size="sm" onClick={handleClearFilters}>
                  Reset All Filters
                </Button>
              }
            />
          ) : (
            <>
              <div className="space-y-3">
                {pagedTrains.map((train) => {
                  const statusMeta = STATUS_STYLES[train.statusCode];
                  const fogMeta = FOG_SEVERITY_STYLES[train.worstFogSeverity];
                  const isPreviewed = previewTrain?.trainId === train.trainId;

                  return (
                    <Card
                      key={train.trainId}
                      interactive
                      className={
                        isPreviewed ? "border-[#00C2A8]/50 bg-[#162438]" : undefined
                      }
                    >
                      <CardContent className="p-4 sm:p-5">
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/trains/${encodeURIComponent(train.trainId)}`}
                                className="font-mono text-xs font-semibold text-[#53B8E8] hover:underline"
                              >
                                {train.trainNumber}
                              </Link>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
                              >
                                {statusMeta.label}
                              </span>
                              <DataSourceBadge
                                sourceType={train.sourceType}
                                isSimulated={train.isSimulated}
                              />
                            </div>
                            <Link
                              href={`/trains/${encodeURIComponent(train.trainId)}`}
                              className="block text-base font-semibold text-[#F1F5F9] hover:text-[#00C2A8]"
                            >
                              {train.trainName}
                            </Link>
                            <p className="text-xs text-[#94A3B8]">
                              {train.corridorName}
                            </p>
                          </div>

                          <div className="text-left sm:text-right">
                            <p
                              className={
                                train.delayMinutes >= 60
                                  ? "font-mono text-sm font-semibold text-rose-400"
                                  : train.delayMinutes >= 30
                                    ? "font-mono text-sm font-semibold text-amber-300"
                                    : "font-mono text-sm font-semibold text-emerald-300"
                              }
                            >
                              +{train.delayMinutes}m delay
                            </p>
                            <p className="text-[11px] text-[#94A3B8]">
                              Freshness: {train.freshnessLabel}
                            </p>
                          </div>
                        </div>

                        {/* Schedule Strip */}
                        <div className="mt-4 grid grid-cols-3 gap-3 rounded-xl border border-slate-400/15 bg-[#101827] p-3 text-xs">
                          <div>
                            <p className="font-mono font-semibold text-[#F1F5F9]">
                              {train.originCode}
                            </p>
                            <p className="text-[11px] text-[#94A3B8]">
                              Dep {train.scheduledDepartureIst}
                            </p>
                            <p className="text-[10px] text-[#53B8E8]">
                              Est {train.estimatedDepartureIst}
                            </p>
                          </div>

                          <div className="flex flex-col items-center justify-center text-center">
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#F1F5F9]">
                              <Clock className="h-3 w-3 text-[#00C2A8]" />
                              {Math.floor(train.durationMinutes / 60)}h{" "}
                              {train.durationMinutes % 60}m
                            </span>
                            <span className="text-[10px] text-[#94A3B8]">
                              {train.intermediateStopsCount} intermediate stop
                              {train.intermediateStopsCount === 1 ? "" : "s"}
                            </span>
                          </div>

                          <div className="text-right">
                            <p className="font-mono font-semibold text-[#F1F5F9]">
                              {train.destinationCode}
                            </p>
                            <p className="text-[11px] text-[#94A3B8]">
                              Arr {train.scheduledArrivalIst}
                            </p>
                            <p className="text-[10px] text-amber-300">
                              Est {train.estimatedArrivalIst}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${fogMeta.badgeClass}`}
                          >
                            <CloudFog className="h-3 w-3" />
                            Corridor Fog: {fogMeta.label}
                          </span>

                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setPreviewTrainId(train.trainId)}
                              leftIcon={<MapIcon className="h-3.5 w-3.5" />}
                            >
                              {isPreviewed ? "On Map" : "Highlight Map"}
                            </Button>
                            <Link
                              href={`/trains/${encodeURIComponent(train.trainId)}`}
                            >
                              <Button
                                variant="secondary"
                                size="sm"
                                rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                              >
                                Train Profile
                              </Button>
                            </Link>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between rounded-xl border border-slate-400/15 bg-[#131F30] px-4 py-2.5 text-xs">
                  <span className="text-[#94A3B8]">
                    Page {page} of {totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Route Map Preview Panel */}
        <div className="xl:col-span-5 min-w-0">
          <Card className="xl:sticky xl:top-20">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <TrainFront className="h-4 w-4 text-[#00C2A8]" />
                  {previewTrain
                    ? `${previewTrain.trainNumber} Route Overlay`
                    : "Corridor Route Map"}
                </CardTitle>
                <DataSourceBadge sourceType="seeded" isSimulated />
              </div>
              <CardDescription>
                {previewTrain
                  ? `${previewTrain.stopCodes.join(" → ")} • Approximate corridor visualization (not live GPS)`
                  : "Select a train result to highlight its station corridor"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <CorridorMap
                stations={data.stations}
                segments={mapSegments}
                weatherObservations={weatherObservations}
                heightClass="h-[360px]"
              />
              {previewTrain && (
                <div className="flex items-center justify-between rounded-lg border border-slate-400/15 bg-[#101827] px-3 py-2 text-xs">
                  <span className="text-[#94A3B8]">
                    Inspect full stop-by-stop delays &amp; fog conditions
                  </span>
                  <Link
                    href={`/trains/${encodeURIComponent(previewTrain.trainId)}`}
                    className="font-medium text-[#00C2A8] hover:underline"
                  >
                    Open Profile →
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
