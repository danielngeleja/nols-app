import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "../../auth";
import { fetchTickets } from "../../events/eventsApi";
import { savedTickets, saveTickets, ticketsEra } from "../../events/savedTickets";
import { orderIn, type SavedTickets, STALE, type TicketsPage } from "../../events/tickets";
import type { ApiError } from "../../lib/apiClient";

/** The tickets of one order. The copy on the phone shows at once, and stays when there is no internet. */
export function useTickets(order: string) {
  const { token, user } = useAuth();
  const id = user?.id ?? null;
  const [page, setPage] = useState<TicketsPage | null>(null);
  /** When the copy on show was true. Null while it is what the server just said. */
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [failed, setFailed] = useState<ApiError | null>(null);
  const [asking, setAsking] = useState(true);
  const alive = useRef(true), fresh = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    setAsking(true);
    const era = ticketsEra();
    try {
      const next = await fetchTickets(order, token);
      fresh.current = Date.now();
      if (id != null && next.mine) void saveTickets(id, order, next, era);
      if (alive.current) { setPage(next); setSavedAt(null); setFailed(null); }
      return true;
    } catch (error) {
      if (alive.current) { setFailed(error as ApiError); setSavedAt((at) => at ?? (fresh.current || null)); }
      return false;
    } finally {
      if (alive.current) setAsking(false);
    }
  }, [id, order, token]);

  useEffect(() => {
    let mounted = true;
    fresh.current = 0;
    if (id != null) void savedTickets(id).then((all) => {
      const kept = all.find((s) => s.order === order);
      if (mounted && kept && !fresh.current) { setPage(kept.page); setSavedAt(kept.at); }
    });
    void load();
    return () => { mounted = false; };
  }, [id, load, order]);
  return { page, savedAt, failed, asking, load };
}

/** Brings the tickets of stays still to come onto the phone without being asked, and gives what is kept there. */
export function useKeptTickets(links: Array<string | null | undefined>, ready: boolean) {
  const { token, user } = useAuth();
  const id = user?.id ?? null;
  const [kept, setKept] = useState<SavedTickets[]>([]);
  const orders = links.map(orderIn).filter(Boolean).slice(0, 5).join(",");
  useEffect(() => {
    if (id == null) { setKept([]); return; }
    let mounted = true;
    const era = ticketsEra();
    void (async () => {
      const have = await savedTickets(id);
      if (mounted) setKept(have);
      if (!ready || !token || !orders) return;
      const due = orders.split(",").filter((order) => !have.some((s) => s.order === order && Date.now() - s.at < STALE));
      await Promise.all(due.map((order) => fetchTickets(order, token).then((page) => (page.mine ? saveTickets(id, order, page, era) : undefined)).catch(() => undefined)));
      if (due.length && mounted) { const now = await savedTickets(id); if (mounted) setKept(now); }
    })();
    return () => { mounted = false; };
  }, [id, orders, ready, token]);
  return kept;
}
