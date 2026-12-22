import "server-only";
import type { PendingReason, SubscriptionStatus } from "@/generated/prisma/client";
import { audit } from "../audit";
import { prisma, type Tx } from "../db";
import { AppError } from "../errors";
import { log } from "../log";
import type { ServiceId } from "../validation";
import { withTransactionRetry } from "../transaction-retry";
import { pickFromPool, PROVIDERS_PER_LEAD, RULES } from "./rules";

export type AllocationResult =
  | { status: "ALLOCATED"; providerIds: number[] }
  | { status: "PENDING_ALLOCATION"; pendingReason: PendingReason };

type Options = { actor?: string; simulateNotificationFailure?: boolean };

type LockedProvider = {
  id: number;
  isActive: boolean;
  subscriptionStatus: SubscriptionStatus;
  offersService: boolean;
};
type LockedPeriod = { id: string; providerId: number; leadsUsed: number; quotaLimit: number };

/**
 * Allocates one saved lead: three assignments or none. Never throws for an unexpected failure,
 * because the lead is already saved; it stays pending with ALLOCATION_ERROR and can be retried.
 */
export async function allocateLead(leadId: string, options: Options = {}): Promise<AllocationResult> {
  try {
    return await withTransactionRetry(() => prisma.$transaction((tx) => allocateInTransaction(tx, leadId, options)));
  } catch (error) {
    if (error instanceof AppError) throw error;
    const { name, code } = error as { name?: string; code?: string };
    log("error", "allocation.failed", { leadId, name, code });
    await prisma.lead
      .updateMany({
        where: { id: leadId, status: "PENDING_ALLOCATION" },
        data: { pendingReason: "ALLOCATION_ERROR" },
      })
      .catch(() => log("error", "allocation.reason_not_saved", { leadId }));
    return { status: "PENDING_ALLOCATION", pendingReason: "ALLOCATION_ERROR" };
  }
}

/**
 * Runs at READ COMMITTED with explicit row locks. Every path that touches these rows locks in the
 * same order, so two transactions can never wait on each other in a circle:
 *   RotationState, Lead, Provider (ascending id), ProviderQuotaPeriod (ascending providerId).
 * The rotation lock serialises one service. The provider locks serialise services that share
 * providers (1 and 4 serve both Service 1 and Service 3).
 */
