import { requireAdmin } from "@/lib/auth";
import { getProviderLeads } from "@/lib/dashboard";
import { ok, readQuery, route } from "@/lib/http";
import { dashboardLeadsQuery } from "@/lib/validation";

export const GET = route(async (request) => {
  await requireAdmin(request);
  const { providerId, page, ...filters } = readQuery(request, dashboardLeadsQuery);
  return ok((await getProviderLeads(new Map([[providerId, page]]), filters)).get(providerId));
});
