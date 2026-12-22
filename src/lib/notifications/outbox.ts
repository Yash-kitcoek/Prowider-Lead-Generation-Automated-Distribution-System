import "server-only";
import { randomUUID } from "node:crypto";
import { audit } from "../audit";
import { prisma } from "../db";
import { AppError } from "../errors";
import { log } from "../log";
import { backoffMs, MAX_ATTEMPTS } from "./backoff";
import { getSender, type NotificationSender } from "./sender";

export const LEASE_SECONDS = 60;
const BATCH_SIZE = 60;

/**
 * Claim, commit, send, record. No transaction is open while sending. SKIP LOCKED keeps workers
 * off each other's rows, and an expired lease returns the job of a worker that died.
 */
export async function processOutbox(sender: NotificationSender = getSender()) {
  const leaseToken = randomUUID();
  const claimed = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "NotificationOutbox" SET
      "status" = 'PROCESSING', "attempts" = "attempts" + 1, "leaseToken" = ${leaseToken}::uuid,
      "leaseExpiresAt" = now() + ${LEASE_SECONDS}::int * interval '1 second', "updatedAt" = now()
    WHERE "id" IN (
      SELECT "id" FROM "NotificationOutbox"
      WHERE ("status" IN ('PENDING', 'RETRY') AND "nextAttemptAt" <= now())
         OR ("status" = 'PROCESSING' AND "leaseExpiresAt" < now())
      ORDER BY "nextAttemptAt", "id" LIMIT ${BATCH_SIZE} FOR UPDATE SKIP LOCKED)
    RETURNING "id"`;

  const jobs = await prisma.notificationOutbox.findMany({
    where: { id: { in: claimed.map(({ id }) => id) } },
    include: { assignment: { include: { provider: true, lead: { include: { service: true } } } } },
  });
  const outcomes = await Promise.all(jobs.map((job) => deliver(job, leaseToken, sender)));
  return {
    mode: sender.mode,
    claimed: jobs.length,
    sent: outcomes.filter((sent) => sent).length,
    failed: outcomes.filter((sent) => !sent).length,
  };
}

type Job = {
  id: string;
  attempts: number;
  simulateFailure: boolean;
  assignment: {
    provider: { name: string; email: string };
    lead: { customerName: string; city: string; service: { name: string } };
  };
};

async function deliver(job: Job, leaseToken: string, sender: NotificationSender): Promise<boolean> {
  const { provider, lead } = job.assignment;
  // Matching the lease token stops a worker that lost its lease from overwriting the new owner.
  const where = { id: job.id, status: "PROCESSING" as const, leaseToken };
  const release = { leaseToken: null, leaseExpiresAt: null };
  try {
    if (job.simulateFailure) throw new Error("Simulated delivery failure");
    await sender.send({
      idempotencyKey: job.id,
      to: provider.email,
      subject: `New ${lead.service.name} lead`,
      text: `Hello ${provider.name},\n\n${lead.customerName} from ${lead.city} requested ${lead.service.name}. Open your dashboard for details.`,
    });
  } catch (error) {
    const lastError = (error instanceof Error ? error.message : "Unknown error").slice(0, 300);
    const isFinal = job.attempts >= MAX_ATTEMPTS;
    log("warn", "notification.failed", { outboxId: job.id, attempts: job.attempts, isFinal });
    await prisma.notificationOutbox.updateMany({
      where,
      data: {
        ...release,
        lastError,
        status: isFinal ? "FAILED" : "RETRY",
        nextAttemptAt: new Date(Date.now() + backoffMs(job.attempts)),
      },
    });
    return false;
  }
  await prisma.notificationOutbox.updateMany({
    where,
    data: { ...release, status: "SENT", sentAt: new Date(), lastError: null },
  });
  return true;
}

/** Makes failed jobs due now. Reuses the same rows, so no assignment or job is ever added. */
export async function requeueNotifications(actor: string, id: string | undefined, simulateFailure: boolean) {
  const { count } = await prisma.notificationOutbox.updateMany({
    where: { id, status: { in: ["RETRY", "FAILED"] } },
    data: { status: "PENDING", nextAttemptAt: new Date(0), simulateFailure },
  });
  if (id && count === 0) throw new AppError("NOT_FOUND", "No failed notification with this id");
  await audit(prisma, actor, "notification.retry_requested", "NotificationOutbox", id, { count, simulateFailure });
  return count;
}
