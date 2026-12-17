import type { NextRequest } from "next/server";
import { SeededWinterRailProvider } from "@/lib/providers";
import { searchTrains } from "@/lib/services/train-search-service";
import { apiSuccess, withApiErrorHandling } from "@/lib/utils/api-response";

export const GET = withApiErrorHandling(async (request: NextRequest) => {
  const sp = request.nextUrl.searchParams;
  const provider = new SeededWinterRailProvider();

  const result = await searchTrains(
    {
      q: sp.get("q") ?? undefined,
      origin: sp.get("origin") ?? undefined,
      destination: sp.get("destination") ?? undefined,
      date: sp.get("date") ?? undefined,
      corridorId: sp.get("corridorId") ?? undefined,
      status: sp.get("status") ?? undefined,
      sortBy: sp.get("sortBy") ?? undefined,
      sortDir: sp.get("sortDir") ?? undefined,
    },
    provider,
  );

  return apiSuccess(result, {
    dataSource: "seeded",
  });
});
