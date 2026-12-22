import "server-only";
import { randomUUID } from "node:crypto";
import type { WebhookOutcome } from "@/generated/prisma/client";
import { audit } from "../audit";
import { prisma, type Tx } from "../db";
import { AppError } from "../errors";
import { withTransactionRetry } from "../transaction-retry";
import type { WebhookPayload } from "../validation";
import { sha256 } from "./signature";

/** Price is decided here, never by the browser. Amount in paise. */
export const MONTHLY_PLAN = { amount: 99_900, currency: "INR", quotaLimit: 10 };

/** Records the intent to pay. Deliberately touches neither subscription nor quota. */
export async function createPendingPayment(providerId: number, actor: string) {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.create({
      data: {
        reference: `pay_${randomUUID()}`,
        providerId,
        amount: MONTHLY_PLAN.amount,
        currency: MONTHLY_PLAN.currency,
      },
    });
    await audit(tx, actor, "payment.created", "Payment", payment.id, { providerId });
    return payment;
  });
}

type LockedPayment = { id: string; providerId: number; amount: number; currency: string; status: string };
type EventResult = { duplicate: boolean; outcome: WebhookOutcome | null };

/** Applies an event whose signature and timestamp the caller has already verified. */
export async function processPaymentEvent(eventId: string, rawBody: string, payload: WebhookPayload) {
  const result = await withTransactionRetry(() =>
    prisma.$transaction((tx) => processInTransaction(tx, eventId, sha256(rawBody), payload)),
  );
  // Thrown only after the commit, so the rejected event stays in the history.
  if (result === "EVENT_ID_REUSED") {
    throw new AppError("EVENT_ID_REUSED", "This event id was already used with a different payload");
  }
  if (!result.duplicate && result.outcome === "REJECTED_UNKNOWN_PAYMENT") {
    throw new AppError("UNKNOWN_PAYMENT", "Payment reference not found");
  }
  if (!result.duplicate && result.outcome === "REJECTED_MISMATCH") {
    throw new AppError("PAYMENT_MISMATCH", "Event does not match the recorded payment");
  }
  return result;
}

/** Lock order: Payment, Provider, ProviderQuotaPeriod. Allocation never locks Payment. */
async function processInTransaction(
  tx: Tx,
  eventId: string,
  payloadHash: string,
  { type, data }: WebhookPayload,
): Promise<EventResult | "EVENT_ID_REUSED"> {
  // Locked before the event insert: its foreign key would otherwise take a shared lock first, and
  // two different events for one payment could deadlock while upgrading it.
  const [payment] = await tx.$queryRaw<LockedPayment[]>`
    SELECT "id", "providerId", "amount", "currency", "status"::text FROM "Payment"
    WHERE "reference" = ${data.reference} FOR UPDATE`;

  // ON CONFLICT waits for a concurrent insert of the same event id, then reports 0 rows.
  const { count } = await tx.paymentEvent.createMany({
    data: [{ eventId, paymentId: payment?.id, type, payloadHash, signatureValid: true }],
    skipDuplicates: true,
  });
  if (count === 0) {
    const existing = await tx.paymentEvent.findUniqueOrThrow({ where: { eventId } });
    if (existing.payloadHash === payloadHash) return { duplicate: true, outcome: existing.outcome };
    await audit(tx, "webhook", "payment.event_id_reused", "PaymentEvent", existing.id);
    return "EVENT_ID_REUSED";
  }

  const outcome = await applyEvent(tx, payment, type, data);
  await tx.paymentEvent.update({ where: { eventId }, data: { outcome, processedAt: new Date() } });
  await audit(tx, "webhook", "payment.event_processed", "Payment", payment?.id, { outcome });
  return { duplicate: false, outcome };
}

async function applyEvent(
  tx: Tx,
  payment: LockedPayment | undefined,
  type: WebhookPayload["type"],
  data: WebhookPayload["data"],
): Promise<WebhookOutcome> {
  if (!payment) return "REJECTED_UNKNOWN_PAYMENT";
  if (
    payment.providerId !== data.providerId ||
    payment.amount !== data.amount ||
    payment.currency !== data.currency
  ) {
    return "REJECTED_MISMATCH";
  }
  if (payment.status !== "PENDING") return "IGNORED_PAYMENT_FINAL";

  if (type === "payment.failed") {
    await tx.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
    return "PAYMENT_FAILED";
  }

  const { providerId } = payment;
  await tx.$queryRaw`SELECT "id" FROM "Provider" WHERE "id" = ${providerId} FOR UPDATE`;
  await tx.payment.update({ where: { id: payment.id }, data: { status: "SUCCEEDED" } });
  await tx.provider.update({ where: { id: providerId }, data: { subscriptionStatus: "ACTIVE" } });
  // Truncated because rounding to milliseconds could place the start slightly in the future.
  const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`
    SELECT date_trunc('milliseconds', clock_timestamp()) AS "now"`;
  // Close the running period instead of resetting it, which keeps its usage for audit.
  await tx.providerQuotaPeriod.updateMany({
    where: { providerId, periodStart: { lt: now }, periodEnd: { gt: now } },
    data: { periodEnd: now },
  });
  await tx.$executeRaw`
    INSERT INTO "ProviderQuotaPeriod" ("id", "providerId", "periodStart", "periodEnd", "quotaLimit", "paymentId")
    VALUES (gen_random_uuid(), ${providerId}, ${now},
            (${now}::timestamptz AT TIME ZONE 'UTC' + interval '1 month') AT TIME ZONE 'UTC',
            ${MONTHLY_PLAN.quotaLimit}, ${payment.id}::uuid)`;
  return "PAYMENT_SUCCEEDED";
}
