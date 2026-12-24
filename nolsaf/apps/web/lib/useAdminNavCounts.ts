"use client";

import { whileVisible } from "@/lib/whileVisible";
import { useEffect, useState } from "react";
import apiClient from "@/lib/apiClient";

export type AdminNavCounts = { listings: number; payouts: number; trips: number; groupStays: number; cancellations: number; tenantIds: number; inspections: number; enquiries: number; longStays: number; longStayRequests: number; longStayAddons: number };

/**
 * What waits in each admin section (GET /api/admin/nav-counts). Shared by the
 * sidebar and the header tabs. Refreshed once a minute and when the tab regains
 * focus; a failed load keeps the last known numbers.
 */
export function useAdminNavCounts() {
  const [counts, setCounts] = useState<AdminNavCounts | null>(null);
  useEffect(() => {
    let cancelled = false;
    let last = 0;
    const load = async () => {
      last = Date.now();
      try {
        const res = await apiClient.get<AdminNavCounts>("/api/admin/nav-counts");
        if (!cancelled && res.data) setCounts(res.data);
      } catch {
        // A count is a hint; keep the last known value.
      }
    };
    void load();
    const stop = whileVisible(load, 60_000);
    // Opening the tab can fire both the timer and focus: one read is enough.
    const onFocus = () => { if (Date.now() - last > 2_000) void load(); };
    const onQueueChange = () => void load();
    const onNotification = (event: Event) => {
      const detail = (event as CustomEvent<{ template?: string }>).detail;
      if (detail?.template?.startsWith("long_stay_")) void load();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("nols:admin-notification", onNotification);
    window.addEventListener("nols:admin-long-stay-queue-change", onQueueChange);
    return () => {
      cancelled = true;
      stop();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("nols:admin-notification", onNotification);
      window.removeEventListener("nols:admin-long-stay-queue-change", onQueueChange);
    };
  }, []);
  return counts;
}
