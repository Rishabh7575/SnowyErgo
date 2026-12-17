import type { RiskTier } from "@/lib/types";
import { RISK_BADGE_STYLES } from "@/lib/design/tokens";
import { cn } from "@/lib/utils/cn";

export interface RiskBadgeProps {
  tier: RiskTier;
  compact?: boolean;
  className?: string;
}

export function RiskBadge({
  tier,
  compact = false,
  className,
}: RiskBadgeProps) {
  const style = RISK_BADGE_STYLES[tier];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        style.badgeClass,
        className,
      )}
    >
      <span
        className={cn("h-1.5 w-1.5 rounded-full", style.dotClass)}
        aria-hidden="true"
      />
      {compact ? style.shortLabel : style.label}
    </span>
  );
}
