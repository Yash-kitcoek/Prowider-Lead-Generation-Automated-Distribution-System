const MAX_ATTEMPTS = 4;

/** Walks the cause chain because the driver adapter wraps the PostgreSQL error. */
export function isTransientConflict(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 6; depth++) {
    const { code, originalCode, cause, meta } = current as {
      code?: string;
      originalCode?: string;
      cause?: unknown;
      meta?: { driverAdapterError?: unknown };
    };
    // P2034: Prisma write conflict. 40001: serialization failure. 40P01: deadlock.
    if ([code, originalCode].some((value) => value && ["P2034", "40001", "40P01"].includes(value))) return true;
    current = cause ?? meta?.driverAdapterError;
  }
  return false;
}

/** Retries only database conflicts that are safe to replay; everything else is rethrown at once. */
export async function withTransactionRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isTransientConflict(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** attempt * (0.5 + Math.random() / 2)));
    }
  }
}
