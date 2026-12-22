import { requireAdmin } from "@/lib/auth";
import { ok, readBody, route } from "@/lib/http";
import { createPendingPayment } from "@/lib/payments/subscriptions";
import { subscribeSchema } from "@/lib/validation";

export const POST = route(async (request) => {
  const admin = await requireAdmin(request);
  const { providerId } = await readBody(request, subscribeSchema);
  const { id, reference, amount, currency, status } = await createPendingPayment(providerId, admin.id);
  return ok({ paymentId: id, reference, amount, currency, status }, 201);
});
