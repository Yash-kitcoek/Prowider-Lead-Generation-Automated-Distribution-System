import { expect } from "vitest";
import { prisma } from "@/lib/db";
import { runInvariantChecks } from "@/lib/invariants";
import type { LeadInput, ServiceId } from "@/lib/validation";

let sequence = 0;

export function leadInput(serviceId: ServiceId, overrides: Partial<LeadInput> = {}): LeadInput {
  return {
    customerName: "Test Customer",
    mobile: `9${String(++sequence).padStart(9, "0")}`,
    city: "Pune",
    serviceId,
    description: "Integration test lead",
    ...overrides,
  };
}

export const useQuota = (providerId: number, leadsUsed: number) =>
  prisma.providerQuotaPeriod.updateMany({ where: { providerId }, data: { leadsUsed } });

export async function cursorOf(serviceId: number) {
  return (await prisma.rotationState.findUniqueOrThrow({ where: { serviceId } })).cursorIndex;
}

export async function expectInvariants() {
  const { checks } = await runInvariantChecks();
  expect(checks.filter((check) => check.status === "FAIL")).toEqual([]);
}

export function apiRequest(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost:3000${path}`, {
    method: body === undefined ? "GET" : "POST",
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    headers: { host: "localhost:3000", origin: "http://localhost:3000", ...headers },
  });
}
