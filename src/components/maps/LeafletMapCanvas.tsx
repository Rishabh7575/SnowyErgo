"use client";

import "leaflet/dist/leaflet.css";
import { CircleMarker, MapContainer, TileLayer, Tooltip } from "react-leaflet";
import type { GeoPoint, StationRef } from "@/lib/types";
import { getPublicEnv } from "@/lib/utils/client-env";
import {
  DEFAULT_MAP_ATTRIBUTION,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
} from "@/lib/utils/constants";

export interface LeafletMapProps {
  center?: GeoPoint;
  zoom?: number;
  stations?: StationRef[];
  className?: string;
}

export default function LeafletMapCanvas({
  center = DEFAULT_MAP_CENTER,
  zoom = DEFAULT_MAP_ZOOM,
  stations = [],
  className = "h-[360px] w-full rounded-xl overflow-hidden",
}: LeafletMapProps) {
  const { NEXT_PUBLIC_MAP_TILE_URL } = getPublicEnv();

  return (
    <div className={className}>
      <MapContainer
        center={[center.lat, center.lng]}
        zoom={zoom}
        scrollWheelZoom={false}
        className="h-full w-full"
      >
        <TileLayer
          attribution={DEFAULT_MAP_ATTRIBUTION}
          url={NEXT_PUBLIC_MAP_TILE_URL}
        />
        {stations.map((station) => (
          <CircleMarker
            key={station.code}
            center={[station.coordinates.lat, station.coordinates.lng]}
            radius={7}
            pathOptions={{
              color: station.fogProne ? "#f97316" : "#38bdf8",
              fillColor: station.fogProne ? "#fb923c" : "#38bdf8",
              fillOpacity: 0.8,
              weight: 2,
            }}
          >
            <Tooltip direction="top" offset={[0, -6]}>
              <span className="font-medium">
                {station.name} ({station.code})
              </span>
            </Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}
