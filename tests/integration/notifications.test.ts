import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { submitLead } from "@/lib/leads";
import { MAX_ATTEMPTS } from "@/lib/notifications/backoff";
import { processOutbox, requeueNotifications } from "@/lib/notifications/outbox";
import type { Notification, NotificationSender } from "@/lib/notifications/sender";
import { expectInvariants, leadInput } from "./helpers";

function fakeSender(send: (notification: Notification) => Promise<void> = async () => undefined) {
  return { mode: "simulated", send: vi.fn(send) } satisfies NotificationSender;
}
const down = () => fakeSender(() => Promise.reject(new Error("SMTP down")));
const makeDue = () => prisma.notificationOutbox.updateMany({ data: { nextAttemptAt: new Date(0) } });

async function expectLeadIntact() {
  expect(await prisma.lead.count({ where: { status: "ALLOCATED" } })).toBe(1);
  expect(await prisma.leadAssignment.count()).toBe(3);
  expect(await prisma.notificationOutbox.count()).toBe(3);
  await expectInvariants();
}

describe("notification outbox", () => {
  it("sends each job once", async () => {
    await submitLead(leadInput(1));
    const sender = fakeSender();
    expect(await processOutbox(sender)).toMatchObject({ claimed: 3, sent: 3, failed: 0 });
    expect(await processOutbox(sender)).toMatchObject({ claimed: 0 });
    expect(sender.send).toHaveBeenCalledTimes(3);
    expect(await prisma.notificationOutbox.count({ where: { status: "SENT", sentAt: { not: null } } })).toBe(3);
  });

  it("keeps the lead when delivery fails and succeeds on retry", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await submitLead(leadInput(1));
    expect(await processOutbox(down())).toMatchObject({ failed: 3 });
    for (const job of await prisma.notificationOutbox.findMany()) {
      expect(job).toMatchObject({ status: "RETRY", attempts: 1, lastError: "SMTP down", leaseToken: null });
      expect(job.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    }
    await expectLeadIntact();
    expect(await processOutbox(fakeSender())).toMatchObject({ claimed: 0 });

    expect(await requeueNotifications("test", undefined, false)).toBe(3);
    expect(await processOutbox(fakeSender())).toMatchObject({ sent: 3 });
    expect(await prisma.notificationOutbox.count({ where: { status: "SENT", attempts: 2 } })).toBe(3);
    await expectLeadIntact();
  });

  it("honours the simulated failure flag until it is cleared", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await submitLead(leadInput(1), { simulateNotificationFailure: true });
    const sender = fakeSender();
    expect(await processOutbox(sender)).toMatchObject({ failed: 3 });
    expect(sender.send).not.toHaveBeenCalled();
    const [job] = await prisma.notificationOutbox.findMany();
    expect(await requeueNotifications("test", job.id, false)).toBe(1);
    expect(await processOutbox(sender)).toMatchObject({ claimed: 1, sent: 1 });
    await expectLeadIntact();
  });

  it("gives up after the maximum, until an admin retries", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await submitLead(leadInput(1));
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      await makeDue();
      await processOutbox(down());
    }
    expect(await prisma.notificationOutbox.count({ where: { status: "FAILED", attempts: MAX_ATTEMPTS } })).toBe(3);
    await makeDue();
    expect(await processOutbox(fakeSender())).toMatchObject({ claimed: 0 });
    await requeueNotifications("test", undefined, false);
    expect(await processOutbox(fakeSender())).toMatchObject({ sent: 3 });
  });

  it("never hands one job to two concurrent workers", async () => {
    for (let index = 0; index < 5; index++) await submitLead(leadInput(1));
    const sender = fakeSender(() => new Promise((resolve) => setTimeout(resolve, 50)));
    await Promise.all(Array.from({ length: 6 }, () => processOutbox(sender)));
    const keys = sender.send.mock.calls.map(([{ idempotencyKey }]) => idempotencyKey);
    expect(keys).toHaveLength(15);
    expect(new Set(keys).size).toBe(15);
  });

  it("reclaims the jobs of a crashed worker after the lease", async () => {
    await submitLead(leadInput(1));
    const lease = (leaseExpiresAt: Date) =>
      prisma.notificationOutbox.updateMany({ data: { status: "PROCESSING", leaseExpiresAt } });
    await lease(new Date(Date.now() + 60_000));
    expect(await processOutbox(fakeSender())).toMatchObject({ claimed: 0 });
    await lease(new Date(Date.now() - 1000));
    expect(await processOutbox(fakeSender())).toMatchObject({ sent: 3 });
  });
});
