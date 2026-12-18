"use client";

import * as React from "react";
import Link from "next/link";
import { CloudFog, Menu, X } from "lucide-react";
import { Button } from "@/components/ui";

const NAV_LINKS = [
  { href: "#how-it-works", label: "How It Works", isRoute: false },
  { href: "#architecture", label: "Architecture", isRoute: false },
  { href: "#rescue-preview", label: "Corridors", isRoute: false },
  { href: "/dashboard", label: "Console", isRoute: true },
] as const;

export function LandingNavbar() {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[#27272A] bg-[#09090B]/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#27272A] bg-[#111113] text-[#FAFAFA]">
            <CloudFog className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-[#FAFAFA]">
            FogRoute
          </span>
        </Link>

        <nav
          aria-label="Landing navigation"
          className="hidden items-center gap-7 lg:flex"
        >
          {NAV_LINKS.map((link) =>
            link.isRoute ? (
              <Link
                key={link.href}
                href={link.href}
                className="text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA]"
              >
                {link.label}
              </Link>
            ) : (
              <a
                key={link.href}
                href={link.href}
                className="text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA]"
              >
                {link.label}
              </a>
            ),
          )}
        </nav>

        <div className="flex items-center gap-2.5">
          <Link href="/planner">
            <Button size="sm">Plan Journey</Button>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#27272A] bg-[#111113] text-[#FAFAFA] lg:hidden cursor-pointer"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" />
            ) : (
              <Menu className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-[#27272A] bg-[#111113] px-4 py-3 lg:hidden">
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((link) =>
              link.isRoute ? (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-md px-3 py-2 text-sm font-medium text-[#FAFAFA] hover:bg-[#18181B]"
                >
                  {link.label}
                </Link>
              ) : (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-md px-3 py-2 text-sm font-medium text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]"
                >
                  {link.label}
                </a>
              ),
            )}
          </div>
        </div>
      )}
    </header>
  );
}
