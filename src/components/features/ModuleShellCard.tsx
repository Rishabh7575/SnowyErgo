import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataSourceBadge,
  SectionHeader,
} from "@/components/ui";

export function ModuleShellCard({
  title,
  description,
  phaseNote = "Module shell established in Phase 2; interactive workflows connect in Phase 4/5.",
}: {
  title: string;
  description: string;
  phaseNote?: string;
}) {
  return (
    <div className="space-y-6">
      <SectionHeader
        title={title}
        subtitle={description}
        badge={<DataSourceBadge sourceType="seeded" isSimulated />}
      />
      <Card>
        <CardHeader>
          <CardTitle>{title} Workspace</CardTitle>
          <CardDescription>{phaseNote}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-2xl text-xs text-[#94A3B8]">
            Navigation, responsive layout, design tokens, and typography are
            active for this route. Core intelligence engines are already wired in{" "}
            <code className="rounded bg-[#101827] px-1.5 py-0.5 font-mono text-[#53B8E8]">
              src/lib/engines
            </code>
            .
          </p>
          <Link href="/dashboard">
            <Button
              variant="secondary"
              size="sm"
              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
            >
              Back to Overview
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
