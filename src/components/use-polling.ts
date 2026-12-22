"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError, errorMessage } from "./api-client";

const INTERVAL_MS = 4000;

/**
 * Loads `url` now and again 4 seconds after each response, so requests never overlap. Pauses in a
 * hidden tab and keeps the last good data when a refresh fails.
 */
export function usePolling<T>(url: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date>();
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isLoading = false;

    async function load() {
      clearTimeout(timer);
      if (isLoading || document.hidden) return;
      isLoading = true;
      try {
        const next = await api<T>(url, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setData(next);
        setError("");
        setUpdatedAt(new Date());
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) {
          // Session ended: a full navigation also clears customer data from memory.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/admin/login");
          return;
        }
        setError(errorMessage(cause));
      } finally {
        isLoading = false;
      }
      timer = setTimeout(load, INTERVAL_MS);
    }

    void load();
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [url, refreshCount]);

  const refresh = useCallback(() => setRefreshCount((count) => count + 1), []);
  return { data, error, updatedAt, refresh };
}
