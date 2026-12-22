import { PrismaPg } from "@prisma/adapter-pg";
import { config } from "dotenv";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/lib/password";
import { seedReferenceData } from "./seed-data";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const { DATABASE_URL, DIRECT_URL, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DIRECT_URL || DATABASE_URL }) });
  try {
    await seedReferenceData(prisma);
    if (ADMIN_EMAIL && ADMIN_PASSWORD) {
      if (ADMIN_PASSWORD.length < 12) throw new Error("ADMIN_PASSWORD must have at least 12 characters");
      const email = ADMIN_EMAIL.trim().toLowerCase();
      const passwordHash = await hashPassword(ADMIN_PASSWORD);
      await prisma.user.upsert({
        where: { email },
        create: { email, passwordHash, role: "ADMIN" },
        update: { passwordHash },
      });
    } else {
      console.warn("ADMIN_EMAIL / ADMIN_PASSWORD not set: no admin account was created or changed.");
    }
    console.log(
      `Seeded: ${await prisma.service.count()} services, ${await prisma.provider.count()} providers, ` +
        `${await prisma.providerService.count()} mappings, ${await prisma.providerQuotaPeriod.count()} quota periods.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
