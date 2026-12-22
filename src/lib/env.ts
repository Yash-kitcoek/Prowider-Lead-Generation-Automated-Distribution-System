import "server-only";

/** Reads a server secret and refuses to run with a missing or weak one. */
export function requireSecret(name: "SESSION_SECRET" | "PAYMENT_WEBHOOK_SECRET" | "CRON_SECRET"): string {
  const value = process.env[name];
  if (!value || value.length < 32) throw new Error(`${name} must be set to at least 32 characters`);
  return value;
}
