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
    dotClass: "bg-[#22C55E]",
    textClass: "text-[#22C55E]",
  },
  SIMULATED: {
    defaultLabel: "Simulated Mode",
    dotClass: "bg-[#F59E0B]",
    textClass: "text-[#A1A1AA]",
  },
  DEGRADED: {
    defaultLabel: "Degraded",
    dotClass: "bg-[#F59E0B]",
    textClass: "text-[#F59E0B]",
  },
  STALE: {
    defaultLabel: "Stale Data",
    dotClass: "bg-orange-400",
    textClass: "text-orange-400",
  },
  OFFLINE: {
    defaultLabel: "Offline",
    dotClass: "bg-[#EF4444]",
    textClass: "text-[#EF4444]",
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
              "absolute inline-flex h-full w-full animate-ping rounded-full opacity-55",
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
