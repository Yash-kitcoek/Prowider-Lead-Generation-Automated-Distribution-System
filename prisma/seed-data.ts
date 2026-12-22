import type { PrismaClient } from "../src/generated/prisma/client";

const SERVICES = [1, 2, 3];
const PROVIDER_SERVICES: Record<number, number[]> = {
  1: [1, 3],
  2: [1, 3],
  3: [1, 3],
  4: [1, 3],
  5: [2, 3],
  6: [2, 3],
  7: [2, 3],
  8: [2, 3],
};

/** Safe to repeat: it creates what is missing and never changes live state or deletes anything. */
export async function seedReferenceData(prisma: PrismaClient) {
  for (const id of SERVICES) {
    const data = { id, code: `SERVICE_${id}`, name: `Service ${id}` };
    await prisma.service.upsert({ where: { id }, create: data, update: {} });
    await prisma.rotationState.upsert({ where: { serviceId: id }, create: { serviceId: id }, update: {} });
  }
  for (const [key, serviceIds] of Object.entries(PROVIDER_SERVICES)) {
    const id = Number(key);
    await prisma.provider.upsert({
      where: { id },
      create: {
        id,
        code: `P${id}`,
        name: `Provider ${id}`,
        email: `provider${id}@example.com`,
        subscriptionStatus: "ACTIVE",
      },
      update: {},
    });
    await prisma.providerService.createMany({
      data: serviceIds.map((serviceId) => ({ providerId: id, serviceId })),
      skipDuplicates: true,
    });
    // One demo period, only for a provider that has never had any.
    if ((await prisma.providerQuotaPeriod.count({ where: { providerId: id } })) === 0) {
      const periodStart = new Date();
      const periodEnd = new Date(periodStart);
      periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
      await prisma.providerQuotaPeriod.create({ data: { providerId: id, periodStart, periodEnd } });
    }
  }
}
