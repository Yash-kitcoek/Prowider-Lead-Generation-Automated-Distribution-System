"use client";

import { useState } from "react";
import { api, errorMessage } from "./api-client";
import { Button } from "./ui";

export function LogoutButton() {
  const [failure, setFailure] = useState("");
  async function logout() {
    try {
      await api("/api/auth/logout", {});
      // Full navigation, so no customer data stays in the client router cache.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/admin/login");
    } catch (error) {
      setFailure(errorMessage(error));
    }
  }
  return (
    <div className="shrink-0 text-right">
      <Button variant="secondary" onClick={logout}>
        Log out
      </Button>
      {failure && <p role="alert" className="mt-1 text-sm text-red-700">{failure}</p>}
    </div>
  );
}
