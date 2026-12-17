import { getLandingRescueScenarios } from "@/lib/services/operations-data";
import { LandingPageContent } from "@/components/features/landing/LandingPageContent";

export default async function HomePage() {
  const scenarios = await getLandingRescueScenarios();
  return <LandingPageContent scenarios={scenarios} />;
}
