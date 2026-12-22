"use client";

import { useRouter } from "next/navigation";
import { useState, type SubmitEvent } from "react";
import { api, errorMessage } from "./api-client";
import { Alert, Button, Card, Field, inputClass } from "./ui";

export function LoginForm() {
  const router = useRouter();
  const [failure, setFailure] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setFailure("");
    setIsSubmitting(true);
    try {
      await api("/api/auth/login", values);
      router.push("/dashboard");
    } catch (error) {
      setFailure(errorMessage(error));
      setIsSubmitting(false);
    }
  }

  return (
    <Card>
      {/* method=post keeps the password out of the URL if the form is sent before hydration. */}
      <form method="post" onSubmit={submit} className="space-y-4">
        <Field id="email" label="Email">
          <input id="email" name="email" type="email" autoComplete="username" required className={inputClass} />
        </Field>
        <Field id="password" label="Password">
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className={inputClass}
          />
        </Field>
        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? "Logging in…" : "Log in"}
        </Button>
        {failure && <Alert tone="bad">{failure}</Alert>}
      </form>
    </Card>
  );
}
