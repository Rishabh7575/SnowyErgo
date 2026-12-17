"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CloudFog } from "lucide-react";
import { NAV_ITEMS, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils/cn";
import { Drawer } from "@/components/ui/Drawer";
import { NavIcon } from "./NavIcon";

const GROUPS: readonly NavItem["group"][] = [
  "Operations",
  "Intelligence",
  "System",
];

export interface MobileNavDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function MobileNavDrawer({ open, onClose }: MobileNavDrawerProps) {
  const pathname = usePathname();

  return (
    <Drawer open={open} onClose={onClose} side="left" title="FogRoute Navigation">
      <div className="flex items-center gap-2.5 border-b border-slate-400/15 px-4 py-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#00C2A8]/35 bg-[#00C2A8]/15 text-[#00C2A8]">
          <CloudFog className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <p className="text-xs font-semibold text-[#F1F5F9]">FogRoute</p>
          <p className="text-[11px] text-[#94A3B8]">
            Intelligent Winter Journey Recovery
          </p>
        </div>
      </div>

      <nav aria-label="Mobile navigation" className="space-y-5 p-3">
        {GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((item) => item.group === group);
          return (
            <div key={group} className="space-y-1">
              <p className="px-2 text-[10px] font-semibold tracking-wider text-[#94A3B8]/80 uppercase">
                {group}
              </p>
              {items.map((item) => {
                const active =
                  pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={onClose}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "border border-[#00C2A8]/30 bg-[#19283A] text-[#F1F5F9]"
                        : "text-[#94A3B8] hover:bg-[#19283A]/60 hover:text-[#F1F5F9]",
                    )}
                  >
                    <NavIcon
                      id={item.id}
                      className={cn(
                        "h-4 w-4 shrink-0",
                        active ? "text-[#00C2A8]" : "text-[#94A3B8]",
                      )}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
    </Drawer>
  );
}
