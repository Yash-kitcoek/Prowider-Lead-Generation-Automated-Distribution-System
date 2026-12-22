import { timingSafeEqual } from "node:crypto";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requireSecret } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { ok, route } from "@/lib/http";
import { processOutbox } from "@/lib/notifications/outbox";
import { sha256 } from "@/lib/payments/signature";

/** Scheduler entry point. Vercel Cron sends GET with `Authorization: Bearer <CRON_SECRET>`. */
export const GET = route(async (request) => {
  const given = sha256(request.headers.get("authorization") ?? "");
  const expected = sha256(`Bearer ${requireSecret("CRON_SECRET")}`);
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    throw new AppError("UNAUTHENTICATED", "Invalid scheduler credentials");
  }
  await prisma.rateLimit.deleteMany({ where: { windowStart: { lt: new Date(Date.now() - 3_600_000) } } });
  return ok(await processOutbox());
});

export const POST = route(async (request) => {
  await requireAdmin(request);
  return ok(await processOutbox());
});
