import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ok, readBody, route } from "@/lib/http";
import { providerStateSchema } from "@/lib/validation";

export const POST = route(async (request) => {
  const admin = await requireAdmin(request);
  const { providerId, ...change } = await readBody(request, providerStateSchema);
  await prisma.$transaction(async (tx) => {
    await tx.provider.update({ where: { id: providerId }, data: change });
    await audit(tx, admin.id, "provider.state_changed", "Provider", String(providerId), change);
  });
  return ok({ providerId, ...change });
});
