"use client";
import { useEffect, useState } from "react";
import apiClient from "@/lib/apiClient";

/** Guests in the owner's homes now, and those due to leave. */
export type OwnerStayCounts = { inHouse: number; leaving: number };

/** Read once for the whole owner workspace; the side menu and the phone dock show the same numbers. */
export function useOwnerStayCounts(enabled: boolean): OwnerStayCounts {
  const [counts, setCounts] = useState<OwnerStayCounts>({ inHouse: 0, leaving: 0 });
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    const abortController = new AbortController();
    let intervalId: ReturnType<typeof setInterval> | null = null;
    let authFailed = false;

    const fetchCounts = async () => {
      if (!mounted || authFailed) return;
      try {
        const response = await apiClient.get("/api/owner/bookings/sidebar-counts", {
          signal: abortController.signal,
          timeout: 10000,
        });
        if (!mounted) return;
        const data = response.data ?? {};
        setCounts({ inHouse: Number(data.checkedIn ?? 0), leaving: Number(data.checkoutDue ?? 0) });
      } catch (err: any) {
        if (!mounted) return;
        if (err.code === "ECONNABORTED" || err.name === "AbortError" || err.message === "Request aborted") return;
        const status = err?.response?.status;
        if (status === 401 || status === 403) {
          authFailed = true;
          if (intervalId) {
            clearInterval(intervalId);
            intervalId = null;
          }
          return;
        }
      }
    };

    fetchCounts();
    intervalId = setInterval(() => {
      if (mounted && document.visibilityState === "visible") fetchCounts();
    }, 60_000);
    const onChanged = () => { if (mounted) fetchCounts(); };
    window.addEventListener("nols:checkedin-changed", onChanged);
    window.addEventListener("nols:checkout-changed", onChanged);
    return () => {
      mounted = false;
      abortController.abort();
      if (intervalId) clearInterval(intervalId);
      window.removeEventListener("nols:checkedin-changed", onChanged);
      window.removeEventListener("nols:checkout-changed", onChanged);
    };
  }, [enabled]);
  return counts;
}
