import { requireAdmin } from "@/lib/auth";
import { ok, route } from "@/lib/http";
import { runInvariantChecks } from "@/lib/invariants";

export const GET = route(async (request) => {
  await requireAdmin(request);
  return ok(await runInvariantChecks());
});
