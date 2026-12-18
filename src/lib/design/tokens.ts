import type { FogSeverity, RiskTier } from "@/lib/types";

export const FOGROUTE_COLORS = {
  background: "#09090B",
  secondaryBackground: "#111113",
  elevatedSurface: "#18181B",
  primaryAccent: "#FFFFFF",
  secondaryAccent: "#A1A1AA",
  textPrimary: "#FAFAFA",
  textMuted: "#A1A1AA",
  textSubtle: "#71717A",
  borderSubtle: "#27272A",
  borderStrong: "#3F3F46",
  risk: {
    LOW: "#22C55E",
    MODERATE: "#F59E0B",
    HIGH: "#F97316",
    CRITICAL: "#EF4444",
  },
} as const;

export const RISK_BADGE_STYLES: Record<
  RiskTier,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    dotClass: string;
    strokeHex: string;
  }
> = {
  LOW: {
    label: "Low Risk",
    shortLabel: "LOW",
    badgeClass: "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]",
    dotClass: "bg-[#22C55E]",
    strokeHex: FOGROUTE_COLORS.risk.LOW,
  },
  MODERATE: {
    label: "Moderate Risk",
    shortLabel: "MODERATE",
    badgeClass: "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]",
    dotClass: "bg-[#F59E0B]",
    strokeHex: FOGROUTE_COLORS.risk.MODERATE,
  },
  HIGH: {
    label: "High Risk",
    shortLabel: "HIGH",
    badgeClass: "border-orange-500/30 bg-orange-500/10 text-orange-400",
    dotClass: "bg-orange-400",
    strokeHex: FOGROUTE_COLORS.risk.HIGH,
  },
  CRITICAL: {
    label: "Critical Risk",
    shortLabel: "CRITICAL",
    badgeClass: "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]",
    dotClass: "bg-[#EF4444]",
    strokeHex: FOGROUTE_COLORS.risk.CRITICAL,
  },
};

export const FOG_SEVERITY_STYLES: Record<
  FogSeverity,
  { label: string; colorHex: string; badgeClass: string }
> = {
  CLEAR: {
    label: "Clear",
    colorHex: "#22C55E",
    badgeClass: "border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]",
  },
  MIST: {
    label: "Mist",
    colorHex: "#A1A1AA",
    badgeClass: "border-[#27272A] bg-[#18181B] text-[#A1A1AA]",
  },
  MODERATE_FOG: {
    label: "Moderate Fog",
    colorHex: "#F59E0B",
    badgeClass: "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]",
  },
  DENSE_FOG: {
    label: "Dense Fog",
    colorHex: "#F97316",
    badgeClass: "border-orange-500/30 bg-orange-500/10 text-orange-400",
  },
  SEVERE_FOG: {
    label: "Severe Fog",
    colorHex: "#EF4444",
    badgeClass: "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]",
  },
};
