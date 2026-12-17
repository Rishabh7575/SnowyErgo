import { Suspense } from "react";
import { planJourneys } from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import { SkeletonCard } from "@/components/ui";
import { JourneyPlannerWorkspace } from "@/components/features/planner/JourneyPlannerWorkspace";

async function PlannerLoader({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParamsPromise;
  const pick = (key: string): string | undefined => {
    const val = sp[key];
    return typeof val === "string" ? val : Array.isArray(val) ? val[0] : undefined;
  };

  const provider = new SeededWinterRailProvider();
  const [stations, weatherObservations] = await Promise.all([
    provider.listStations(),
    provider.listWeatherObservations(),
  ]);

  const originCode = pick("origin") ?? "PNBE";
  const destinationCode = pick("destination") ?? "NDLS";

  let initialError: string | null = null;
  let initialPlan;
  try {
    initialPlan = await planJourneys(
      {
        originCode,
        destinationCode,
        journeyDate: "2026-12-18",
        timePreferenceMode: "DEPART_AFTER",
        preferredTimeHm: "05:00",
        maxTransfers: 2,
        maxWaitMinutes: 360,
        preferredBufferMinutes: 20,
      },
      provider,
    );
  } catch (err) {
    initialError =
      err instanceof Error ? err.message : "Invalid journey search parameters";
    initialPlan = await planJourneys(
      {
        originCode: "PNBE",
        destinationCode: "NDLS",
        journeyDate: "2026-12-18",
        timePreferenceMode: "DEPART_AFTER",
        preferredTimeHm: "05:00",
      },
      provider,
    );
  }

  return (
    <JourneyPlannerWorkspace
      stations={stations}
      weatherObservations={weatherObservations}
      initialPlan={initialPlan}
      initialError={initialError}
    />
  );
}

export default function PlannerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      }
    >
      <PlannerLoader searchParamsPromise={searchParams} />
    </Suspense>
  );
}
