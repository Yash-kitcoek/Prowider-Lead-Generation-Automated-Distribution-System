import { requireAdmin } from "@/lib/auth";
import { ok, readBody, route } from "@/lib/http";
import { processOutbox, requeueNotifications } from "@/lib/notifications/outbox";
import { retryNotificationsSchema } from "@/lib/validation";

export const POST = route(async (request) => {
  const admin = await requireAdmin(request);
  const { id, simulateFailure } = await readBody(request, retryNotificationsSchema);
  const requeued = await requeueNotifications(admin.id, id, simulateFailure);
  return ok({ requeued, ...(await processOutbox()) });
});
