import "server-only";
import { createHmac } from "node:crypto";
import { prisma } from "./db";
import { requireSecret } from "./env";
import { AppError } from "./errors";

const WINDOW_SECONDS = 60;

/**
 * Fixed window kept in PostgreSQL, so all server instances share it. The IP is stored only as a
 * keyed hash.
 * shortcut: trusts the first x-forwarded-for entry, which Vercel overwrites; behind another proxy,
 * make sure that proxy sets it too or clients can pick their own key.
 */
export async function enforceRateLimit(request: Request, action: string, limit: number) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const key = `${action}:${createHmac("sha256", requireSecret("SESSION_SECRET")).update(ip).digest("hex")}`;
  const [row] = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "windowStart", "count")
    VALUES (${key}, to_timestamp(floor(extract(epoch FROM now()) / ${WINDOW_SECONDS}::int) * ${WINDOW_SECONDS}::int), 1)
    ON CONFLICT ("key", "windowStart") DO UPDATE SET "count" = "RateLimit"."count" + 1
    RETURNING "count"`;
  if (row.count > limit) {
    throw new AppError("RATE_LIMITED", "Too many attempts. Please wait a minute and try again.");
  }
}
