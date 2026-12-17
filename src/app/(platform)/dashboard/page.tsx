import { evaluateJourneyConnections } from "@/lib/engines";
import { SeededWinterRailProvider } from "@/lib/providers";
import type { ConnectionRisk } from "@/lib/types";
import { PlatformOverviewPreview } from "@/components/features/PlatformOverviewPreview";

export default async function DashboardPage() {
  const provider = new SeededWinterRailProvider();
  const [stations, trains, weather, journeys] = await Promise.all([
    provider.listStations(),
    provider.listTrains(),
    provider.listWeatherObservations(),
    provider.listSampleJourneys(),
  ]);

  const risksByJourneyId: Record<string, ConnectionRisk[]> = {};
  for (const journey of journeys) {
    risksByJourneyId[journey.journeyId] = await evaluateJourneyConnections(
      journey,
      provider,
      { evaluatedAtIso: provider.getReferenceTimeIso() },
    );
  }

  return (
    <PlatformOverviewPreview
      stations={stations}
      trains={trains}
      weather={weather}
      journeys={journeys}
      risksByJourneyId={risksByJourneyId}
    />
  );
}
