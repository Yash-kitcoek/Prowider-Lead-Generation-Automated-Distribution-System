import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "./db";

export async function audit(
  db: Tx,
  actor: string,
  action: string,
  entityType: string,
  entityId?: string,
  metadata?: Prisma.InputJsonObject,
) {
  await db.auditLog.create({ data: { actor, action, entityType, entityId, metadata } });
}
