import { recreateTestDatabases } from "../test-database";

export const WORKERS = 4;

/** One database per worker, so test files can run in parallel. */
export default function globalSetup() {
  return recreateTestDatabases(Array.from({ length: WORKERS }, (_, index) => `w${index + 1}`));
}
