import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as demoLogin } from "@/app/api/auth/demo/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as dashboardLeads } from "@/app/api/dashboard/leads/route";
import { GET as dashboardProviders } from "@/app/api/dashboard/providers/route";
import { GET as dashboardUpdates } from "@/app/api/dashboard/updates/route";
import { GET as health } from "@/app/api/health/route";
import { GET as cron, POST as processNow } from "@/app/api/internal/notifications/process/route";
import { POST as createLead } from "@/app/api/leads/route";
import { POST as subscribe } from "@/app/api/subscribe/route";
import { POST as generateBatch } from "@/app/api/test-tools/generate-batch/route";
import { GET as invariants } from "@/app/api/test-tools/invariants/route";
import { POST as providerState } from "@/app/api/test-tools/provider-state/route";
import { POST as retryAllocation } from "@/app/api/test-tools/retry-allocation/route";
import { POST as retryNotifications } from "@/app/api/test-tools/retry-notifications/route";
import { POST as simulateWebhook } from "@/app/api/test-tools/simulate-webhook/route";
import { GET as testState } from "@/app/api/test-tools/state/route";
import { prisma } from "@/lib/db";
import { submitLead } from "@/lib/leads";
import { hashPassword } from "@/lib/password";
import { createSessionToken, SESSION_COOKIE } from "@/lib/session";
import { seedReferenceData } from "../../prisma/seed-data";
import { apiRequest, leadInput } from "./helpers";
import { cookieJar } from "./setup";

const EMAIL = "admin@example.com";
const PASSWORD = "integration-password";
let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

let adminId: string;
beforeEach(async () => {
  adminId = (await prisma.user.create({ data: { email: EMAIL, passwordHash, role: "ADMIN" } })).id;
});

const signIn = (id = adminId) => cookieJar.set(SESSION_COOKIE, { value: createSessionToken(id) });

async function call(handler: (request: Request) => Promise<Response>, ...args: Parameters<typeof apiRequest>) {
  const response = await handler(apiRequest(...args));
  return { status: response.status, ...(await response.json()) };
}

describe("database", () => {
  it("agrees with the application about the current time", async () => {
    await prisma.rateLimit.create({ data: { key: "clock", windowStart: new Date() } });
    const [{ drift }] = await prisma.$queryRaw<{ drift: number }[]>`
      SELECT abs(extract(epoch FROM now() - "windowStart"))::float8 AS "drift" FROM "RateLimit"`;
    expect(drift).toBeLessThan(60);
  });

  it("seeds exactly the required mapping, any number of times", async () => {
    await seedReferenceData(prisma);
    const providers = await prisma.provider.findMany({ orderBy: { id: "asc" }, include: { services: { orderBy: { serviceId: "asc" } }, quotaPeriods: true } });
    expect(providers.map(({ services }) => services.map(({ serviceId }) => serviceId))).toEqual([
      [1, 3], [1, 3], [1, 3], [1, 3], [2, 3], [2, 3], [2, 3], [2, 3],
    ]);
    expect(providers.every(({ quotaPeriods: [period, ...rest] }) => period.quotaLimit === 10 && rest.length === 0)).toBe(true);
    expect(await prisma.service.count()).toBe(3);
  });

  it("does not undo live state when seeded again", async () => {
    await prisma.provider.update({ where: { id: 1 }, data: { isActive: false, subscriptionStatus: "EXPIRED" } });
    await seedReferenceData(prisma);
    expect(await prisma.provider.findUnique({ where: { id: 1 } })).toMatchObject({ isActive: false, subscriptionStatus: "EXPIRED" });
  });

  it("refuses an 11th lead and a repeated assignment by itself", async () => {
    await expect(prisma.providerQuotaPeriod.updateMany({ where: { providerId: 1 }, data: { leadsUsed: 11 } })).rejects.toThrow();
    await submitLead(leadInput(1));
    const { leadId, providerId, quotaPeriodId } = await prisma.leadAssignment.findFirstOrThrow();
    await expect(prisma.leadAssignment.create({ data: { leadId, providerId, quotaPeriodId } })).rejects.toMatchObject({ code: "P2002" });
  });
});

describe("public API", () => {
  it("reports health", async () => expect(await call(health, "/api/health")).toMatchObject({ status: 200 }));

  it("creates, rejects duplicates and validates", async () => {
    const lead = leadInput(1);
    expect(await call(createLead, "/api/leads", lead)).toMatchObject({ status: 201, data: { status: "ALLOCATED", providerIds: [1, 2, 3] } });
    expect(await call(createLead, "/api/leads", lead)).toMatchObject({ status: 409, error: { code: "DUPLICATE_ENQUIRY" } });
    expect(await call(createLead, "/api/leads", { ...lead, serviceId: 2 })).toMatchObject({ status: 201 });
    expect(await call(createLead, "/api/leads", { ...lead, mobile: "123" })).toMatchObject({ status: 422, error: { fields: { mobile: [expect.any(String)] } } });
    expect(await call(createLead, "/api/leads", "{")).toMatchObject({ status: 400 });
  });

  it("limits repeated submissions per client", async () => {
    const send = (ip: string) => call(createLead, "/api/leads", {}, { "x-forwarded-for": ip });
    // A minute can roll over mid-test, so allow for one fresh window.
    const statuses = [];
    for (let index = 0; index < 121; index++) statuses.push((await send("203.0.113.1")).status);
    expect(statuses.slice(0, 20)).toEqual(Array(20).fill(422));
    expect(statuses).toContain(429);
    expect((await send("203.0.113.2")).status).toBe(422);
    expect(JSON.stringify(await prisma.rateLimit.findMany())).not.toContain("203.0.113");
  });

  it("does not write a full mobile number to the audit log", async () => {
    await submitLead(leadInput(1, { mobile: "9876543210" }));
    expect(JSON.stringify(await prisma.auditLog.findMany())).not.toContain("9876543210");
  });
});

