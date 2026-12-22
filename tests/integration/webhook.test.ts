import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/webhook/payment-success/route";
import { prisma } from "@/lib/db";
import { signWebhook } from "@/lib/payments/signature";
import { createPendingPayment } from "@/lib/payments/subscriptions";
import { apiRequest, expectInvariants, useQuota as setUsage } from "./helpers";

const PROVIDER = 1;

async function pendingPayment() {
  await setUsage(PROVIDER, 7);
  await prisma.provider.update({ where: { id: PROVIDER }, data: { subscriptionStatus: "EXPIRED" } });
  return createPendingPayment(PROVIDER, "test");
}

type Payment = Awaited<ReturnType<typeof pendingPayment>>;

const body = ({ reference, providerId, amount, currency }: Payment, type = "payment.succeeded", data = {}) =>
  JSON.stringify({ type, data: { reference, providerId, amount, currency, ...data } });

type SendOptions = { eventId?: string; age?: number; signature?: string; signedBody?: string };

async function send(rawBody: string, { eventId = randomUUID(), age = 0, signature, signedBody = rawBody }: SendOptions = {}) {
  const timestamp = String(Math.floor(Date.now() / 1000) - age);
  const response = await POST(
    apiRequest("/api/webhook/payment-success", rawBody, {
      "x-prowider-event-id": eventId,
      "x-prowider-timestamp": timestamp,
      "x-prowider-signature": signature ?? signWebhook(process.env.PAYMENT_WEBHOOK_SECRET!, eventId, timestamp, signedBody),
    }),
  );
  return { status: response.status, ...(await response.json()) };
}

async function snapshot(payment: Payment) {
  const provider = await prisma.provider.findUniqueOrThrow({
    where: { id: PROVIDER },
    include: { quotaPeriods: { orderBy: { periodStart: "asc" } } },
  });
  const { status } = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
  return {
    payment: status,
    subscription: provider.subscriptionStatus,
    used: provider.quotaPeriods.map(({ leadsUsed }) => leadsUsed),
    periods: provider.quotaPeriods,
    events: await prisma.paymentEvent.count(),
  };
}
const UNCHANGED = { payment: "PENDING", subscription: "EXPIRED", used: [7], events: 0 };

describe("payment webhook", () => {
  it("changes nothing when a payment is only requested", async () => {
    expect(await snapshot(await pendingPayment())).toMatchObject(UNCHANGED);
  });

  it("activates the subscription, opens a fresh period and keeps the old one", async () => {
    const payment = await pendingPayment();
    expect(await send(body(payment))).toMatchObject({ status: 200, data: { duplicate: false, outcome: "PAYMENT_SUCCEEDED" } });
    const state = await snapshot(payment);
    expect(state).toMatchObject({ payment: "SUCCEEDED", subscription: "ACTIVE", used: [7, 0], events: 1 });
    const [old, current] = state.periods;
    expect(old.periodEnd).toEqual(current.periodStart);
    expect(current.quotaLimit).toBe(10);
    const days = (current.periodEnd.getTime() - current.periodStart.getTime()) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(28);
    expect(days).toBeLessThanOrEqual(31);
  });

  it("records a failed payment without touching subscription or quota", async () => {
    const payment = await pendingPayment();
    expect(await send(body(payment, "payment.failed"))).toMatchObject({ status: 200 });
    expect(await snapshot(payment)).toMatchObject({ payment: "FAILED", subscription: "EXPIRED", used: [7], events: 1 });
  });

  it.each<[string, SendOptions, string]>([
    ["wrong signature", { signature: "0".repeat(64) }, "INVALID_SIGNATURE"],
    ["missing signature", { signature: "" }, "INVALID_SIGNATURE"],
    ["body changed after signing", { signedBody: "{}" }, "INVALID_SIGNATURE"],
    ["old timestamp", { age: 301 }, "STALE_TIMESTAMP"],
    ["future timestamp", { age: -400 }, "STALE_TIMESTAMP"],
  ])("rejects %s with 401 and writes nothing", async (_name, options, code) => {
    const payment = await pendingPayment();
    expect(await send(body(payment), options)).toMatchObject({ status: 401, error: { code } });
    expect(await snapshot(payment)).toMatchObject(UNCHANGED);
  });

  it("applies ten simultaneous copies of one event once", async () => {
    const payment = await pendingPayment();
    const eventId = randomUUID();
    const results = await Promise.all(Array.from({ length: 10 }, () => send(body(payment), { eventId })));
    expect(results.every(({ status }) => status === 200)).toBe(true);
    expect(results.filter(({ data }) => !data.duplicate)).toHaveLength(1);
    expect(await snapshot(payment)).toMatchObject({ payment: "SUCCEEDED", used: [7, 0], events: 1 });
    await setUsage(PROVIDER, 0);
    await expectInvariants();
  });

  it("applies different simultaneous events for one payment once", async () => {
    const payment = await pendingPayment();
    const results = await Promise.all(Array.from({ length: 6 }, () => send(body(payment))));
    const outcomes = results.map(({ data }) => data.outcome).sort();
    expect(outcomes).toEqual([...Array(5).fill("IGNORED_PAYMENT_FINAL"), "PAYMENT_SUCCEEDED"]);
    expect(await snapshot(payment)).toMatchObject({ used: [7, 0], events: 6 });
  });

  it("rejects a reused event id with another payload", async () => {
    const payment = await pendingPayment();
    const eventId = randomUUID();
    await send(body(payment, "payment.failed"), { eventId });
    expect(await send(body(payment), { eventId })).toMatchObject({ status: 409, error: { code: "EVENT_ID_REUSED" } });
    expect(await snapshot(payment)).toMatchObject({ payment: "FAILED", subscription: "EXPIRED", used: [7] });
    expect(await prisma.auditLog.count({ where: { action: "payment.event_id_reused" } })).toBe(1);
  });

  it.each([
    ["amount", { amount: 1 }],
    ["currency", { currency: "USD" }],
    ["provider", { providerId: 2 }],
  ])("rejects a mismatched %s but keeps the event", async (_name, change) => {
    const payment = await pendingPayment();
    expect(await send(body(payment, "payment.succeeded", change))).toMatchObject({ status: 422, error: { code: "PAYMENT_MISMATCH" } });
    expect(await snapshot(payment)).toMatchObject({ ...UNCHANGED, events: 1 });
  });

  it("rejects an unknown payment reference", async () => {
    const payment = await pendingPayment();
    expect(await send(body(payment, "payment.succeeded", { reference: "pay_nope" }))).toMatchObject({ status: 404 });
    expect(await snapshot(payment)).toMatchObject({ ...UNCHANGED, events: 1 });
  });
});
