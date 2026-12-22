import { describe, expect, it } from "vitest";
import { pickFromPool, PROVIDERS_PER_LEAD, RULES } from "@/lib/allocation/rules";

const everyone = () => true;

describe("allocation rules", () => {
  it("matches the assignment exactly", () => {
    expect(RULES).toEqual({
      1: { mandatory: [1], pool: [2, 3, 4] },
      2: { mandatory: [5], pool: [6, 7, 8] },
      3: { mandatory: [1, 4], pool: [2, 3, 5, 6, 7, 8] },
    });
  });

  it("never offers a mandatory provider in the optional pool", () => {
    for (const { mandatory, pool } of Object.values(RULES)) {
      expect(new Set([...mandatory, ...pool]).size).toBe(mandatory.length + pool.length);
      expect(pool.length).toBeGreaterThanOrEqual(PROVIDERS_PER_LEAD - mandatory.length);
    }
  });
});

describe("pickFromPool", () => {
  it("wraps around the end of the pool", () => {
    expect(pickFromPool([2, 3, 4], 2, 2, everyone)).toEqual({ picked: [4, 2], nextCursor: 1 });
  });

  it("skips ineligible providers and moves past the last pick", () => {
    expect(pickFromPool([2, 3, 4], 0, 2, (id) => id !== 3)).toEqual({ picked: [2, 4], nextCursor: 0 });
  });

  it("returns null instead of a partial pick", () => {
    expect(pickFromPool([2, 3, 4], 0, 2, (id) => id === 3)).toBeNull();
  });

  it("gives every provider the same share over a full cycle", () => {
    const counts: Record<number, number> = { 2: 0, 3: 0, 4: 0 };
    let cursor = 0;
    for (let lead = 0; lead < 3; lead++) {
      const result = pickFromPool([2, 3, 4], cursor, 2, everyone)!;
      result.picked.forEach((id) => counts[id]++);
      cursor = result.nextCursor;
    }
    expect(counts).toEqual({ 2: 2, 3: 2, 4: 2 });
  });
});
