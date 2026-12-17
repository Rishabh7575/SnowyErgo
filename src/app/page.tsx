import { CloudFog, ShieldCheck } from "lucide-react";
import { LeafletMap } from "@/components/maps/LeafletMap";
import { APP_NAME, APP_TAGLINE } from "@/lib/utils/constants";

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-3 border-b border-slate-800 pb-6">
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300">
          <CloudFog className="h-3.5 w-3.5" />
          Phase 0 Foundation Ready
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-50">
          {APP_NAME}
        </h1>
        <p className="max-w-2xl text-sm text-slate-400">{APP_TAGLINE}</p>
      </header>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-slate-200">
            Client-Rendered Corridor Map Verification (Leaflet SSR-Safe)
          </h2>
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            Dynamic Client Mount
          </span>
        </div>
        <LeafletMap />
      </section>
    </main>
  );
}
