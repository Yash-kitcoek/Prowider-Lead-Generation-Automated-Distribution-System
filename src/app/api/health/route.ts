import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    throw new AppError("DATABASE_UNAVAILABLE", "Database is not reachable");
  }
  return ok({ database: "up" });
});
