import { cookies } from "next/headers";
import { assertSameOrigin } from "@/lib/auth";
import { ok, route } from "@/lib/http";
import { SESSION_COOKIE } from "@/lib/session";

export const POST = route(async (request) => {
  assertSameOrigin(request);
  (await cookies()).delete(SESSION_COOKIE);
  return ok({ loggedOut: true });
});
