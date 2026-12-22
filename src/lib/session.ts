import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { requireSecret } from "./env";

export const SESSION_COOKIE = "prowider_session";
export const SESSION_SECONDS = 8 * 60 * 60;

const sign = (payload: string) =>
  createHmac("sha256", requireSecret("SESSION_SECRET")).update(payload).digest();

/** Token layout: `<userId>.<expiry unix seconds>.<hmac>`. */
export function createSessionToken(userId: string, now = Date.now()): string {
  const payload = `${userId}.${Math.floor(now / 1000) + SESSION_SECONDS}`;
  return `${payload}.${sign(payload).toString("hex")}`;
}

/** Returns the user id, or null when the token is forged, malformed or expired. */
export function readSessionToken(token: string | undefined, now = Date.now()): string | null {
  const [userId, expiry, signature, ...rest] = token?.split(".") ?? [];
  if (!userId || !expiry || !signature || rest.length > 0) return null;
  const expected = sign(`${userId}.${expiry}`);
  const actual = Buffer.from(signature, "hex");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  return Number(expiry) * 1000 > now ? userId : null;
}
