import { assertSameOrigin, startSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok, readBody, route } from "@/lib/http";
import { hashPassword, verifyPassword } from "@/lib/password";
import { enforceRateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

export const POST = route(async (request) => {
  assertSameOrigin(request);
  await enforceRateLimit(request, "login", 10);
  const { email, password } = await readBody(request, loginSchema);
  const user = await prisma.user.findUnique({ where: { email } });
  // An unknown email costs the same hash, so timing does not reveal which accounts exist.
  const isValid = user ? await verifyPassword(password, user.passwordHash) : !(await hashPassword(password));
  if (!user || !isValid) throw new AppError("INVALID_CREDENTIALS", "Email or password is incorrect");
  await startSession(user.id);
  return ok({ role: user.role });
});
