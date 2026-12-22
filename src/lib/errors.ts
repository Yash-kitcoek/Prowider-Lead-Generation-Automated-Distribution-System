const STATUS = {
  BAD_REQUEST: 400,
  INVALID_QUERY: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  INVALID_SIGNATURE: 401,
  STALE_TIMESTAMP: 401,
  FORBIDDEN: 403,
  CROSS_ORIGIN: 403,
  NOT_FOUND: 404,
  UNKNOWN_PAYMENT: 404,
  DUPLICATE_ENQUIRY: 409,
  EVENT_ID_REUSED: 409,
  PAYLOAD_TOO_LARGE: 413,
  VALIDATION_ERROR: 422,
  PAYMENT_MISMATCH: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  DATABASE_UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof STATUS;

/** An expected failure whose message is safe to show to the caller. */
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fields?: Record<string, string[] | undefined>,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}
