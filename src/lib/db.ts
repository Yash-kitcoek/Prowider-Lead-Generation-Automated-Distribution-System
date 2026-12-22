import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 10 }),
    // Allocations for one service queue on a row lock, so a burst needs patience here.
    transactionOptions: { maxWait: 15_000, timeout: 20_000 },
  });
}

/** One client per process; the global survives Next.js hot reloads in development. */
export const prisma = (globalForPrisma.prisma ??= createClient());

export type Tx = Prisma.TransactionClient;
