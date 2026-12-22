import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const TIMESTAMP_TOLERANCE_SECONDS = 300;

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Canonical message: `<eventId>.<unix seconds>.<exact raw body>`. */
export function signWebhook(secret: string, eventId: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${eventId}.${timestamp}.${rawBody}`).digest("hex");
}

export function verifyWebhookSignature(
  secret: string,
  eventId: string,
  timestamp: string,
  rawBody: string,
  signature: string,
): boolean {
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(signWebhook(secret, eventId, timestamp, rawBody), "hex");
  return timingSafeEqual(Buffer.from(signature, "hex"), expected);
}

export function isFreshTimestamp(timestamp: string, now = Date.now()): boolean {
  return /^\d{10}$/.test(timestamp) && Math.abs(now / 1000 - Number(timestamp)) <= TIMESTAMP_TOLERANCE_SECONDS;
}
