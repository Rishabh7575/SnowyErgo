"use client";

import "leaflet/dist/leaflet.css";
import * as React from "react";
import L from "leaflet";
import {
  CircleMarker,
  MapContainer,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import { LocateFixed, Minus, Plus } from "lucide-react";
import type { GeoPoint, StationRef, WeatherObservation } from "@/lib/types";
import { FOG_SEVERITY_STYLES, FOGROUTE_COLORS } from "@/lib/design/tokens";
import { getPublicEnv } from "@/lib/utils/client-env";
import {
  DEFAULT_MAP_ATTRIBUTION,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
} from "@/lib/utils/constants";

export type CorridorSegmentStatus = "normal" | "disrupted" | "high-risk";

export interface CorridorSegment {
  id: string;
  label: string;
  stationCodes: string[];
  status: CorridorSegmentStatus;
}

export interface CorridorMapProps {
  center?: GeoPoint;
  zoom?: number;
  stations?: readonly StationRef[];
  segments?: readonly CorridorSegment[];
  weatherObservations?: readonly WeatherObservation[];
  heightClass?: string;
  onSelectStation?: (stationCode: string) => void;
}

const SEGMENT_STYLES: Record<
  CorridorSegmentStatus,
  { color: string; weight: number; dashArray?: string; label: string }
> = {
  normal: {
    color: FOGROUTE_COLORS.primaryAccent,
    weight: 3.5,
    label: "Normal",
  },
  disrupted: {
    color: FOGROUTE_COLORS.risk.MODERATE,
    weight: 4,
    dashArray: "8 6",
    label: "Disrupted",
  },
  "high-risk": {
    color: FOGROUTE_COLORS.risk.CRITICAL,
    weight: 4.5,
    dashArray: "6 4",
    label: "High Risk",
  },
};

function MapControls({
  stations,
  defaultCenter,
  defaultZoom,
}: {
  stations: readonly StationRef[];
  defaultCenter: GeoPoint;
  defaultZoom: number;
}) {
  const map = useMap();

  function handleFitBounds() {
    if (stations.length >= 2) {
      const bounds = L.latLngBounds(
        stations.map((s) => [s.coordinates.lat, s.coordinates.lng]),
      );
      map.fitBounds(bounds, { padding: [36, 36] });
    } else {
      map.setView([defaultCenter.lat, defaultCenter.lng], defaultZoom);
    }
  }

  return (
    <div className="leaflet-top leaflet-right pointer-events-auto m-3 flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => map.zoomIn()}
        aria-label="Zoom in"
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-400/25 bg-[#19283A]/95 text-[#F1F5F9] shadow-md transition-colors hover:border-[#00C2A8]/50 hover:text-[#00C2A8] cursor-pointer"
      >
        <Plus className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => map.zoomOut()}
        aria-label="Zoom out"
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-400/25 bg-[#19283A]/95 text-[#F1F5F9] shadow-md transition-colors hover:border-[#00C2A8]/50 hover:text-[#00C2A8] cursor-pointer"
      >
        <Minus className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={handleFitBounds}
        aria-label="Fit corridor bounds"
        title="Fit corridor bounds"
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-400/25 bg-[#19283A]/95 text-[#F1F5F9] shadow-md transition-colors hover:border-[#00C2A8]/50 hover:text-[#00C2A8] cursor-pointer"
      >
        <LocateFixed className="h-4 w-4" />
      </button>
    </div>
  );
}

export default function CorridorMapCanvas({
  center = DEFAULT_MAP_CENTER,
  zoom = DEFAULT_MAP_ZOOM,
  stations = [],
  segments = [],
  weatherObservations = [],
  heightClass = "h-[380px]",
  onSelectStation,
}: CorridorMapProps) {
  const { NEXT_PUBLIC_MAP_TILE_URL } = getPublicEnv();

  const stationByCode = React.useMemo(
    () => new Map(stations.map((s) => [s.code, s])),
    [stations],
  );

  const weatherByCode = React.useMemo(
    () => new Map(weatherObservations.map((w) => [w.stationCode, w])),
    [weatherObservations],
  );

  return (
    <div className="space-y-2.5">
      <div
        className={`relative w-full overflow-hidden rounded-xl border border-slate-400/20 ${heightClass}`}
      >
        <MapContainer
          center={[center.lat, center.lng]}
          zoom={zoom}
          zoomControl={false}
          scrollWheelZoom={false}
          className="h-full w-full"
        >
          <TileLayer
            attribution={DEFAULT_MAP_ATTRIBUTION}
            url={NEXT_PUBLIC_MAP_TILE_URL}
          />

          <MapControls
            stations={stations}
            defaultCenter={center}
            defaultZoom={zoom}
          />

          {segments.map((segment) => {
            const positions = segment.stationCodes
              .map((code) => stationByCode.get(code))
              .filter((s): s is StationRef => Boolean(s))
              .map((s): [number, number] => [
                s.coordinates.lat,
                s.coordinates.lng,
              ]);

            if (positions.length < 2) return null;
            const style = SEGMENT_STYLES[segment.status];

            return (
              <Polyline
                key={segment.id}
                positions={positions}
                pathOptions={{
                  color: style.color,
                  weight: style.weight,
                  dashArray: style.dashArray,
                  opacity: 0.88,
                }}
              >
                <Tooltip sticky>
                  <div className="text-xs">
                    <p className="font-semibold">{segment.label}</p>
                    <p className="text-slate-300">Status: {style.label}</p>
                  </div>
                </Tooltip>
              </Polyline>
            );
          })}

          {stations.map((station) => {
            const wx = weatherByCode.get(station.code);
            const fogMeta = wx
              ? FOG_SEVERITY_STYLES[wx.fog.severity]
              : undefined;
            const markerColor = fogMeta?.colorHex ?? "#53B8E8";

            return (
              <CircleMarker
                key={station.code}
                center={[station.coordinates.lat, station.coordinates.lng]}
                radius={8}
                eventHandlers={
                  onSelectStation
                    ? { click: () => onSelectStation(station.code) }
                    : undefined
                }
                pathOptions={{
                  color: markerColor,
                  fillColor: markerColor,
                  fillOpacity: 0.85,
                  weight: 2,
                }}
              >
                <Popup>
                  <div className="min-w-[180px] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F1F5F9]">
                        {station.name}
                      </span>
                      <span className="rounded bg-[#101827] px-1.5 py-0.5 font-mono text-[10px] text-[#53B8E8]">
                        {station.code}
                      </span>
                    </div>
                    <p className="text-[#94A3B8]">Zone: {station.zone}</p>
                    {wx && fogMeta ? (
                      <div className="rounded-md border border-slate-400/15 bg-[#101827]/80 p-2">
                        <p className="font-medium text-[#F1F5F9]">
                          {fogMeta.label} ({wx.fog.visibilityMeters}m)
                        </p>
                        <p className="text-[11px] text-[#94A3B8]">
                          Temp {wx.temperatureC}°C • Dew {wx.dewPointC}°C
                        </p>
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#94A3B8]">
                        {station.fogProne
                          ? "Fog-prone winter hub"
                          : "Standard hub"}
                      </p>
                    )}
                    <p className="text-[10px] text-[#94A3B8]/80">
                      Station coordinates only — not live train GPS.
                    </p>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}
        </MapContainer>
      </div>

      {/* Map legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#94A3B8]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-full bg-[#00C2A8]" />
            Normal Corridor
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-full bg-amber-400" />
            Disrupted Corridor
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-full bg-rose-500" />
            High-Risk Corridor
          </span>
        </div>
        <span>Station reference coordinates (demo overlay)</span>
      </div>
    </div>
  );
}
