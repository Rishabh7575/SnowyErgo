import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SeededWinterRailProvider } from "@/lib/providers";
import { getTrainDetail } from "@/lib/services/train-search-service";
import { NotFoundError } from "@/lib/utils/errors";
import { SkeletonCard } from "@/components/ui";
import { TrainDetailView } from "@/components/features/trains/TrainDetailView";

async function TrainDetailLoader({
  paramsPromise,
}: {
  paramsPromise: Promise<{ trainId: string }>;
}) {
  const { trainId } = await paramsPromise;
  const provider = new SeededWinterRailProvider();

  let detail;
  try {
    detail = await getTrainDetail(decodeURIComponent(trainId), provider);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  return <TrainDetailView detail={detail} />;
}

export default function TrainDetailPage({
  params,
}: {
  params: Promise<{ trainId: string }>;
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
      <TrainDetailLoader paramsPromise={params} />
    </Suspense>
  );
}
