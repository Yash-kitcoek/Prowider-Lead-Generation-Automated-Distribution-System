import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "./errors";
import { log } from "./log";

const MAX_BODY_BYTES = 16 * 1024;

export function ok(data: unknown, status = 200) {
  return NextResponse.json({ success: true, data }, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorResponse(error: unknown, requestId: string) {
  let appError: AppError;
  if (error instanceof AppError) {
    appError = error;
  } else {
    // Database messages can quote row values, so only the class and code are logged.
    const { name, code } = error as { name?: string; code?: string };
    log("error", "request.unhandled_error", { requestId, name, code });
    appError = new AppError("INTERNAL_ERROR", "Something went wrong. Please try again.");
  }
  const { code, message, fields, status } = appError;
  return NextResponse.json(
    { success: false, error: { code, message, ...(fields && { fields }) } },
    { status, headers: { "Cache-Control": "no-store", "X-Request-Id": requestId } },
  );
}

/** Wraps a route handler so every failure leaves in the same envelope. */
export function route<Args extends unknown[]>(handler: (request: Request, ...args: Args) => Promise<Response>) {
  return async (request: Request, ...args: Args): Promise<Response> => {
    try {
      return await handler(request, ...args);
    } catch (error) {
      return errorResponse(error, randomUUID());
    }
  };
}

export async function readRawBody(request: Request): Promise<string> {
  const tooLarge = new AppError("PAYLOAD_TOO_LARGE", "Request body is too large");
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) throw tooLarge;
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) throw tooLarge;
  return body;
}

export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new AppError("BAD_REQUEST", "Request body must be valid JSON");
  }
}

export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  const result = schema.safeParse(parseJson(await readRawBody(request)));
  if (result.success) return result.data;
  const { fieldErrors } = z.flattenError(result.error);
  throw new AppError("VALIDATION_ERROR", "Please check the submitted values", fieldErrors);
}

export function readQuery<T extends z.ZodType>(request: Request, schema: T): z.output<T> {
  const result = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (result.success) return result.data;
  const { fieldErrors } = z.flattenError(result.error);
  throw new AppError("INVALID_QUERY", "Invalid query parameters", fieldErrors);
}
