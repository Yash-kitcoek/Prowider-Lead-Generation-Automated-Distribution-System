import { defineConfig } from "@playwright/test";
import { testDatabaseUrl } from "./tests/test-database";

const PORT = 3100;
export const ADMIN = { email: "e2e@example.com", password: "e2e-only-password" };

/** Runs against `next start`, so build first. Uses the installed Chrome instead of a download. */
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: { baseURL: `http://localhost:${PORT}`, channel: "chrome", trace: "retain-on-failure" },
  webServer: {
    command: `node node_modules/next/dist/bin/next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    env: {
      DATABASE_URL: testDatabaseUrl("e2e"),
      SESSION_SECRET: "e2e-session-secret-e2e-session-secret",
      PAYMENT_WEBHOOK_SECRET: "e2e-webhook-secret-e2e-webhook-secret",
      CRON_SECRET: "e2e-cron-secret-e2e-cron-secret-e2e",
      RESEND_API_KEY: "",
    },
  },
});
