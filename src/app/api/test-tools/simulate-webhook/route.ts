import { randomUUID } from "node:crypto";
import { POST as webhook } from "@/app/api/webhook/payment-success/route";
import { requireAdmin } from "@/lib/auth";
import { requireSecret } from "@/lib/env";
import { ok, readBody, route } from "@/lib/http";
import { signWebhook } from "@/lib/payments/signature";
import { createPendingPayment } from "@/lib/payments/subscriptions";
import { simulateWebhookSchema, type WebhookPayload } from "@/lib/validation";

/** Plays the payment gateway: signs an event here and hands it to the real webhook handler. */
export const POST = route(async (request) => {
  const admin = await requireAdmin(request);
  const { providerId, mode } = await readBody(request, simulateWebhookSchema);
  const { reference, amount, currency } = await createPendingPayment(providerId, admin.id);

  const payload: WebhookPayload = {
    type: mode === "failed" ? "payment.failed" : "payment.succeeded",
    data: { reference, providerId, amount, currency },
  };
  const rawBody = JSON.stringify(payload);
  const eventId = `evt_${randomUUID()}`;
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature =
    mode === "invalid-signature"
      ? "0".repeat(64)
      : signWebhook(requireSecret("PAYMENT_WEBHOOK_SECRET"), eventId, timestamp, rawBody);

  const deliver = async () => {
    const response = await webhook(
      new Request(new URL("/api/webhook/payment-success", request.url), {
        method: "POST",
        body: rawBody,
        headers: {
          "x-prowider-event-id": eventId,
          "x-prowider-timestamp": timestamp,
          "x-prowider-signature": signature,
        },
      }),
    );
    return { httpStatus: response.status, response: await response.json() };
  };
  // Duplicate mode: two at the same moment, then a late replay.
  const deliveries = await Promise.all(mode === "duplicate" ? [deliver(), deliver()] : [deliver()]);
  if (mode === "duplicate") deliveries.push(await deliver());
  return ok({ reference, eventId, deliveries });
});
