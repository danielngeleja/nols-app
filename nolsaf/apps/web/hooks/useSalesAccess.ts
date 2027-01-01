"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import apiClient from "@/lib/apiClient";
import { waits } from "@/lib/partnerHomes";
import { NO_ACCESS, type SalesAccess } from "@/lib/salesMenu";

/** How often the "which sections do I have" checks run again on their own. */
const RECHECK_MS = 5 * 60_000;
/** A page change rechecks at most this often. */
const MIN_GAP_MS = 30_000;
/** Every sales page draws its own shell, so what was learned is kept here: the menu does not grow rows on each page. */
let kept: { who: string; at: number; access: SalesAccess } = { who: "", at: 0, access: NO_ACCESS };

/** Told by the "Homes to find" page once it knows, so the menu agrees with it at once. */
export const HOMES_CHANGED = "sales-homes-changed";
export const tellHomes = (waiting: number) => window.dispatchEvent(new CustomEvent(HOMES_CHANGED, { detail: waiting }));

/**
 * Which sections this partner has. Runs on load, on page changes, when the
 * window regains focus and every few minutes, so access an admin grants shows
 * up without a reload. Only a real "no" hides a section: a timeout, rate limit
 * or server error keeps the last answer instead of hiding it.
 */
export function useSalesAccess(who: string | undefined): { access: SalesAccess; refresh: (force?: boolean) => Promise<void> } {
  const pathname = usePathname();
  const [access, setAccess] = useState<SalesAccess>(() => (who && kept.who === who ? kept.access : NO_ACCESS));
  const alive = useRef(true);
  const learn = useCallback((news: Partial<SalesAccess>) => {
    if (!who) return;
    kept = { ...kept, access: { ...kept.access, ...news } };
    if (alive.current) setAccess(kept.access);
  }, [who]);

  const refresh = useCallback(async (force = false) => {
    if (!who) return;
    if (kept.who !== who) kept = { who, at: 0, access: NO_ACCESS };
    const now = Date.now();
    if (!force && now - kept.at < MIN_GAP_MS) { if (alive.current) setAccess(kept.access); return; }
    kept.at = now;
    const [team, agency, homes] = await Promise.allSettled([
      apiClient.get("/api/sales/team/status"), apiClient.get("/api/sales/agency/status"), apiClient.get("/api/sales/home-requests"),
    ]);
    if (kept.who !== who) return;
    const news: Partial<SalesAccess> = {};
    if (team.status === "fulfilled") {
      const data = team.value.data;
      Object.assign(news, { isTeamLead: Boolean(data?.isTeamLead), isRegionLead: Boolean(data?.isRegionLead), topTeamMonth: data?.topTeam?.mine ? String(data.topTeam.month) : null });
    }
    if (agency.status === "fulfilled") {
      const status = String(agency.value.data?.status || "");
      news.desk = status === "ACTIVE" || status === "PENDING_ACCEPTANCE" ? status : null;
    } else if ((agency.reason as any)?.response?.status === 404) news.desk = null; // The server's definite answer: not granted, or revoked.
    if (homes.status === "fulfilled") news.homes = (homes.value.data?.items ?? []).filter(waits).length;
    learn(news);
  }, [who, learn]);

  useEffect(() => {
    alive.current = true;
    const onFocus = () => void refresh(), onHomes = (event: Event) => learn({ homes: Number((event as CustomEvent<number>).detail) || 0 });
    window.addEventListener("focus", onFocus);
    window.addEventListener(HOMES_CHANGED, onHomes);
    const timer = window.setInterval(() => void refresh(true), RECHECK_MS);
    return () => {
      alive.current = false;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(HOMES_CHANGED, onHomes);
      window.clearInterval(timer);
    };
  }, [refresh, learn]);
  useEffect(() => { void refresh(); }, [pathname, refresh]);

  return { access, refresh };
}
