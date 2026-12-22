import { requireSecret } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { ok, parseJson, readRawBody, route } from "@/lib/http";
import { isFreshTimestamp, verifyWebhookSignature } from "@/lib/payments/signature";
import { processPaymentEvent } from "@/lib/payments/subscriptions";
import { webhookSchema } from "@/lib/validation";

/** Receives both payment outcomes. Nothing is parsed or written before the signature checks out. */
export const POST = route(async (request) => {
  const rawBody = await readRawBody(request);
  const eventId = request.headers.get("x-prowider-event-id") ?? "";
  const timestamp = request.headers.get("x-prowider-timestamp") ?? "";
  const signature = request.headers.get("x-prowider-signature") ?? "";
  const secret = requireSecret("PAYMENT_WEBHOOK_SECRET");
  if (
    !/^[\w-]{1,100}$/.test(eventId) ||
    !verifyWebhookSignature(secret, eventId, timestamp, rawBody, signature)
  ) {
    throw new AppError("INVALID_SIGNATURE", "Missing or invalid webhook signature");
  }
  if (!isFreshTimestamp(timestamp)) {
    throw new AppError("STALE_TIMESTAMP", "Webhook timestamp is outside the allowed window");
  }
  const payload = webhookSchema.safeParse(parseJson(rawBody));
  if (!payload.success) throw new AppError("VALIDATION_ERROR", "Unexpected webhook payload");
  return ok(await processPaymentEvent(eventId, rawBody, payload.data));
});
