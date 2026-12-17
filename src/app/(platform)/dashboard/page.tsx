import { getDashboardCommandData } from "@/lib/services/operations-data";
import { DashboardCommandCentre } from "@/components/features/dashboard/DashboardCommandCentre";

export default async function DashboardPage() {
  const data = await getDashboardCommandData();
  return <DashboardCommandCentre data={data} />;
}
