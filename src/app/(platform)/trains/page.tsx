import { Suspense } from "react";
import { SeededWinterRailProvider } from "@/lib/providers";
import { searchTrains } from "@/lib/services/train-search-service";
import { SkeletonCard } from "@/components/ui";
import { TrainSearchWorkspace } from "@/components/features/trains/TrainSearchWorkspace";

async function TrainSearchLoader({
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
  const weatherObservations = await provider.listWeatherObservations();

  let initialError: string | null = null;
  let initialData;
  try {
    initialData = await searchTrains(
      {
        q: pick("q"),
        origin: pick("origin"),
        destination: pick("destination"),
        date: pick("date"),
        corridorId: pick("corridorId"),
        status: pick("status"),
        sortBy: pick("sortBy"),
        sortDir: pick("sortDir"),
      },
      provider,
    );
  } catch (err) {
    initialError =
      err instanceof Error ? err.message : "Invalid search parameters";
    initialData = await searchTrains({}, provider);
  }

  return (
    <TrainSearchWorkspace
      initialData={initialData}
      weatherObservations={weatherObservations}
      initialError={initialError}
    />
  );
}

export default function TrainsPage({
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
      <TrainSearchLoader searchParamsPromise={searchParams} />
    </Suspense>
  );
}
