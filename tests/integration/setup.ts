import { afterAll, beforeEach, vi } from "vitest";
import { seedReferenceData } from "../../prisma/seed-data";
import { testDatabaseUrl } from "../test-database";
import { WORKERS } from "./global-setup";

process.env.DATABASE_URL = testDatabaseUrl(`w${((Number(process.env.VITEST_POOL_ID) - 1) % WORKERS) + 1}`);
process.env.SESSION_SECRET = "s".repeat(32);
process.env.PAYMENT_WEBHOOK_SECRET = "w".repeat(32);
process.env.CRON_SECRET = "c".repeat(32);
delete process.env.RESEND_API_KEY;

// Request-scoped Next.js APIs do not exist outside a server, so only these are replaced.
export const cookieJar = new Map<string, { value: string; options?: object }>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => cookieJar.get(name),
    set: (name: string, value: string, options: object) => cookieJar.set(name, { value, options }),
    delete: (name: string) => cookieJar.delete(name),
  }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => undefined }));

const { prisma } = await import("@/lib/db");

beforeEach(async () => {
  cookieJar.clear();
  await prisma.$executeRaw`TRUNCATE "Service", "Provider", "Lead", "Payment", "User", "AuditLog", "RateLimit" CASCADE`;
  await seedReferenceData(prisma);
});
afterAll(() => prisma.$disconnect());
