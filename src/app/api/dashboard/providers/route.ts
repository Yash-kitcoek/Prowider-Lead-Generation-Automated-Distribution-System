import { requireAdmin } from "@/lib/auth";
import { getProviderSummaries } from "@/lib/dashboard";
import { ok, route } from "@/lib/http";

export const GET = route(async (request) => {
  await requireAdmin(request);
  return ok(await getProviderSummaries());
});
