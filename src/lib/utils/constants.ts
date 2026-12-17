import type { FogSeverity, GeoPoint, RiskTier } from "@/lib/types";

export const APP_NAME = "FogRoute";
export const APP_TAGLINE = "Intelligent Winter Journey Recovery System";

export const DEFAULT_MAP_CENTER: GeoPoint = {
  lat: 27.55,
  lng: 79.4,
};

export const DEFAULT_MAP_ZOOM = 6;

export const DEFAULT_MAP_TILE_URL =
  "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

export const DEFAULT_MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * Visibility cutoffs (in meters) aligned with meteorological fog classifications.
 */
export const FOG_VISIBILITY_THRESHOLDS: Record<FogSeverity, { maxMeters: number; label: string }> = {
  SEVERE_FOG: { maxMeters: 50, label: "Very Dense Fog (<50m)" },
  DENSE_FOG: { maxMeters: 200, label: "Dense Fog (50-200m)" },
  MODERATE_FOG: { maxMeters: 500, label: "Moderate Fog (200-500m)" },
  MIST: { maxMeters: 1000, label: "Shallow Fog / Mist (500-1000m)" },
  CLEAR: { maxMeters: Number.POSITIVE_INFINITY, label: "Clear (>1000m)" },
};

export const RISK_TIER_META: Record<
  RiskTier,
  { label: string; minProbability: number; toneClass: string }
> = {
  LOW: {
    label: "Low Risk",
    minProbability: 0,
    toneClass: "text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
  },
  MODERATE: {
    label: "Moderate Risk",
    minProbability: 0.25,
    toneClass: "text-amber-400 bg-amber-500/10 border-amber-500/30",
  },
  HIGH: {
    label: "High Risk",
    minProbability: 0.55,
    toneClass: "text-orange-400 bg-orange-500/10 border-orange-500/30",
  },
  CRITICAL: {
    label: "Critical Risk",
    minProbability: 0.8,
    toneClass: "text-rose-400 bg-rose-500/10 border-rose-500/30",
  },
};
