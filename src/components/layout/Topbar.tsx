"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  ChevronRight,
  Menu,
  Settings,
  User,
} from "lucide-react";
import { getNavItemByPath } from "@/lib/navigation";
import {
  Dropdown,
  SearchInput,
  StatusIndicator,
} from "@/components/ui";

export interface TopbarProps {
  onOpenMobileMenu: () => void;
  unreadNotificationsCount?: number;
}

export function Topbar({
  onOpenMobileMenu,
  unreadNotificationsCount = 2,
}: TopbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [searchQuery, setSearchQuery] = React.useState("");

  const activeItem = getNavItemByPath(pathname);
  const pageTitle = activeItem?.label ?? "FogRoute Platform";
  const groupLabel = activeItem?.group ?? "Operations";

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    router.push(`/trains?q=${encodeURIComponent(trimmed)}`);
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#27272A] bg-[#09090B]/90 px-4 backdrop-blur-sm sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B] text-[#FAFAFA] hover:border-[#3F3F46] lg:hidden cursor-pointer"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0">
          <nav
            aria-label="Breadcrumb"
            className="hidden items-center gap-1 text-[11px] text-[#71717A] sm:flex"
          >
            <Link href="/dashboard" className="hover:text-[#FAFAFA]">
              FogRoute
            </Link>
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
            <span>{groupLabel}</span>
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
            <span className="font-medium text-[#FAFAFA]">{pageTitle}</span>
          </nav>
          <h1 className="truncate text-sm font-semibold tracking-tight text-[#FAFAFA] sm:text-base">
            {pageTitle}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <form onSubmit={handleSearchSubmit} className="hidden md:block md:w-64">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search train or station..."
            aria-label="Search train or station"
          />
        </form>

        <div className="hidden rounded-md border border-[#27272A] bg-[#111113] px-2.5 py-1.5 sm:block">
          <StatusIndicator status="SIMULATED" label="Seeded Mode" />
        </div>

        <Link
          href="/notifications"
          aria-label="Open notification centre"
          className="relative flex h-9 w-9 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B] text-[#A1A1AA] transition-colors hover:border-[#3F3F46] hover:text-[#FAFAFA]"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadNotificationsCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#FAFAFA] px-1 text-[10px] font-bold text-[#09090B] tabular-nums">
              {unreadNotificationsCount}
            </span>
          )}
        </Link>

        <Dropdown
          trigger={
            <button
              type="button"
              aria-label="User profile menu"
              className="flex h-9 items-center gap-2 rounded-md border border-[#27272A] bg-[#18181B] px-2.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3F3F46] cursor-pointer"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#27272A] text-[#FAFAFA]">
                <User className="h-3.5 w-3.5" />
              </span>
              <span className="hidden sm:inline">Demo Ops</span>
            </button>
          }
          items={[
            {
              id: "profile",
              label: "Passenger Profile",
              description: "Home hub: PNBE, Buffer: 20m",
              icon: <User className="h-3.5 w-3.5" />,
              onSelect: () => router.push("/settings"),
            },
            {
              id: "settings",
              label: "Alert & Buffer Settings",
              description: "Configure risk thresholds",
              icon: <Settings className="h-3.5 w-3.5" />,
              onSelect: () => router.push("/settings"),
            },
          ]}
        />
      </div>
    </header>
  );
}
