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
    styleClass: "border-[#27272A] bg-[#18181B] text-[#A1A1AA]",
    Icon: FlaskConical,
  },
  simulated: {
    defaultLabel: "Simulated Telemetry",
    styleClass: "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]",
    Icon: FlaskConical,
  },
  dynamodb: {
    defaultLabel: "DynamoDB",
    styleClass: "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]",
    Icon: Database,
  },
  hybrid: {
    defaultLabel: "Hybrid Store",
    styleClass: "border-[#27272A] bg-[#18181B] text-[#A1A1AA]",
    Icon: Database,
  },
  live_api: {
    defaultLabel: "Live Feed",
    styleClass: "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]",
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
        "inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        cfg.styleClass,
        className,
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