async function allocateInTransaction(tx: Tx, leadId: string, options: Options): Promise<AllocationResult> {
  const target = await tx.lead.findUnique({ where: { id: leadId }, select: { serviceId: true } });
  if (!target) throw new AppError("NOT_FOUND", "Lead not found");
  const serviceId = target.serviceId as ServiceId;
  const rule = RULES[serviceId];

  const [rotation] = await tx.$queryRaw<{ cursorIndex: number }[]>`
    SELECT "cursorIndex" FROM "RotationState" WHERE "serviceId" = ${serviceId} FOR UPDATE`;
  if (!rotation) throw new Error(`Rotation row missing for service ${serviceId}: run the seed`);

  const [lead] = await tx.$queryRaw<{ status: string }[]>`
    SELECT "status"::text FROM "Lead" WHERE "id" = ${leadId}::uuid FOR UPDATE`;
  if (lead.status === "ALLOCATED") {
    // A concurrent attempt finished first. Report its result instead of allocating again.
    const rows = await tx.leadAssignment.findMany({ where: { leadId }, orderBy: { providerId: "asc" } });
    return { status: "ALLOCATED", providerIds: rows.map((row) => row.providerId) };
  }

  const candidateIds = [...rule.mandatory, ...rule.pool];
  const providers = await tx.$queryRaw<LockedProvider[]>`
    SELECT p."id", p."isActive", p."subscriptionStatus"::text AS "subscriptionStatus",
           EXISTS (SELECT 1 FROM "ProviderService" ps
                   WHERE ps."providerId" = p."id" AND ps."serviceId" = ${serviceId}) AS "offersService"
    FROM "Provider" p WHERE p."id" = ANY(${candidateIds}) ORDER BY p."id" FOR UPDATE OF p`;
  // clock_timestamp(), not now(): the transaction may have waited for its locks.
  const periods = await tx.$queryRaw<LockedPeriod[]>`
    SELECT "id", "providerId", "leadsUsed", "quotaLimit" FROM "ProviderQuotaPeriod"
    WHERE "providerId" = ANY(${candidateIds})
      AND "periodStart" <= clock_timestamp() AND "periodEnd" > clock_timestamp()
    ORDER BY "providerId", "periodStart" FOR UPDATE`;

  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const periodByProvider = new Map(periods.map((period) => [period.providerId, period]));

  const blocker = (providerId: number): PendingReason | null => {
    const provider = providerById.get(providerId);
    const period = periodByProvider.get(providerId);
    if (!provider?.isActive || !provider.offersService) return "MANDATORY_PROVIDER_INACTIVE";
    if (provider.subscriptionStatus !== "ACTIVE" || !period) return "MANDATORY_PROVIDER_SUBSCRIPTION_INACTIVE";
    if (period.leadsUsed >= period.quotaLimit) return "MANDATORY_PROVIDER_QUOTA_EXHAUSTED";
    return null;
  };

  const mandatoryBlocker = rule.mandatory.map(blocker).find((reason) => reason !== null);
  const selection = mandatoryBlocker
    ? null
    : pickFromPool(
        rule.pool,
        rotation.cursorIndex,
        PROVIDERS_PER_LEAD - rule.mandatory.length,
        (providerId) => blocker(providerId) === null,
      );

  if (!selection) {
    const pendingReason = mandatoryBlocker ?? "INSUFFICIENT_ELIGIBLE_PROVIDERS";
    await tx.lead.update({ where: { id: leadId }, data: { pendingReason } });
    await audit(tx, options.actor ?? "system", "lead.allocation_pending", "Lead", leadId, { pendingReason });
    return { status: "PENDING_ALLOCATION", pendingReason };
  }

  const providerIds = [...rule.mandatory, ...selection.picked].sort((a, b) => a - b);
  const periodIds = providerIds.map((providerId) => periodByProvider.get(providerId)!.id);

  // Conditional even though the rows are locked: a wrong count here must abort everything.
  const reserved = await tx.$executeRaw`
    UPDATE "ProviderQuotaPeriod" SET "leadsUsed" = "leadsUsed" + 1
    WHERE "id" = ANY(${periodIds}::uuid[]) AND "leadsUsed" < "quotaLimit"`;
  if (reserved !== PROVIDERS_PER_LEAD) throw new Error("Quota reservation failed");

  const assignments = await tx.leadAssignment.createManyAndReturn({
    data: providerIds.map((providerId, index) => ({ leadId, providerId, quotaPeriodId: periodIds[index] })),
    select: { id: true },
  });
  await tx.notificationOutbox.createMany({
    data: assignments.map(({ id }) => ({
      assignmentId: id,
      simulateFailure: options.simulateNotificationFailure ?? false,
    })),
  });
  await tx.lead.update({ where: { id: leadId }, data: { status: "ALLOCATED", pendingReason: null } });
  await tx.rotationState.update({ where: { serviceId }, data: { cursorIndex: selection.nextCursor } });
  await audit(tx, options.actor ?? "system", "lead.allocated", "Lead", leadId, { providerIds });
  return { status: "ALLOCATED", providerIds };
}

/** Oldest first, one at a time, so freed capacity goes to whoever waited longest. */
export async function retryPendingLeads(actor: string, leadId?: string) {
  const leads = await prisma.lead.findMany({
    where: { status: "PENDING_ALLOCATION", id: leadId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 50,
    select: { id: true },
  });
  const results = [];
  for (const { id } of leads) results.push({ leadId: id, ...(await allocateLead(id, { actor })) });
  return results;
}
