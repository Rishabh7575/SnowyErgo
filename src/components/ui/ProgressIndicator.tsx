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
  accent: "bg-[#00C2A8]",
  low: "bg-emerald-400",
  moderate: "bg-amber-400",
  high: "bg-orange-400",
  critical: "bg-rose-500",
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
          {label && <span className="text-[#94A3B8]">{label}</span>}
          {showValue && (
            <span className="font-medium text-[#F1F5F9] tabular-nums">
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
        className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90"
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
