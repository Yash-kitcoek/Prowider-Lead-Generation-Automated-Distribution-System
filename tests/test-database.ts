import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { config } from "dotenv";
import { Client } from "pg";

/** URL of a throwaway sibling of TEST_DATABASE_URL, whose name must contain "test". */
export function testDatabaseUrl(suffix: string): string {
  config({ path: ".env.local", quiet: true });
  if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is not set");
  const url = new URL(process.env.TEST_DATABASE_URL);
  if (!/^\/\w*test\w*$/.test(url.pathname)) throw new Error('The test database name must contain "test"');
  url.pathname += `_${suffix}`;
  return url.href;
}

/** Drops and recreates the databases, then migrates them side by side. */
export async function recreateTestDatabases(suffixes: string[]) {
  const urls = suffixes.map(testDatabaseUrl);
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  for (const url of urls) {
    const name = new URL(url).pathname.slice(1);
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${name}"`);
  }
  await client.end();
  await Promise.all(
    urls.map((url) =>
      promisify(execFile)(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
      }),
    ),
  );
}
