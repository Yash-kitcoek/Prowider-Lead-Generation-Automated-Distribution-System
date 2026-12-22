"use client";

import { useState, type SubmitEvent } from "react";
import { z } from "zod";
import { leadSchema } from "@/lib/validation";
import { api, ApiError, errorMessage } from "./api-client";
import { REASONS } from "./labels";
import { Alert, Button, Card, Field, inputClass } from "./ui";

type Result = { status: "ALLOCATED"; providerIds: number[] } | { status: "PENDING_ALLOCATION"; pendingReason: string };
type FieldErrors = Record<string, string[] | undefined>;

export function EnquiryForm() {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState("");
  const [result, setResult] = useState<Result>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const parsed = leadSchema.safeParse({ ...values, serviceId: Number(values.serviceId) });
    setFailure("");
    setResult(undefined);
    if (!parsed.success) {
      const fieldErrors: FieldErrors = z.flattenError(parsed.error).fieldErrors;
      setErrors(fieldErrors);
      const firstInvalid = Object.keys(leadSchema.shape).find((name) => fieldErrors[name]);
      form.querySelector<HTMLElement>(`[name="${firstInvalid}"]`)?.focus();
      return;
    }
    setErrors({});
    setIsSubmitting(true);
    try {
      setResult(await api<Result>("/api/leads", parsed.data));
      form.reset();
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setFailure(errorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  const control = (name: string) => ({
    id: name,
    name,
    className: inputClass,
    "aria-invalid": !!errors[name],
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  return (
    <Card>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field id="customerName" label="Customer name" error={errors.customerName?.[0]}>
          <input {...control("customerName")} autoComplete="name" maxLength={100} />
        </Field>
        <Field id="mobile" label="Mobile number" error={errors.mobile?.[0]}>
          <input {...control("mobile")} type="tel" autoComplete="tel" placeholder="98765 43210" maxLength={20} />
        </Field>
        <Field id="city" label="City" error={errors.city?.[0]}>
          <input {...control("city")} autoComplete="address-level2" maxLength={80} />
        </Field>
        <Field id="serviceId" label="Service type" error={errors.serviceId?.[0]}>
          <select {...control("serviceId")} defaultValue="">
            <option value="" disabled>
              Choose a service
            </option>
            {[1, 2, 3].map((id) => (
              <option key={id} value={id}>
                Service {id}
              </option>
            ))}
          </select>
        </Field>
        <Field id="description" label="Description" error={errors.description?.[0]}>
          <textarea {...control("description")} rows={4} maxLength={1000} />
        </Field>
        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? "Sending…" : "Send enquiry"}
        </Button>
        {failure && <Alert tone="bad">{failure}</Alert>}
        {result?.status === "ALLOCATED" && (
          <Alert tone="good">
            Enquiry sent to {result.providerIds.map((id) => `Provider ${id}`).join(", ")}.
          </Alert>
        )}
        {result?.status === "PENDING_ALLOCATION" && (
          <Alert tone="warn">
            Your enquiry is saved and waiting to be assigned. {REASONS[result.pendingReason]}. You do not need to
            send it again.
          </Alert>
        )}
      </form>
    </Card>
  );
}
