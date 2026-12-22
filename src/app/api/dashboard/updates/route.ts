import { requireAdmin } from "@/lib/auth";
import { getDashboardSnapshot } from "@/lib/dashboard";
import { ok, readQuery, route } from "@/lib/http";
import { dashboardUpdatesQuery } from "@/lib/validation";

export const GET = route(async (request) => {
  await requireAdmin(request);
  const { pages, ...filters } = readQuery(request, dashboardUpdatesQuery);
  return ok(await getDashboardSnapshot(pages, filters));
});
