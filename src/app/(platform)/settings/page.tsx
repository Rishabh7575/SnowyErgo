import { ModuleShellCard } from "@/components/features/ModuleShellCard";
import { AuthSessionPanel } from "@/components/features/auth/AuthSessionPanel";

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <AuthSessionPanel />
      <ModuleShellCard
        title="Settings"
        description="Configure transfer buffer thresholds, home hub, and alert preferences."
      />
    </div>
  );
}
