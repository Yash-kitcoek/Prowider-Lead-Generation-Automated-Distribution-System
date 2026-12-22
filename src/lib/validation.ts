import { z } from "zod";
import { normalizeMobile } from "./phone";

// Shared by the browser form and the API, so both apply the same rules.

const text = (label: string, min: number, max: number) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`);

export const serviceIdSchema = z.union([z.literal(1), z.literal(2), z.literal(3)], {
  error: "Choose a service",
});
export type ServiceId = z.infer<typeof serviceIdSchema>;

const providerIdSchema = z.number().int().min(1).max(8);

export const leadSchema = z.strictObject({
  customerName: text("Name", 2, 100),
  mobile: z
    .string({ error: "Mobile number is required" })
    .trim()
    .max(20, "Enter a valid 10-digit Indian mobile number")
    .refine((value) => normalizeMobile(value) !== null, "Enter a valid 10-digit Indian mobile number"),
  city: text("City", 2, 80),
  serviceId: serviceIdSchema,
  description: text("Description", 5, 1000),
});
export type LeadInput = z.infer<typeof leadSchema>;

export const loginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(200)),
  password: z.string().min(1).max(200),
});

export const subscribeSchema = z.strictObject({
  providerId: providerIdSchema,
  plan: z.literal("MONTHLY"),
});

export const webhookSchema = z.object({
  type: z.enum(["payment.succeeded", "payment.failed"]),
  data: z.object({
    reference: z.string().min(1).max(100),
    providerId: z.number().int(),
    amount: z.number().int(),
    currency: z.string().length(3),
  }),
});
export type WebhookPayload = z.infer<typeof webhookSchema>;

const queryInt = (min: number, max: number) => z.coerce.number<string>().int().min(min).max(max);
const optionalService = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number<string>().pipe(serviceIdSchema).optional(),
);
const leadFilters = {
  search: z.string().trim().max(100).default(""),
  serviceId: optionalService,
  pageSize: queryInt(1, 50).default(5),
};

export const dashboardLeadsQuery = z.object({
  ...leadFilters,
  providerId: queryInt(1, 8),
  page: queryInt(1, 100_000).default(1),
});

/** `pages` holds the current page of each provider in id order, e.g. `1,1,3,1,1,1,1,1`. */
export const dashboardUpdatesQuery = z.object({
  ...leadFilters,
  pages: z
    .string()
    .default("1,1,1,1,1,1,1,1")
    .transform((value) => value.split(","))
    .pipe(z.array(queryInt(1, 100_000)).length(8)),
});

export const generateBatchSchema = z.strictObject({
  count: z.union([z.literal(1), z.literal(10), z.literal(20)]),
  service: z.union([serviceIdSchema, z.literal("mixed")]),
  /** Send the same mobile + service in every request. */
  duplicates: z.boolean().default(false),
  simulateNotificationFailure: z.boolean().default(false),
});

export const simulateWebhookSchema = z.strictObject({
  providerId: providerIdSchema,
  mode: z.enum(["success", "failed", "duplicate", "invalid-signature"]),
});

export const retryAllocationSchema = z.strictObject({ leadId: z.uuid().optional() });

export const retryNotificationsSchema = z.strictObject({
  id: z.uuid().optional(),
  simulateFailure: z.boolean().default(false),
});

/** A subscription can be ended here but never activated: only a signed webhook does that. */
export const providerStateSchema = z.union([
  z.strictObject({ providerId: providerIdSchema, isActive: z.boolean() }),
  z.strictObject({ providerId: providerIdSchema, subscriptionStatus: z.literal("EXPIRED") }),
]);
