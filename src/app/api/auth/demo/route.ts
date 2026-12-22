import { assertSameOrigin, startSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok, route } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * Demo only: gives any visitor an admin session without credentials.
 * shortcut: no authentication, so delete this route and show a form for /api/auth/login before
 * the app holds real customer data.
 */
export const POST = route(async (request) => {
  assertSameOrigin(request);
  await enforceRateLimit(request, "login", 10);
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new AppError("NOT_FOUND", "No admin account exists. Run the seed first.");
  await startSession(admin.id);
  return ok({ role: admin.role });
});
