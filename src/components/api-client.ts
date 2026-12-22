export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: Record<string, string[] | undefined> = {},
  ) {
    super(message);
  }
}

/** Calls our JSON API and unwraps its envelope. A body turns the call into a POST. */
export async function api<T>(url: string, body?: object, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal,
      ...(body && { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0);
  }
  const result = await response.json().catch(() => null);
  if (!result?.success) {
    const { message = "Something went wrong. Please try again.", fields } = result?.error ?? {};
    throw new ApiError(message, response.status, fields);
  }
  return result.data;
}

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Please try again.";
