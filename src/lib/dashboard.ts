import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma, type Tx } from "./db";

export type LeadFilters = { search: string; serviceId?: number; pageSize: number };

/** All providers with quota state, plus pending leads grouped by reason. */
export async function getProviderSummaries(db: Tx = prisma) {
  const now = new Date();
  const providers = await db.provider.findMany({
    orderBy: { id: "asc" },
    include: {
      services: { select: { service: { select: { id: true, name: true } } }, orderBy: { serviceId: "asc" } },
      quotaPeriods: { orderBy: { periodStart: "desc" }, take: 1 },
      _count: { select: { assignments: true } },
    },
  });
  const pending = await db.lead.groupBy({
    by: ["pendingReason"],
    where: { status: "PENDING_ALLOCATION" },
    _count: { _all: true },
  });
  return {
    providers: providers.map(({ id, code, name, isActive, services, quotaPeriods: [period], ...provider }) => {
      const isCurrent = !!period && period.periodStart <= now && period.periodEnd > now;
      const isLapsed = provider.subscriptionStatus === "ACTIVE" && !isCurrent;
      return {
        id,
        code,
        name,
        isActive,
        // A subscription whose period has run out is expired even before anything updates the row.
        subscriptionStatus: isLapsed ? ("EXPIRED" as const) : provider.subscriptionStatus,
        services: services.map(({ service }) => service),
        receivedCount: provider._count.assignments,
        quota: period && {
          limit: period.quotaLimit,
          used: period.leadsUsed,
          remaining: period.quotaLimit - period.leadsUsed,
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
        },
      };
    }),
    pending: {
      total: pending.reduce((sum, group) => sum + group._count._all, 0),
      byReason: pending.map((group) => ({
        reason: group.pendingReason ?? "NOT_YET_ALLOCATED",
        count: group._count._all,
      })),
    },
  };
}

type LeadRow = {
  assignmentId: string;
  providerId: number;
  leadId: string;
  customerName: string;
  mobile: string;
  city: string;
  service: string;
  description: string;
  receivedAt: Date;
  total: number;
};

/** One page of leads for each requested provider, newest first, in a single query. */
export async function getProviderLeads(pages: Map<number, number>, filters: LeadFilters, db: Tx = prisma) {
  const { search, serviceId, pageSize } = filters;
  const term = search.toLowerCase();
  const digits = search.replace(/\D/g, "");
  const conditions = [Prisma.sql`a."providerId" = ANY(${[...pages.keys()]})`];
  if (serviceId) conditions.push(Prisma.sql`l."serviceId" = ${serviceId}`);
  if (term) {
    const matches = [
      Prisma.sql`strpos(lower(l."customerName"), ${term}) > 0`,
      Prisma.sql`strpos(lower(l."city"), ${term}) > 0`,
    ];
    if (digits.length >= 3) matches.push(Prisma.sql`strpos(l."mobileNormalized", ${digits}) > 0`);
    conditions.push(Prisma.sql`(${Prisma.join(matches, " OR ")})`);
  }
  const rows = await db.$queryRaw<LeadRow[]>`
    SELECT r.* FROM (
      SELECT a."id" AS "assignmentId", a."providerId", l."id" AS "leadId", l."customerName",
             l."mobileNormalized" AS "mobile", l."city", s."name" AS "service", l."description",
             a."assignedAt" AS "receivedAt",
             (count(*) OVER (PARTITION BY a."providerId"))::int AS "total",
             row_number() OVER (PARTITION BY a."providerId" ORDER BY a."assignedAt" DESC, a."id" DESC) AS "position"
      FROM "LeadAssignment" a
      JOIN "Lead" l ON l."id" = a."leadId"
      JOIN "Service" s ON s."id" = l."serviceId"
      WHERE ${Prisma.join(conditions, " AND ")}
    ) r
    JOIN unnest(${[...pages.keys()]}::int[], ${[...pages.values()]}::int[]) AS w("providerId", "page")
      ON w."providerId" = r."providerId"
    WHERE r."position" > (w."page" - 1) * ${pageSize}::int AND r."position" <= w."page" * ${pageSize}::int
    ORDER BY r."providerId", r."position"`;

  return new Map(
    [...pages].map(([providerId, page]) => {
      const own = rows.filter((row) => row.providerId === providerId);
      const total = own[0]?.total ?? 0;
      const items = own.map((row) => ({
        assignmentId: row.assignmentId,
        leadId: row.leadId,
        customerName: row.customerName,
        mobile: row.mobile,
        city: row.city,
        service: row.service,
        description: row.description,
        receivedAt: row.receivedAt,
      }));
      return [providerId, { items, total, page, pageSize, hasNextPage: page * pageSize < total }];
    }),
  );
}

/** Quotas and lead lists from one database snapshot, so a card never contradicts itself. */
export async function getDashboardSnapshot(pages: number[], filters: LeadFilters) {
  return prisma.$transaction(
    async (tx) => {
      const summary = await getProviderSummaries(tx);
      const leads = await getProviderLeads(new Map(pages.map((page, index) => [index + 1, page])), filters, tx);
      return {
        ...summary,
        providers: summary.providers.map((provider) => ({ ...provider, leads: leads.get(provider.id)! })),
        generatedAt: new Date(),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

export type Serialized<T> = T extends Date
  ? string
  : T extends (infer Item)[]
    ? Serialized<Item>[]
    : T extends object
      ? { [Key in keyof T]: Serialized<T[Key]> }
      : T;

/** Shape of the snapshot once it has travelled as JSON. */
export type DashboardSnapshot = Serialized<Awaited<ReturnType<typeof getDashboardSnapshot>>>;
export type InvariantReport = Serialized<Awaited<ReturnType<typeof import("./invariants").runInvariantChecks>>>;
