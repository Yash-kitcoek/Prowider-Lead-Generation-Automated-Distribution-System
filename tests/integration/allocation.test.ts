import { describe, expect, it, vi } from "vitest";
import { allocateLead, retryPendingLeads } from "@/lib/allocation/allocate";
import { prisma } from "@/lib/db";
import { createLead, submitLead } from "@/lib/leads";
import type { ServiceId } from "@/lib/validation";
import { cursorOf, expectInvariants, leadInput, useQuota as setUsage } from "./helpers";

async function allocateMany(serviceId: ServiceId, count: number) {
  const providerIds: number[][] = [];
  for (let index = 0; index < count; index++) {
    const result = await submitLead(leadInput(serviceId));
    if (result.status !== "ALLOCATED") throw new Error(`Unexpected ${result.pendingReason}`);
    providerIds.push(result.providerIds);
  }
  return providerIds;
}

async function expectPending(serviceId: ServiceId, pendingReason: string) {
  const cursor = await cursorOf(serviceId);
  const usage = await prisma.providerQuotaPeriod.findMany({ select: { id: true, leadsUsed: true }, orderBy: { id: "asc" } });
  const result = await submitLead(leadInput(serviceId));
  expect(result).toMatchObject({ status: "PENDING_ALLOCATION", pendingReason });
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: result.leadId }, include: { assignments: true } });
  expect(lead).toMatchObject({ status: "PENDING_ALLOCATION", pendingReason, assignments: [] });
  expect(await cursorOf(serviceId)).toBe(cursor);
  expect(
    await prisma.providerQuotaPeriod.findMany({ select: { id: true, leadsUsed: true }, orderBy: { id: "asc" } }),
  ).toEqual(usage);
}

describe("who receives a lead", () => {
  it("Service 1: Provider 1 plus two of 2, 3, 4 in rotation", async () => {
    expect(await allocateMany(1, 4)).toEqual([[1, 2, 3], [1, 2, 4], [1, 3, 4], [1, 2, 3]]);
    await expectInvariants();
  });

  it("Service 2: Provider 5 plus two of 6, 7, 8 in rotation", async () => {
    expect(await allocateMany(2, 4)).toEqual([[5, 6, 7], [5, 6, 8], [5, 7, 8], [5, 6, 7]]);
    await expectInvariants();
  });

  it("Service 3: Providers 1 and 4 plus one of the pool in rotation", async () => {
    expect(await allocateMany(3, 7)).toEqual([
      [1, 2, 4], [1, 3, 4], [1, 4, 5], [1, 4, 6], [1, 4, 7], [1, 4, 8], [1, 2, 4],
    ]);
    await expectInvariants();
  });

  it("writes three notification jobs with the assignments", async () => {
    const { leadId } = await submitLead(leadInput(1));
    expect(await prisma.notificationOutbox.count({ where: { assignment: { leadId } } })).toBe(3);
  });
});

describe("rotation", () => {
  it("keeps a separate cursor per service and survives a restart", async () => {
    await allocateMany(1, 1);
    expect([await cursorOf(1), await cursorOf(2), await cursorOf(3)]).toEqual([2, 0, 0]);

    // Same effect as a new process: fresh modules, fresh client, nothing kept in memory.
    vi.resetModules();
    delete (globalThis as { prisma?: unknown }).prisma;
    const restarted = await import("@/lib/leads");
    const { prisma: newClient } = await import("@/lib/db");
    expect(newClient).not.toBe(prisma);
    expect(await restarted.submitLead(leadInput(1))).toMatchObject({ providerIds: [1, 2, 4] });
    await newClient.$disconnect();
  });

  it("skips inactive, unsubscribed and full providers without stalling", async () => {
    await prisma.provider.update({ where: { id: 2 }, data: { isActive: false } });
    await prisma.provider.update({ where: { id: 3 }, data: { subscriptionStatus: "EXPIRED" } });
    await setUsage(5, 10);
    expect(await allocateMany(3, 4)).toEqual([[1, 4, 6], [1, 4, 7], [1, 4, 8], [1, 4, 6]]);
  });
});

describe("pending leads get zero assignments", () => {
  it("when a mandatory provider is inactive", async () => {
    await prisma.provider.update({ where: { id: 1 }, data: { isActive: false } });
    await expectPending(1, "MANDATORY_PROVIDER_INACTIVE");
  });

  it("when either mandatory provider of Service 3 is out", async () => {
    await prisma.provider.update({ where: { id: 4 }, data: { isActive: false } });
    await expectPending(3, "MANDATORY_PROVIDER_INACTIVE");
  });

  it("when a mandatory subscription is not active", async () => {
    await prisma.provider.update({ where: { id: 5 }, data: { subscriptionStatus: "EXPIRED" } });
    await expectPending(2, "MANDATORY_PROVIDER_SUBSCRIPTION_INACTIVE");
  });

  it("when a mandatory quota period has run out", async () => {
    await prisma.providerQuotaPeriod.updateMany({
      where: { providerId: 5 },
      data: { periodStart: new Date("2020-01-01"), periodEnd: new Date("2020-02-01") },
    });
    await expectPending(2, "MANDATORY_PROVIDER_SUBSCRIPTION_INACTIVE");
  });

  it("when a mandatory quota is full", async () => {
    await setUsage(1, 10);
    await expectPending(1, "MANDATORY_PROVIDER_QUOTA_EXHAUSTED");
  });

  it("when the optional pool cannot fill both slots", async () => {
    await setUsage(2, 10);
    await setUsage(3, 10);
    await expectPending(1, "INSUFFICIENT_ELIGIBLE_PROVIDERS");
  });
});

describe("failure and recovery", () => {
  it("rolls everything back when a late step fails, then recovers on retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await prisma.$executeRaw`CREATE FUNCTION fail_outbox() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'outbox down'; END $$`;
    await prisma.$executeRaw`CREATE TRIGGER fail_outbox BEFORE INSERT ON "NotificationOutbox"
      FOR EACH ROW EXECUTE FUNCTION fail_outbox()`;
    try {
      await expectPending(1, "ALLOCATION_ERROR");
      expect(await prisma.leadAssignment.count()).toBe(0);
    } finally {
      await prisma.$executeRaw`DROP FUNCTION fail_outbox() CASCADE`;
    }
    expect(await retryPendingLeads("test")).toMatchObject([{ status: "ALLOCATED", providerIds: [1, 2, 3] }]);
    await expectInvariants();
  });

  it("allocates waiting leads oldest first and never twice", async () => {
    await prisma.provider.update({ where: { id: 1 }, data: { isActive: false } });
    const first = await submitLead(leadInput(1));
    const second = await submitLead(leadInput(1));
    await prisma.provider.update({ where: { id: 1 }, data: { isActive: true } });
    expect((await retryPendingLeads("test")).map(({ leadId }) => leadId)).toEqual([first.leadId, second.leadId]);
    expect(await allocateLead(first.leadId)).toEqual({ status: "ALLOCATED", providerIds: [1, 2, 3] });
    expect(await prisma.leadAssignment.count()).toBe(6);
    await expectInvariants();
  });

  it("reports an unknown lead", async () => {
    await expect(allocateLead("00000000-0000-7000-8000-000000000000")).rejects.toMatchObject({ status: 404 });
  });

  it("saves the lead before allocation runs", async () => {
    const { id } = await createLead(leadInput(1));
    expect(await prisma.lead.findUnique({ where: { id } })).toMatchObject({ status: "PENDING_ALLOCATION" });
  });
});
