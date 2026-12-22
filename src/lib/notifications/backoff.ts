export const MAX_ATTEMPTS = 5;

/** 30s, 60s, 120s... capped at one hour, plus up to 20% jitter so retries do not bunch up. */
export function backoffMs(attempt: number, random = Math.random()): number {
  return Math.min(30_000 * 2 ** (attempt - 1), 3_600_000) * (1 + random * 0.2);
}