describe("login", () => {
  const attempt = (email: string, password: string) => call(login, "/api/auth/login", { email, password });

  it("sets a protected cookie and clears it on logout", async () => {
    expect(await attempt(EMAIL.toUpperCase(), PASSWORD)).toMatchObject({ status: 200 });
    expect(cookieJar.get(SESSION_COOKIE)?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 28_800 });
    expect(await call(dashboardProviders, "/api/dashboard/providers")).toMatchObject({ status: 200 });
    await call(logout, "/api/auth/logout", {});
    expect(await call(dashboardProviders, "/api/dashboard/providers")).toMatchObject({ status: 401 });
  });

  it("lets a visitor in as demo admin, but not from another site", async () => {
    const evil = await call(demoLogin, "/api/auth/demo", {}, { origin: "https://evil.example" });
    expect(evil).toMatchObject({ status: 403 });
    expect(cookieJar.size).toBe(0);
    expect(await call(demoLogin, "/api/auth/demo", {})).toMatchObject({ status: 200, data: { role: "ADMIN" } });
    expect(await call(dashboardProviders, "/api/dashboard/providers")).toMatchObject({ status: 200 });
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrongPassword = await attempt(EMAIL, "nope");
    expect(wrongPassword).toMatchObject({ status: 401, error: { code: "INVALID_CREDENTIALS" } });
    expect(await attempt("nobody@example.com", "nope")).toEqual(wrongPassword);
    expect(cookieJar.size).toBe(0);
  });
});

const ADMIN_GET = { dashboardProviders, dashboardLeads, dashboardUpdates, invariants, testState };
const ADMIN_POST = { subscribe, processNow, generateBatch, providerState, retryAllocation, retryNotifications, simulateWebhook };

describe("admin API protection", () => {
  it.each(Object.entries({ ...ADMIN_GET, ...ADMIN_POST }))("%s needs an admin session", async (name, handler) => {
    const args: Parameters<typeof apiRequest> = name in ADMIN_POST ? ["/", {}] : ["/"];
    expect(await call(handler, ...args)).toMatchObject({ status: 401 });
    cookieJar.set(SESSION_COOKIE, { value: `${adminId}.9999999999.${"0".repeat(64)}` });
    expect(await call(handler, ...args)).toMatchObject({ status: 401 });
    const provider = await prisma.user.create({ data: { email: "p@example.com", passwordHash, role: "PROVIDER" } });
    signIn(provider.id);
    expect(await call(handler, ...args)).toMatchObject({ status: 403, error: { code: "FORBIDDEN" } });
  });

  it.each(Object.entries(ADMIN_POST))("%s rejects another origin", async (_name, handler) => {
    signIn();
    expect(await call(handler, "/", {}, { origin: "https://evil.example" })).toMatchObject({ status: 403, error: { code: "CROSS_ORIGIN" } });
  });

  it("lets the scheduler in only with its secret", async () => {
    expect(await call(cron, "/")).toMatchObject({ status: 401 });
    expect(await call(cron, "/", undefined, { authorization: "Bearer wrong" })).toMatchObject({ status: 401 });
    expect(await call(cron, "/", undefined, { authorization: `Bearer ${process.env.CRON_SECRET}` })).toMatchObject({ status: 200 });
  });
});

