import type { ServiceId } from "../validation";

export const PROVIDERS_PER_LEAD = 3;

type Rule = { mandatory: readonly number[]; pool: readonly number[] };

/** Exact assignment rules. Pool order is the rotation order, and cursorIndex indexes into it. */
export const RULES: Record<ServiceId, Rule> = {
  1: { mandatory: [1], pool: [2, 3, 4] },
  2: { mandatory: [5], pool: [6, 7, 8] },
  3: { mandatory: [1, 4], pool: [2, 3, 5, 6, 7, 8] },
};

/**
 * Round-robin over the providers that are eligible right now: scan the pool once from the cursor,
 * skip ineligible ones, and leave the cursor just after the last one picked.
 * Returns null when the pool cannot fill every slot.
 */
export function pickFromPool(
  pool: readonly number[],
  cursor: number,
  slots: number,
  isEligible: (providerId: number) => boolean,
): { picked: number[]; nextCursor: number } | null {
  const picked: number[] = [];
  for (let step = 0; step < pool.length; step++) {
    const index = (cursor + step) % pool.length;
    if (!isEligible(pool[index])) continue;
    picked.push(pool[index]);
    if (picked.length === slots) return { picked, nextCursor: (index + 1) % pool.length };
  }
  return null;
}
