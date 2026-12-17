import { cn } from "@/lib/utils/cn";

export type OperationalStatus =
  | "NOMINAL"
  | "SIMULATED"
  | "DEGRADED"
  | "STALE"
  | "OFFLINE";

export interface StatusIndicatorProps {
  status: OperationalStatus;
  label?: string;
  pulse?: boolean;
  className?: string;
}

const STATUS_META: Record<
  OperationalStatus,
  { defaultLabel: string; dotClass: string; textClass: string }
> = {
  NOMINAL: {
    defaultLabel: "Operational",
    dotClass: "bg-emerald-400",
    textClass: "text-emerald-300",
  },
  SIMULATED: {
    defaultLabel: "Simulated Mode",
    dotClass: "bg-[#53B8E8]",
    textClass: "text-[#53B8E8]",
  },
  DEGRADED: {
    defaultLabel: "Degraded",
    dotClass: "bg-amber-400",
    textClass: "text-amber-300",
  },
  STALE: {
    defaultLabel: "Stale Data",
    dotClass: "bg-orange-400",
    textClass: "text-orange-300",
  },
  OFFLINE: {
    defaultLabel: "Offline",
    dotClass: "bg-rose-400",
    textClass: "text-rose-300",
  },
};

export function StatusIndicator({
  status,
  label,
  pulse = false,
  className,
}: StatusIndicatorProps) {
  const meta = STATUS_META[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap",
        meta.textClass,
        className,
      )}
    >
      <span className="relative flex h-2 w-2">
        {pulse && (
          <span
            className={cn(
              "absolute inline-flex h-full w-full animate-ping rounded-full opacity-60",
              meta.dotClass,
            )}
          />
        )}
        <span
          className={cn(
            "relative inline-flex h-2 w-2 rounded-full",
            meta.dotClass,
          )}
        />
      </span>
      <span>{label ?? meta.defaultLabel}</span>
    </span>
  );
}