describe("dashboard", () => {
  beforeEach(() => signIn());

  it("pages, searches and filters real assignments", async () => {
    for (let index = 0; index < 7; index++) await submitLead(leadInput(1, { customerName: `Customer ${index}` }));
    await submitLead(leadInput(3, { customerName: "Zoya 100%", city: "Nagpur", mobile: "8765432109" }));
    const get = async (query: string) => (await call(dashboardLeads, `/api/dashboard/leads?providerId=1&${query}`)).data;

    const pages = [await get("pageSize=3"), await get("pageSize=3&page=2"), await get("pageSize=3&page=3")];
    expect(pages.map(({ items, total, hasNextPage }) => [items.length, total, hasNextPage])).toEqual([[3, 8, true], [3, 8, true], [2, 8, false]]);
    const ids = pages.flatMap(({ items }) => items.map(({ leadId }: { leadId: string }) => leadId));
    expect(new Set(ids).size).toBe(8);
    expect(pages[0].items[0].customerName).toBe("Zoya 100%");

    expect((await get("search=zoya")).total).toBe(1);
    expect((await get("search=NAGPUR")).total).toBe(1);
    expect((await get("search=87654+32109")).total).toBe(1);
    expect((await get("search=%25")).total).toBe(1);
    expect((await get("serviceId=1")).total).toBe(7);
    expect((await get("serviceId=3&search=customer")).total).toBe(0);
    expect((await get("search='%3B+DROP+TABLE+x")).total).toBe(0);
  });

  it("returns all eight providers with matching quota and lists", async () => {
    await submitLead(leadInput(1));
    await prisma.provider.update({ where: { id: 5 }, data: { isActive: false } });
    await submitLead(leadInput(2));
    const { data } = await call(dashboardUpdates, "/api/dashboard/updates");
    expect(data.providers).toHaveLength(8);
    for (const provider of data.providers) {
      expect(provider.leads.total).toBe(provider.quota.used);
      expect(provider.receivedCount).toBe(provider.quota.used);
      expect(provider.quota.remaining).toBe(10 - provider.quota.used);
    }
    expect(data.providers.map(({ quota }: { quota: { used: number } }) => quota.used)).toEqual([1, 1, 1, 0, 0, 0, 0, 0]);
    expect(data.pending).toEqual({ total: 1, byReason: [{ reason: "MANDATORY_PROVIDER_INACTIVE", count: 1 }] });
  });

  it("rejects bad queries", async () => {
    expect(await call(dashboardLeads, "/api/dashboard/leads?providerId=9")).toMatchObject({ status: 400 });
    expect(await call(dashboardUpdates, "/api/dashboard/updates?serviceId=7")).toMatchObject({ status: 400 });
  });
});

describe("test tools", () => {
  beforeEach(() => signIn());

  it("runs a batch of 20 and a batch of duplicates", async () => {
    const mixed = await call(generateBatch, "/", { count: 20, service: "mixed" });
    expect(mixed.data).toMatchObject({ passed: true, created: 20, rejectedAsDuplicate: 0 });
    const duplicates = await call(generateBatch, "/", { count: 10, service: 2, duplicates: true });
    expect(duplicates.data).toMatchObject({ passed: true, created: 1, rejectedAsDuplicate: 9 });
    expect(await prisma.lead.count({ where: { isSynthetic: false } })).toBe(0);
    expect(await call(generateBatch, "/", { count: 5000, service: 1 })).toMatchObject({ status: 422 });
  });

  it("subscribing alone leaves the payment pending and the provider unchanged", async () => {
    await call(providerState, "/", { providerId: 2, subscriptionStatus: "EXPIRED" });
    const result = await call(subscribe, "/", { providerId: 2, plan: "MONTHLY" });
    expect(result).toMatchObject({ status: 201, data: { status: "PENDING", amount: 99_900, currency: "INR" } });
    expect(await prisma.provider.findUnique({ where: { id: 2 } })).toMatchObject({ subscriptionStatus: "EXPIRED" });
    expect(await prisma.providerQuotaPeriod.count({ where: { providerId: 2 } })).toBe(1);
  });

  it("cannot activate a subscription without a webhook", async () => {
    expect(await call(providerState, "/", { providerId: 2, subscriptionStatus: "ACTIVE" })).toMatchObject({ status: 422 });
  });

  it.each([
    ["success", [200], 2],
    ["failed", [200], 1],
    ["duplicate", [200, 200, 200], 2],
    ["invalid-signature", [401], 1],
  ])("simulates a %s webhook", async (mode, statuses, periods) => {
    const { data } = await call(simulateWebhook, "/", { providerId: 3, mode });
    expect(data.deliveries.map(({ httpStatus }: { httpStatus: number }) => httpStatus)).toEqual(statuses);
    expect(await prisma.providerQuotaPeriod.count({ where: { providerId: 3 } })).toBe(periods);
  });

  it("recovers pending leads and failed notifications", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await call(providerState, "/", { providerId: 1, isActive: false });
    await call(generateBatch, "/", { count: 1, service: 1 });
    expect((await call(testState, "/")).data.pendingLeads).toMatchObject([{ reason: "MANDATORY_PROVIDER_INACTIVE" }]);
    await call(providerState, "/", { providerId: 1, isActive: true });
    expect((await call(retryAllocation, "/", {})).data).toMatchObject({ retried: 1, allocated: 1 });
    expect((await call(processNow, "/", {})).data).toMatchObject({ sent: 3 });

    await call(generateBatch, "/", { count: 1, service: 2, simulateNotificationFailure: true });
    expect((await call(processNow, "/", {})).data).toMatchObject({ failed: 3 });
    expect((await call(testState, "/")).data.notifications).toHaveLength(3);
    expect((await call(retryNotifications, "/", {})).data).toMatchObject({ requeued: 3, sent: 3 });
    expect(await prisma.leadAssignment.count()).toBe(6);
    expect((await call(invariants, "/")).data).toMatchObject({ passed: true });
  });
});
