import type { FogSeverity, RiskTier } from "@/lib/types";

export const FOGROUTE_COLORS = {
  background: "#101827",
  secondaryBackground: "#131F30",
  elevatedSurface: "#19283A",
  primaryAccent: "#00C2A8",
  secondaryAccent: "#53B8E8",
  textPrimary: "#F1F5F9",
  textMuted: "#94A3B8",
  borderSubtle: "rgba(148, 163, 184, 0.14)",
  borderStrong: "rgba(148, 163, 184, 0.24)",
  risk: {
    LOW: "#10B981",
    MODERATE: "#F59E0B",
    HIGH: "#F97316",
    CRITICAL: "#F43F5E",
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
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    dotClass: "bg-emerald-400",
    strokeHex: FOGROUTE_COLORS.risk.LOW,
  },
  MODERATE: {
    label: "Moderate Risk",
    shortLabel: "MODERATE",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    dotClass: "bg-amber-400",
    strokeHex: FOGROUTE_COLORS.risk.MODERATE,
  },
  HIGH: {
    label: "High Risk",
    shortLabel: "HIGH",
    badgeClass: "border-orange-500/30 bg-orange-500/10 text-orange-300",
    dotClass: "bg-orange-400",
    strokeHex: FOGROUTE_COLORS.risk.HIGH,
  },
  CRITICAL: {
    label: "Critical Risk",
    shortLabel: "CRITICAL",
    badgeClass: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    dotClass: "bg-rose-400",
    strokeHex: FOGROUTE_COLORS.risk.CRITICAL,
  },
};

export const FOG_SEVERITY_STYLES: Record<
  FogSeverity,
  { label: string; colorHex: string; badgeClass: string }
> = {
  CLEAR: {
    label: "Clear",
    colorHex: "#00C2A8",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  MIST: {
    label: "Mist",
    colorHex: "#53B8E8",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  },
  MODERATE_FOG: {
    label: "Moderate Fog",
    colorHex: "#F59E0B",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  DENSE_FOG: {
    label: "Dense Fog",
    colorHex: "#F97316",
    badgeClass: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  },
  SEVERE_FOG: {
    label: "Severe Fog",
    colorHex: "#F43F5E",
    badgeClass: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  },
};
