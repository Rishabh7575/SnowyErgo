import { Suspense } from "react";
import { AppShell } from "@/components/layout";

export default function PlatformLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#09090B]" />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
