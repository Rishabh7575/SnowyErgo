import { cn } from "@/lib/utils/cn";

export type ProgressTone = "accent" | "low" | "moderate" | "high" | "critical";

export interface ProgressIndicatorProps {
  value: number;
  max?: number;
  tone?: ProgressTone;
  label?: string;
  showValue?: boolean;
  className?: string;
}

const TONE_CLASSES: Record<ProgressTone, string> = {
  accent: "bg-[#FAFAFA]",
  low: "bg-[#22C55E]",
  moderate: "bg-[#F59E0B]",
  high: "bg-orange-400",
  critical: "bg-[#EF4444]",
};

export function ProgressIndicator({
  value,
  max = 100,
  tone = "accent",
  label,
  showValue = false,
  className,
}: ProgressIndicatorProps) {
  const percentage =
    max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {(label || showValue) && (
        <div className="flex items-center justify-between text-xs">
          {label && <span className="text-[#A1A1AA]">{label}</span>}
          {showValue && (
            <span className="font-mono font-medium text-[#FAFAFA] tabular-nums">
              {Math.round(percentage)}%
            </span>
          )}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={Math.round(percentage)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]"
      >
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            TONE_CLASSES[tone],
          )}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
