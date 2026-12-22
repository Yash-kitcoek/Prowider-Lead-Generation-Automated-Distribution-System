import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "./db";
import { AppError } from "./errors";
import { readSessionToken, SESSION_COOKIE } from "./session";

/** The role always comes from the database, never from the cookie or the request. */
async function currentUser() {
  const userId = readSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  return userId ? prisma.user.findUnique({ where: { id: userId } }) : null;
}

export async function requireAdminPage() {
  if ((await currentUser())?.role !== "ADMIN") redirect("/admin/login");
}

/** Guards an admin API. Mutations must also come from our own origin (CSRF). */
export async function requireAdmin(request: Request) {
  if (request.method !== "GET") assertSameOrigin(request);
  const user = await currentUser();
  if (!user) throw new AppError("UNAUTHENTICATED", "Please log in");
  if (user.role !== "ADMIN") throw new AppError("FORBIDDEN", "Administrator access is required");
  return user;
}

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) {
    throw new AppError("CROSS_ORIGIN", "Cross-origin request rejected");
  }
}
