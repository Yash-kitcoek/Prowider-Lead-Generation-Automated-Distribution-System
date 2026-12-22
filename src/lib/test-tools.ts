import "server-only";
import type { Serialized } from "./dashboard";
import { getProviderSummaries } from "./dashboard";
import { prisma } from "./db";
import { getSender } from "./notifications/sender";
import { maskMobile } from "./phone";

const LIST_LIMIT = 25;

export async function getTestToolsState() {
  const [summary, pendingLeads, notifications, notificationCounts, payments] = await Promise.all([
    getProviderSummaries(),
    prisma.lead.findMany({
      where: { status: "PENDING_ALLOCATION" },
      orderBy: { createdAt: "asc" },
      take: LIST_LIMIT,
      include: { service: true },
    }),
    prisma.notificationOutbox.findMany({
      where: { status: { not: "SENT" } },
      orderBy: { createdAt: "desc" },
      take: LIST_LIMIT,
      include: { assignment: { select: { provider: { select: { name: true } } } } },
    }),
    prisma.notificationOutbox.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.payment.findMany({
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { provider: { select: { name: true } }, events: { select: { outcome: true } } },
    }),
  ]);
  return {
    ...summary,
    deliveryMode: getSender().mode,
    pendingLeads: pendingLeads.map((lead) => ({
      id: lead.id,
      customerName: lead.customerName,
      mobile: maskMobile(lead.mobileNormalized),
      service: lead.service.name,
      reason: lead.pendingReason ?? "NOT_YET_ALLOCATED",
      createdAt: lead.createdAt,
    })),
    notificationCounts: notificationCounts.map(({ status, _count }) => ({ status, count: _count._all })),
    notifications: notifications.map((job) => ({
      id: job.id,
      provider: job.assignment.provider.name,
      status: job.status,
      attempts: job.attempts,
      lastError: job.lastError,
      nextAttemptAt: job.nextAttemptAt,
    })),
    payments: payments.map((payment) => ({
      id: payment.id,
      provider: payment.provider.name,
      status: payment.status,
      outcomes: payment.events.map(({ outcome }) => outcome),
      createdAt: payment.createdAt,
    })),
  };
}

export type TestToolsState = Serialized<Awaited<ReturnType<typeof getTestToolsState>>>;
