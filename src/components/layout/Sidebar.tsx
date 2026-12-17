"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, CloudFog } from "lucide-react";
import { NAV_ITEMS, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils/cn";
import { Tooltip } from "@/components/ui/Tooltip";
import { NavIcon } from "./NavIcon";

const GROUPS: readonly NavItem["group"][] = [
  "Operations",
  "Intelligence",
  "System",
];

export interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({ collapsed, onToggleCollapse }: SidebarProps) {
  const pathname = usePathname();

  return (
    <motion.aside
      aria-label="Primary navigation"
      initial={false}
      animate={{ width: collapsed ? 76 : 256 }}
      transition={{ type: "spring", stiffness: 320, damping: 32 }}
      className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-400/15 bg-[#131F30] lg:flex"
    >
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-400/15 px-3.5">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2A8]/60 rounded-lg"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#00C2A8]/35 bg-[#00C2A8]/15 text-[#00C2A8]">
            <CloudFog className="h-5 w-5" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-[#F1F5F9]">
                FogRoute
              </p>
              <p className="truncate text-[11px] text-[#94A3B8]">
                Winter Recovery
              </p>
            </div>
          )}
        </Link>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-400/15 bg-[#19283A] text-[#94A3B8] transition-colors hover:text-[#F1F5F9] cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        {GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((item) => item.group === group);
          return (
            <div key={group} className="space-y-1">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-[10px] font-semibold tracking-wider text-[#94A3B8]/80 uppercase">
                  {group}
                </p>
              )}
              {items.map((item) => {
                const active =
                  pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);

                const linkContent = (
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2A8]/60",
                      collapsed && "justify-center px-0",
                      active
                        ? "bg-[#19283A] text-[#F1F5F9]"
                        : "text-[#94A3B8] hover:bg-[#19283A]/60 hover:text-[#F1F5F9]",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="fogroute-sidebar-active"
                        className="absolute top-1.5 bottom-1.5 left-0 w-1 rounded-r-full bg-[#00C2A8]"
                      />
                    )}
                    <NavIcon
                      id={item.id}
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        active
                          ? "text-[#00C2A8]"
                          : "text-[#94A3B8] group-hover:text-[#F1F5F9]",
                      )}
                    />
                    {!collapsed && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </Link>
                );

                return collapsed ? (
                  <Tooltip key={item.id} content={item.label} side="right">
                    {linkContent}
                  </Tooltip>
                ) : (
                  <div key={item.id}>{linkContent}</div>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Footer note */}
      <div className="border-t border-slate-400/15 p-3">
        {!collapsed ? (
          <div className="rounded-lg border border-slate-400/15 bg-[#101827] px-3 py-2">
            <p className="text-[11px] font-medium text-[#F1F5F9]">
              Northern &amp; Eastern Grid
            </p>
            <p className="mt-0.5 text-[10px] text-[#94A3B8]">
              IST (UTC+05:30) • Demo Telemetry
            </p>
          </div>
        ) : (
          <Tooltip content="Northern & Eastern Grid (IST)" side="right">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg border border-slate-400/15 bg-[#101827] text-[10px] font-mono text-[#53B8E8]">
              IST
            </div>
          </Tooltip>
        )}
      </div>
    </motion.aside>
  );
}
