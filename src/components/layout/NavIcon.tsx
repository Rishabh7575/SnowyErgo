import {
  BarChart3,
  Bell,
  CloudFog,
  GitBranch,
  LayoutDashboard,
  Navigation,
  Route,
  Search,
  Settings,
  ShieldAlert,
} from "lucide-react";

const ICON_MAP = {
  overview: LayoutDashboard,
  planner: Route,
  trains: Search,
  tracking: Navigation,
  risk: ShieldAlert,
  alternatives: GitBranch,
  weather: CloudFog,
  analytics: BarChart3,
  notifications: Bell,
  settings: Settings,
} as const;

export function NavIcon({
  id,
  className = "h-4 w-4 shrink-0",
}: {
  id: string;
  className?: string;
}) {
  const Icon =
    ICON_MAP[id as keyof typeof ICON_MAP] ?? LayoutDashboard;
  return <Icon className={className} aria-hidden="true" />;
}
