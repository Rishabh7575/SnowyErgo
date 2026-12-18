import { getDashboardCommandData } from "@/lib/services/operations-data";
import { DashboardModeSwitch } from "@/components/features/dashboard/DashboardModeSwitch";

export default async function DashboardPage() {
  const data = await getDashboardCommandData();
  return <DashboardModeSwitch localData={data} />;
}
