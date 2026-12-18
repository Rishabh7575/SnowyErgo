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
      className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[#27272A] bg-[#111113] lg:flex"
    >
      <div className="flex h-16 items-center justify-between border-b border-[#27272A] px-3.5">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA]/40"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B] text-[#FAFAFA]">
            <CloudFog className="h-4 w-4" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-[#FAFAFA]">
                FogRoute
              </p>
              <p className="truncate text-[11px] text-[#71717A]">
                Winter Recovery
              </p>
            </div>
          )}
        </Link>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B] text-[#A1A1AA] transition-colors hover:border-[#3F3F46] hover:text-[#FAFAFA] cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        {GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((item) => item.group === group);
          return (
            <div key={group} className="space-y-1">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-[10px] font-medium tracking-wider text-[#71717A] uppercase">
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
                      "group relative flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA]/40",
                      collapsed && "justify-center px-0",
                      active
                        ? "bg-[#18181B] text-[#FAFAFA]"
                        : "text-[#A1A1AA] hover:bg-[#18181B]/60 hover:text-[#FAFAFA]",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="fogroute-sidebar-active"
                        className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-r-full bg-[#FAFAFA]"
                      />
                    )}
                    <NavIcon
                      id={item.id}
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        active
                          ? "text-[#FAFAFA]"
                          : "text-[#71717A] group-hover:text-[#FAFAFA]",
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

      <div className="border-t border-[#27272A] p-3">
        {!collapsed ? (
          <div className="rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2">
            <p className="text-[11px] font-medium text-[#FAFAFA]">
              North &amp; East Grid
            </p>
            <p className="mt-0.5 text-[10px] text-[#71717A] tabular-nums">
              IST (UTC+05:30) / Demo Scenarios
            </p>
          </div>
        ) : (
          <Tooltip content="North & East Grid (IST)" side="right">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-md border border-[#27272A] bg-[#09090B] font-mono text-[10px] text-[#A1A1AA]">
              IST
            </div>
          </Tooltip>
        )}
      </div>
    </motion.aside>
  );
}
