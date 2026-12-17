import Link from "next/link";
import { ArrowRight, CloudFog, ShieldCheck, TrainFront } from "lucide-react";
import { APP_NAME, APP_TAGLINE } from "@/lib/utils/constants";
import { Button, Card, CardContent, DataSourceBadge } from "@/components/ui";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center gap-8 px-6 py-16">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#00C2A8]/35 bg-[#00C2A8]/10 px-3 py-1 text-xs font-medium text-[#00C2A8]">
            <CloudFog className="h-3.5 w-3.5" />
            {APP_NAME}
          </span>
          <DataSourceBadge sourceType="seeded" isSimulated />
        </div>

        <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-[#F1F5F9] sm:text-5xl">
          {APP_TAGLINE}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[#94A3B8] sm:text-base">
          Predict winter fog transfer failures across Northern &amp; Eastern
          India rail corridors, quantify connection risk transparently, and
          discover deterministic multi-leg recovery routes before boarding.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link href="/dashboard">
            <Button size="lg" rightIcon={<ArrowRight className="h-4 w-4" />}>
              Open Operations Console
            </Button>
          </Link>
          <Link href="/planner">
            <Button variant="secondary" size="lg">
              Journey Planner
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-5 space-y-2">
            <ShieldCheck className="h-5 w-5 text-[#00C2A8]" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              Honest Risk Scoring
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Calibrated probability only when arrival uncertainty exists;
              transparent heuristics otherwise.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 space-y-2">
            <TrainFront className="h-5 w-5 text-[#53B8E8]" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              Graph Route Recovery
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Prunes impossible transfer windows and ranks feasible direct and
              multi-leg alternatives.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 space-y-2">
            <CloudFog className="h-5 w-5 text-amber-400" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              Corridor Fog Intelligence
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Interactive Leaflet station overlays and visibility analytics
              across 7 key winter hubs.
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
