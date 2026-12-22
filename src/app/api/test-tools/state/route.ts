import { requireAdmin } from "@/lib/auth";
import { ok, route } from "@/lib/http";
import { getTestToolsState } from "@/lib/test-tools";

export const GET = route(async (request) => {
  await requireAdmin(request);
  return ok(await getTestToolsState());
});
