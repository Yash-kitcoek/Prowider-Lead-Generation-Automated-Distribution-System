import "server-only";

/** Structured log line. Callers pass ids only: never mobiles, signatures or secrets. */
export function log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}) {
  console[level](JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }));
}
