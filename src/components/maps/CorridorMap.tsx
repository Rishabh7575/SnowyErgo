"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import type { CorridorMapProps } from "./CorridorMapCanvas";

const CorridorMapCanvas = dynamic(() => import("./CorridorMapCanvas"), {
  ssr: false,
  loading: () => (
    <div className="space-y-2.5">
      <Skeleton className="h-[380px] w-full rounded-xl" />
      <div className="flex items-center justify-between">
        <Skeleton className="h-3 w-48" />
        <Skeleton className="h-3 w-36" />
      </div>
    </div>
  ),
});

interface MapBoundaryState {
  hasError: boolean;
  message: string;
}

class CorridorMapErrorBoundary extends React.Component<
  { children: React.ReactNode },
  MapBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): MapBoundaryState {
    return {
      hasError: true,
      message: error.message || "Failed to initialize Leaflet corridor map.",
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <ErrorState
          title="Corridor Map Unavailable"
          message={this.state.message}
          onRetry={() => this.setState({ hasError: false, message: "" })}
        />
      );
    }
    return this.props.children;
  }
}

export function CorridorMap(props: CorridorMapProps) {
  return (
    <CorridorMapErrorBoundary>
      <CorridorMapCanvas {...props} />
    </CorridorMapErrorBoundary>
  );
}

export type { CorridorMapProps, CorridorSegment, CorridorSegmentStatus } from "./CorridorMapCanvas";
