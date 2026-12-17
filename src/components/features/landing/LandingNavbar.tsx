"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CloudFog, Menu, X } from "lucide-react";
import { Button, DataSourceBadge } from "@/components/ui";

const ANCHOR_LINKS = [
  { href: "#problem", label: "Problem" },
  { href: "#how-it-works", label: "How It Works" },
  { href: "#intelligence", label: "Intelligence" },
  { href: "#rescue-preview", label: "Rescue Preview" },
  { href: "#architecture", label: "Architecture" },
];

export function LandingNavbar() {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-400/15 bg-[#101827]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00C2A8]/35 bg-[#00C2A8]/15 text-[#00C2A8]">
              <CloudFog className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <span className="block text-sm font-semibold tracking-tight text-[#F1F5F9]">
                FogRoute
              </span>
              <span className="hidden text-[10px] text-[#94A3B8] sm:block">
                Winter Journey Recovery
              </span>
            </div>
          </Link>
          <DataSourceBadge
            sourceType="simulated"
            label="Simulated Demo"
            className="hidden sm:inline-flex"
          />
        </div>

        <nav
          aria-label="Landing navigation"
          className="hidden items-center gap-6 lg:flex"
        >
          {ANCHOR_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-xs font-medium text-[#94A3B8] transition-colors hover:text-[#F1F5F9]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <Link href="/dashboard" className="hidden sm:inline-flex">
            <Button
              variant="secondary"
              size="sm"
              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
            >
              Operations Console
            </Button>
          </Link>
          <Link href="/planner">
            <Button size="sm">Plan Journey</Button>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-400/20 bg-[#19283A] text-[#F1F5F9] lg:hidden cursor-pointer"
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
        <div className="border-t border-slate-400/15 bg-[#131F30] px-4 py-3 lg:hidden">
          <div className="flex flex-col gap-1">
            {ANCHOR_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-[#94A3B8] hover:bg-[#19283A] hover:text-[#F1F5F9]"
              >
                {link.label}
              </a>
            ))}
            <Link
              href="/dashboard"
              onClick={() => setMobileOpen(false)}
              className="mt-1 rounded-lg border border-slate-400/20 bg-[#19283A] px-3 py-2.5 text-sm font-medium text-[#00C2A8]"
            >
              Open Operations Console →
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
