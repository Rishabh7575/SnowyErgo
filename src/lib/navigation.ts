export interface NavItem {
  id: string;
  label: string;
  href: string;
  group: "Operations" | "Intelligence" | "System";
  description: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    href: "/dashboard",
    group: "Operations",
    description: "Operational corridor summary & active connection status",
  },
  {
    id: "planner",
    label: "Journey Planner",
    href: "/planner",
    group: "Operations",
    description: "Build multi-leg winter itineraries with buffer protection",
  },
  {
    id: "trains",
    label: "Train Search",
    href: "/trains",
    group: "Operations",
    description: "Search corridor trains and winter delay profiles",
  },
  {
    id: "tracking",
    label: "Live Tracking",
    href: "/tracking",
    group: "Operations",
    description: "Track leg progress and projected transfer margins",
  },
  {
    id: "risk",
    label: "Connection Intelligence",
    href: "/risk",
    group: "Intelligence",
    description: "Connection risk scoring, uncertainty & freshness analysis",
  },
  {
    id: "alternatives",
    label: "Alternative Routes",
    href: "/alternatives",
    group: "Intelligence",
    description: "Ranked recovery itineraries avoiding broken transfers",
  },
  {
    id: "weather",
    label: "Fog Intelligence",
    href: "/weather",
    group: "Intelligence",
    description: "Corridor visibility, dewpoint spread & fog advisories",
  },
  {
    id: "analytics",
    label: "Analytics",
    href: "/analytics",
    group: "Intelligence",
    description: "Historical winter delay & hub transfer reliability",
  },
  {
    id: "notifications",
    label: "Notifications",
    href: "/notifications",
    group: "System",
    description: "Risk escalation alerts and recovery recommendations",
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    group: "System",
    description: "Transfer buffer thresholds & alert preferences",
  },
];

export function getNavItemByPath(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
}
