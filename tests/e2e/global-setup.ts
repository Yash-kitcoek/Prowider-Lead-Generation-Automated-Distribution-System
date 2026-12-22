import { execFileSync } from "node:child_process";
import { ADMIN } from "../../playwright.config";
import { recreateTestDatabases, testDatabaseUrl } from "../test-database";

export default async function globalSetup() {
  await recreateTestDatabases(["e2e"]);
  const url = testDatabaseUrl("e2e");
  execFileSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url, ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password },
  });
}
