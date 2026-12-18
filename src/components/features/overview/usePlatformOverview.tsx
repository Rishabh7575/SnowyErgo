"use client";

import * as React from "react";
import type {
  EvaluatedJourneyItem,
  OverviewAggregation,
  ProviderCapabilityStatus,
} from "@/lib/services/platform-aggregation";
import type {
  AlertNotification,
  AppRuntimeMode,
  ProviderHealth,
  RuntimeReadinessReport,
  Station,
  WeatherObservation,
} from "@/lib/types";
import { DataSourceBadge, StatusIndicator, Button } from "@/components/ui";
import { LogIn, AlertTriangle } from "lucide-react";
import { useAuthSession } from "@/components/features/auth/AuthContext";

export interface PlatformOverviewPayload {
  dataMode: "local" | "aws";
  runtimeMode?: AppRuntimeMode;
  readiness?: RuntimeReadinessReport;
  providerHealth?: {
    railway: ProviderHealth;
    weather: ProviderHealth;
  };
  generatedAtIso: string;
  providerStatus: ProviderCapabilityStatus;
  evaluatedJourneys: EvaluatedJourneyItem[];
  notifications: Array<AlertNotification & { deliveryState?: string }>;
  stations: Station[];
  weather: WeatherObservation[];
  aggregation: OverviewAggregation;
}

export function usePlatformOverview(days = 14) {
  const [data, setData] = React.useState<PlatformOverviewPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);

  const load = React.useCallback(async (): Promise<{
    data: PlatformOverviewPayload | null;
    error: string | null;
    errorCode: string | null;
  }> => {
    try {
      const res = await fetch(`/api/overview?days=${days}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: PlatformOverviewPayload;
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        return {
          data: null,
          error: json.error?.message ?? "Unable to load operational overview.",
          errorCode: json.error?.code ?? null,
        };
      }
      return { data: json.data, error: null, errorCode: null };
    } catch {
      return {
        data: null,
        error: "Network error while contacting /api/overview.",
        errorCode: "NETWORK_ERROR",
      };
    }
  }, [days]);

  React.useEffect(() => {
    let cancelled = false;
    load().then((result) => {
      if (cancelled) return;
      setData(result.data);
      setError(result.error);
      setErrorCode(result.errorCode);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const reload = React.useCallback(async () => {
    setLoading(true);
    const result = await load();
    setData(result.data);
    setError(result.error);
    setErrorCode(result.errorCode);
    setLoading(false);
  }, [load]);

  return { data, loading, error, errorCode, reload };
}

export function OverviewAuthOrErrorState({
  error,
  errorCode,
  onRetry,
  returnTo,
}: {
  error: string;
  errorCode: string | null;
  onRetry: () => void;
  returnTo: string;
}) {
  const auth = useAuthSession();
  const isAuthError =
    errorCode === "UNAUTHORIZED" ||
    errorCode === "SESSION_EXPIRED" ||
    errorCode === "AUTH_NOT_CONFIGURED";

  return (
    <div className="rounded-xl border border-[#27272A] bg-[#111113] p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-amber-400"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-sm font-semibold text-[#FAFAFA]">
              {errorCode === "SESSION_EXPIRED"
                ? "Session Expired"
                : errorCode === "AUTH_NOT_CONFIGURED"
                  ? "AWS Authentication Not Configured"
                  : isAuthError
                    ? "Sign In Required for AWS Data"
                    : "Unable to Load AWS Data"}
            </h2>
            <p className="mt-1 text-xs text-[#A1A1AA]">{error}</p>
            {isAuthError && (
              <p className="mt-1 text-[11px] text-[#71717A]">
                AWS mode never silently falls back to simulated seed journeys.
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAuthError && auth.authConfigured && (
            <Button
              size="sm"
              onClick={() => auth.signIn(returnTo)}
              leftIcon={<LogIn className="h-3.5 w-3.5" />}
            >
              Sign In with Cognito
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ProviderProvenanceBanner({
  dataMode,
  runtimeMode,
  providerHealth,
  providerStatus,
  generatedAtIso,
}: {
  dataMode: "local" | "aws";
  runtimeMode?: AppRuntimeMode;
  providerHealth?: {
    railway: ProviderHealth;
    weather: ProviderHealth;
  };
  providerStatus: ProviderCapabilityStatus;
  generatedAtIso: string;
}) {
  const modeLabel =
    runtimeMode === "AWS_LIVE"
      ? "AWS_LIVE Mode"
      : runtimeMode === "AWS_STAGING" || dataMode === "aws"
        ? "AWS_STAGING Mode"
        : "LOCAL_DEMO Mode";

  const hasDegradedProvider =
    providerHealth &&
    (providerHealth.railway.state === "DEGRADED" ||
      providerHealth.railway.state === "UNAVAILABLE" ||
      providerHealth.railway.state === "NOT_CONFIGURED" ||
      providerHealth.weather.state === "DEGRADED" ||
      providerHealth.weather.state === "UNAVAILABLE" ||
      providerHealth.weather.state === "NOT_CONFIGURED");

  return (
    <div className="flex flex-col justify-between gap-2 rounded-xl border border-[#27272A] bg-[#111113] px-4 py-3 sm:flex-row sm:items-center">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusIndicator
            status={
              hasDegradedProvider
                ? "DEGRADED"
                : dataMode === "aws"
                  ? "NOMINAL"
                  : "SIMULATED"
            }
            label={modeLabel}
          />
          <span className="text-xs text-[#A1A1AA]">
            {providerStatus.disclaimer}
          </span>
        </div>
        {providerHealth && (
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#71717A] tabular-nums">
            <span>
              Rail: <span className="text-[#A1A1AA]">{providerHealth.railway.providerId}</span> ({providerHealth.railway.state})
              {providerHealth.railway.lastSuccessAtIso
                ? ` · last ok ${new Date(providerHealth.railway.lastSuccessAtIso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST`
                : ""}
            </span>
            <span>
              Weather: <span className="text-[#A1A1AA]">{providerHealth.weather.providerId}</span> ({providerHealth.weather.state})
              {providerHealth.weather.lastSuccessAtIso
                ? ` · last ok ${new Date(providerHealth.weather.lastSuccessAtIso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST`
                : ""}
            </span>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
          {new Date(generatedAtIso).toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
            dateStyle: "short",
            timeStyle: "short",
          })}{" "}
          IST
        </span>
        <DataSourceBadge
          sourceType={dataMode === "aws" ? "dynamodb" : "seeded"}
          isSimulated={providerStatus.isSimulated}
        />
      </div>
    </div>
  );
}
