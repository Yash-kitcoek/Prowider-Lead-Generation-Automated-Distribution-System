import { beforeAll, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import { errorResponse, readBody } from "@/lib/http";
import { backoffMs } from "@/lib/notifications/backoff";
import { hashPassword, verifyPassword } from "@/lib/password";
import { isFreshTimestamp, signWebhook, verifyWebhookSignature } from "@/lib/payments/signature";
import { maskMobile, normalizeMobile } from "@/lib/phone";
import { createSessionToken, readSessionToken, SESSION_SECONDS } from "@/lib/session";
import { isTransientConflict, withTransactionRetry } from "@/lib/transaction-retry";
import { dashboardUpdatesQuery, leadSchema } from "@/lib/validation";

beforeAll(() => {
  process.env.SESSION_SECRET = "s".repeat(32);
});

describe("mobile numbers", () => {
  it.each(["9876543210", "+91 98765 43210", "09876543210", "919876543210", "0091-98765-43210", "(98765) 43210"])(
    "normalizes %s",
    (input) => expect(normalizeMobile(input)).toBe("+919876543210"),
  );

  it("keeps a 10-digit number that itself starts with 91", () => {
    expect(normalizeMobile("9123456789")).toBe("+919123456789");
  });

  it.each(["", "12345", "5876543210", "98765432101", "98765abc10", "+1 9876543210"])("rejects %j", (input) =>
    expect(normalizeMobile(input)).toBeNull(),
  );

  it("masks all but the last four digits", () => expect(maskMobile("+919876543210")).toBe("******3210"));
});

describe("validation", () => {
  it("reports each invalid lead field and rejects unknown ones", () => {
    const result = leadSchema.safeParse({ customerName: " ", mobile: "1", city: "", serviceId: 4, description: "" });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(
      expect.arrayContaining(["customerName", "mobile", "city", "serviceId", "description"]),
    );
    const valid = { customerName: "Asha", mobile: "9876543210", city: "Pune", serviceId: 1, description: "Need help" };
    expect(leadSchema.safeParse(valid).success).toBe(true);
    expect(leadSchema.safeParse({ ...valid, status: "ALLOCATED" }).success).toBe(false);
  });

  it("parses dashboard queries", () => {
    expect(dashboardUpdatesQuery.parse({ serviceId: "", pages: "1,2,1,1,1,1,1,1" })).toEqual({
      search: "",
      serviceId: undefined,
      pageSize: 5,
      pages: [1, 2, 1, 1, 1, 1, 1, 1],
    });
    expect(dashboardUpdatesQuery.safeParse({ pages: "1,2" }).success).toBe(false);
    expect(dashboardUpdatesQuery.safeParse({ pageSize: "5000" }).success).toBe(false);
  });
});

describe("webhook signature", () => {
  const signature = signWebhook("secret", "evt_1", "1700000000", '{"a":1}');

  it("accepts the exact message only", () => {
    expect(verifyWebhookSignature("secret", "evt_1", "1700000000", '{"a":1}', signature)).toBe(true);
    expect(verifyWebhookSignature("secret", "evt_1", "1700000000", '{"a": 1}', signature)).toBe(false);
    expect(verifyWebhookSignature("secret", "evt_2", "1700000000", '{"a":1}', signature)).toBe(false);
    expect(verifyWebhookSignature("secret", "evt_1", "1700000001", '{"a":1}', signature)).toBe(false);
    expect(verifyWebhookSignature("other", "evt_1", "1700000000", '{"a":1}', signature)).toBe(false);
    expect(verifyWebhookSignature("secret", "evt_1", "1700000000", '{"a":1}', "short")).toBe(false);
  });

  it("allows five minutes of clock difference", () => {
    const now = 1_700_000_000_000;
    expect(isFreshTimestamp("1699999700", now)).toBe(true);
    expect(isFreshTimestamp("1699999699", now)).toBe(false);
    expect(isFreshTimestamp("1700000301", now)).toBe(false);
    expect(isFreshTimestamp("", now)).toBe(false);
  });
});

describe("sessions and passwords", () => {
  it("rejects forged and expired tokens", () => {
    const token = createSessionToken("user-1", 0);
    expect(readSessionToken(token, 1000)).toBe("user-1");
    expect(readSessionToken(token.replace("user-1", "user-2"), 1000)).toBeNull();
    expect(readSessionToken(token, SESSION_SECONDS * 1000)).toBeNull();
    expect(readSessionToken(undefined)).toBeNull();
  });

  it("verifies only the right password", async () => {
    const hash = await hashPassword("correct horse");
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong horse", hash)).toBe(false);
  });
});

describe("retry policy", () => {
  it("doubles the notification delay up to an hour", () => {
    expect([1, 2, 3].map((attempt) => backoffMs(attempt, 0))).toEqual([30_000, 60_000, 120_000]);
    expect(backoffMs(30, 0)).toBe(3_600_000);
    expect(backoffMs(1, 1)).toBe(36_000);
  });

  it("recognises database conflicts through wrapped errors", () => {
    expect(isTransientConflict({ code: "P2034" })).toBe(true);
    expect(isTransientConflict({ cause: { originalCode: "40P01" } })).toBe(true);
    expect(isTransientConflict({ code: "P2002" })).toBe(false);
  });

  it("retries conflicts a limited number of times and nothing else", async () => {
    const conflict = vi.fn().mockRejectedValue({ code: "P2034" });
    await expect(withTransactionRetry(conflict)).rejects.toEqual({ code: "P2034" });
    expect(conflict).toHaveBeenCalledTimes(4);
    const other = vi.fn().mockRejectedValue(new Error("no"));
    await expect(withTransactionRetry(other)).rejects.toThrow("no");
    expect(other).toHaveBeenCalledTimes(1);
  });
});

describe("error responses", () => {
  it("maps known errors to their status", async () => {
    const response = errorResponse(new AppError("DUPLICATE_ENQUIRY", "Already sent"), "id");
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ success: false, error: { code: "DUPLICATE_ENQUIRY", message: "Already sent" } });
  });

  it("hides the details of unknown errors", async () => {
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = errorResponse(new Error("password=hunter2"), "id");
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("hunter2");
    expect(JSON.stringify(output.mock.calls)).not.toContain("hunter2");
  });

  it("rejects malformed, invalid and oversized bodies", async () => {
    const send = (body: string) => readBody(new Request("http://x", { method: "POST", body }), leadSchema);
    await expect(send("{")).rejects.toMatchObject({ status: 400 });
    await expect(send("{}")).rejects.toMatchObject({ status: 422 });
    await expect(send("x".repeat(20_000))).rejects.toMatchObject({ status: 413 });
  });
});
