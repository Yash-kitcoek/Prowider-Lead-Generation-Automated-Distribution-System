"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errorMessage } from "./api-client";
import { Alert, Button, Card } from "./ui";

export function DemoLogin() {
  const router = useRouter();
  const [failure, setFailure] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function logIn() {
    setFailure("");
    setIsSubmitting(true);
    try {
      await api("/api/auth/demo", {});
      router.push("/dashboard");
    } catch (error) {
      setFailure(errorMessage(error));
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="space-y-4">
      <Button onClick={logIn} disabled={isSubmitting} className="w-full">
        {isSubmitting ? "Logging in…" : "Log in as demo admin"}
      </Button>
      <p className="text-sm text-slate-600">
        (This is only for test purposes. A real service would require login credentials.)
      </p>
      {failure && <Alert tone="bad">{failure}</Alert>}
    </Card>
  );
}
