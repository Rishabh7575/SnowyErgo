"use client";

import dynamic from "next/dynamic";
import type { LeafletMapProps } from "./LeafletMapCanvas";

const LeafletMapCanvas = dynamic(() => import("./LeafletMapCanvas"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[360px] w-full items-center justify-center rounded-xl border border-slate-800 bg-slate-950/60 text-sm text-slate-400">
      Initializing corridor map...
    </div>
  ),
});

export function LeafletMap(props: LeafletMapProps) {
  return <LeafletMapCanvas {...props} />;
}
