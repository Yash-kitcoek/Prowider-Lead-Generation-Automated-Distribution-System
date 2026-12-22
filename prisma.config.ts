import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node --import tsx prisma/seed.ts",
  },
  // Migrations need a direct (unpooled) connection. Empty is fine for `prisma generate`.
  datasource: { url: process.env.DIRECT_URL || process.env.DATABASE_URL || "" },
});
