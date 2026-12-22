import { describe, expect, it } from "vitest";
import { allocateLead } from "@/lib/allocation/allocate";
import { prisma } from "@/lib/db";
import { createLead, submitLead } from "@/lib/leads";
import type { ServiceId } from "@/lib/validation";
import { expectInvariants, leadInput } from "./helpers";

const burst = (count: number, service: (index: number) => ServiceId) =>
  Promise.all(Array.from({ length: count }, (_, index) => submitLead(leadInput(service(index)))));

const usedBy = async (providerId: number) =>
  (await prisma.providerQuotaPeriod.findFirstOrThrow({ where: { providerId } })).leadsUsed;

describe("concurrent leads", () => {
  it.each([10, 20])("%i mixed leads at once keep every invariant", async (count) => {
    const results = await burst(count, (index) => ((index % 3) + 1) as ServiceId);
    expect(results).toHaveLength(count);
    expect(await prisma.lead.count()).toBe(count);
    await expectInvariants();
  });

  it("stops at exactly 10 when 25 leads compete for one mandatory provider", async () => {
    const results = await burst(25, () => 2);
    expect(results.filter(({ status }) => status === "ALLOCATED")).toHaveLength(10);
    expect(results.filter((result) => "pendingReason" in result && result.pendingReason === "MANDATORY_PROVIDER_QUOTA_EXHAUSTED")).toHaveLength(15);
    expect(await usedBy(5)).toBe(10);
    await expectInvariants();
  });

  it("shares Providers 1 and 4 safely between Service 1 and Service 3", async () => {
    const results = await burst(30, (index) => (index % 2 ? 1 : 3));
    expect(results.filter(({ status }) => status === "ALLOCATED").length).toBeLessThanOrEqual(10);
    expect(await usedBy(1)).toBeLessThanOrEqual(10);
    expect(await usedBy(4)).toBeLessThanOrEqual(10);
    expect(results.some((result) => "pendingReason" in result && result.pendingReason === "ALLOCATION_ERROR")).toBe(false);
    await expectInvariants();
  });

  it("allocates one lead once when attempts race", async () => {
    const { id } = await createLead(leadInput(1));
    const results = await Promise.all(Array.from({ length: 8 }, () => allocateLead(id)));
    expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
    expect(await prisma.leadAssignment.count()).toBe(3);
    await expectInvariants();
  });
});

describe("duplicate enquiries", () => {
  it("creates one lead from ten simultaneous copies", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, index) =>
        submitLead(leadInput(1, { mobile: index % 2 ? "9876543210" : "+91 98765-43210" })),
      ),
    );
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toMatchObject({ status: 409, code: "DUPLICATE_ENQUIRY" });
    }
    expect(await prisma.lead.count()).toBe(1);
    await expectInvariants();
  });

  it("accepts the same mobile for another service", async () => {
    await submitLead(leadInput(1, { mobile: "9876543210" }));
    await submitLead(leadInput(2, { mobile: "9876543210" }));
    expect(await prisma.lead.count()).toBe(2);
  });
});
