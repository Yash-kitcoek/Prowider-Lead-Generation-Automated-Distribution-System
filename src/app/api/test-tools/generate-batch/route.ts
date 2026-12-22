import { randomInt } from "node:crypto";
import { after } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { ok, readBody, route } from "@/lib/http";
import { runInvariantChecks } from "@/lib/invariants";
import { submitLead } from "@/lib/leads";
import { processOutbox } from "@/lib/notifications/outbox";
import { generateBatchSchema, type LeadInput, type ServiceId } from "@/lib/validation";

const syntheticMobile = () => `9${randomInt(1e9).toString().padStart(9, "0")}`;

export const POST = route(async (request) => {
  const admin = await requireAdmin(request);
  const { count, service, duplicates, simulateNotificationFailure } = await readBody(request, generateBatchSchema);
  const sharedMobile = syntheticMobile();

  const inputs = Array.from({ length: count }, (_, index): LeadInput => {
    const mixed = ((index % 3) + 1) as ServiceId;
    return {
      customerName: `[TEST] Customer ${index + 1}`,
      mobile: duplicates ? sharedMobile : syntheticMobile(),
      city: "Testville",
      serviceId: service === "mixed" ? (duplicates ? 1 : mixed) : service,
      description: "Synthetic lead from the test tools",
    };
  });
  const results = await Promise.all(
    inputs.map(async (input, index) => {
      const base = { request: index + 1, serviceId: input.serviceId };
      try {
        const options = { actor: admin.id, isSynthetic: true, simulateNotificationFailure };
        return { ...base, httpStatus: 201, ...(await submitLead(input, options)) };
      } catch (error) {
        const known = error instanceof AppError ? error : new AppError("INTERNAL_ERROR", "Unexpected error");
        return { ...base, httpStatus: known.status, error: known.code };
      }
    }),
  );
  after(() => processOutbox());

  // The verdict comes from the database, not from the requests having returned.
  const invariants = await runInvariantChecks();
  const countStatus = (status: number) => results.filter((result) => result.httpStatus === status).length;
  const created = countStatus(201);
  const rejected = countStatus(409);
  const expected = duplicates ? created === 1 && rejected === count - 1 : created === count;
  return ok({ passed: expected && invariants.passed, created, rejectedAsDuplicate: rejected, results, invariants });
});
