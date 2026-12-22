import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./db";

type Check = { key: string; label: string; explanation: string; sql: Prisma.Sql; informational?: boolean };

const CHECKS: Check[] = [
  {
    key: "allocated_not_three",
    label: "Allocated leads without exactly 3 assignments",
    explanation: "An allocated lead has three distinct providers.",
    sql: Prisma.sql`SELECT count(*) FROM "Lead" l WHERE l."status" = 'ALLOCATED'
      AND (SELECT count(DISTINCT a."providerId") FROM "LeadAssignment" a WHERE a."leadId" = l."id") <> 3`,
  },
  {
    key: "pending_with_assignments",
    label: "Pending leads with assignments",
    explanation: "A pending lead has zero assignments.",
    sql: Prisma.sql`SELECT count(*) FROM "Lead" l WHERE l."status" = 'PENDING_ALLOCATION'
      AND EXISTS (SELECT 1 FROM "LeadAssignment" a WHERE a."leadId" = l."id")`,
  },
  {
    key: "duplicate_leads",
    label: "Duplicate mobile + service pairs",
    explanation: "Also blocked by a unique constraint.",
    sql: Prisma.sql`SELECT count(*) FROM (SELECT 1 FROM "Lead"
      GROUP BY "mobileNormalized", "serviceId" HAVING count(*) > 1) d`,
  },
  {
    key: "duplicate_assignments",
    label: "Duplicate lead + provider assignments",
    explanation: "Also blocked by a unique constraint.",
    sql: Prisma.sql`SELECT count(*) FROM (SELECT 1 FROM "LeadAssignment"
      GROUP BY "leadId", "providerId" HAVING count(*) > 1) d`,
  },
  {
    key: "over_quota",
    label: "Quota periods over their limit",
    explanation: "Counts real assignment rows, not the counter.",
    sql: Prisma.sql`SELECT count(*) FROM "ProviderQuotaPeriod" q WHERE q."leadsUsed" > q."quotaLimit"
      OR (SELECT count(*) FROM "LeadAssignment" a WHERE a."quotaPeriodId" = q."id") > q."quotaLimit"`,
  },
  {
    key: "counter_mismatch",
    label: "Quota counters that disagree with assignments",
    explanation: "The counter and the rows change in one transaction.",
    sql: Prisma.sql`SELECT count(*) FROM "ProviderQuotaPeriod" q WHERE q."leadsUsed" <>
      (SELECT count(*) FROM "LeadAssignment" a WHERE a."quotaPeriodId" = q."id")`,
  },
  {
    key: "duplicate_events",
    label: "Duplicate payment event ids",
    explanation: "Also blocked by a unique constraint.",
    sql: Prisma.sql`SELECT count(*) FROM (SELECT 1 FROM "PaymentEvent"
      GROUP BY "eventId" HAVING count(*) > 1) d`,
  },
  {
    key: "missing_outbox",
    label: "Assignments without a notification job",
    explanation: "The job is written with the assignment.",
    sql: Prisma.sql`SELECT count(*) FROM "LeadAssignment" a WHERE NOT EXISTS
      (SELECT 1 FROM "NotificationOutbox" n WHERE n."assignmentId" = a."id")`,
  },
  {
    key: "stuck_outbox",
    label: "Notification jobs stuck after their lease",
    explanation: "The next worker run reclaims these.",
    sql: Prisma.sql`SELECT count(*) FROM "NotificationOutbox"
      WHERE "status" = 'PROCESSING' AND "leaseExpiresAt" < now()`,
  },
  {
    key: "failed_notifications",
    label: "Failed notifications awaiting retry",
    explanation: "Information only: failures here never affect a lead.",
    sql: Prisma.sql`SELECT count(*) FROM "NotificationOutbox" WHERE "status" IN ('RETRY', 'FAILED')`,
    informational: true,
  },
];

export async function runInvariantChecks() {
  // One snapshot, so a lead allocated between two checks cannot cause a false alarm.
  const checks = await prisma.$transaction(
    async (tx) => {
      const results = [];
      for (const { sql, informational, ...check } of CHECKS) {
        const [{ count }] = await tx.$queryRaw<{ count: bigint }[]>(sql);
        const status = informational ? ("INFO" as const) : count === BigInt(0) ? ("PASS" as const) : ("FAIL" as const);
        results.push({ ...check, count: Number(count), status });
      }
      return results;
    },
    { isolationLevel: "RepeatableRead" },
  );
  return { passed: checks.every((check) => check.status !== "FAIL"), checkedAt: new Date(), checks };
}
