import { after } from "next/server";
import { retryPendingLeads } from "@/lib/allocation/allocate";
import { requireAdmin } from "@/lib/auth";
import { ok, readBody, route } from "@/lib/http";
import { processOutbox } from "@/lib/notifications/outbox";
import { retryAllocationSchema } from "@/lib/validation";

export const POST = route(async (request) => {
  const admin = await requireAdmin(request);
  const { leadId } = await readBody(request, retryAllocationSchema);
  const results = await retryPendingLeads(admin.id, leadId);
  after(() => processOutbox());
  const allocated = results.filter((result) => result.status === "ALLOCATED").length;
  return ok({ retried: results.length, allocated, results });
});
