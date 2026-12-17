import { Database, FlaskConical, Radio } from "lucide-react";
import type { DataSourceKind } from "@/lib/types";
import { cn } from "@/lib/utils/cn";

export interface DataSourceBadgeProps {
  sourceType: DataSourceKind;
  isSimulated?: boolean;
  label?: string;
  className?: string;
}

const SOURCE_CONFIG: Record<
  DataSourceKind,
  { defaultLabel: string; styleClass: string; Icon: typeof FlaskConical }
> = {
  seeded: {
    defaultLabel: "Seeded Demo",
    styleClass: "border-[#53B8E8]/30 bg-[#53B8E8]/10 text-[#53B8E8]",
    Icon: FlaskConical,
  },
  simulated: {
    defaultLabel: "Simulated Telemetry",
    styleClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    Icon: FlaskConical,
  },
  dynamodb: {
    defaultLabel: "DynamoDB",
    styleClass: "border-[#00C2A8]/30 bg-[#00C2A8]/10 text-[#00C2A8]",
    Icon: Database,
  },
  hybrid: {
    defaultLabel: "Hybrid Store",
    styleClass: "border-[#53B8E8]/30 bg-[#53B8E8]/10 text-[#53B8E8]",
    Icon: Database,
  },
  live_api: {
    defaultLabel: "Live Feed",
    styleClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    Icon: Radio,
  },
};

export function DataSourceBadge({
  sourceType,
  isSimulated,
  label,
  className,
}: DataSourceBadgeProps) {
  const cfg = SOURCE_CONFIG[sourceType];
  const Icon = cfg.Icon;
  const text =
    label ??
    (isSimulated && sourceType !== "simulated" && sourceType !== "seeded"
      ? `${cfg.defaultLabel} (Sim)`
      : cfg.defaultLabel);

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        cfg.styleClass,
        className,
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
