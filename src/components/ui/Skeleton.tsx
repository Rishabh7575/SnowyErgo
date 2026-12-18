import { cn } from "@/lib/utils/cn";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-[#27272A]/70", className)}
    />
  );
}

export function SkeletonCard() {
  return (
    <div className="rounded-lg border border-[#27272A] bg-[#111113] p-5">
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className="mt-3 h-7 w-20" />
      <Skeleton className="mt-3 h-3 w-40" />
    </div>
  );
}
