"use client";

/**
 * Assisted listings: properties sales partners listed for owners
 * (docs/SALES_ASSISTED_LISTING.md). An owner query pauses its listing until an
 * admin calls the owner and resumes or cancels it. Approval of the listing
 * itself happens in Properties as usual; attribution in Conversion review.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CheckCircle2, Clock3, HandHelping, MapPin, MapPinOff, MessageCircleQuestion, PencilLine, XCircle, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import StageRoad from "@/components/admin/sales/StageRoad";
import ListingDialog from "./ListingDialog";
import { STATUS_TEXT, TAB_STATUS, eat, where, type Action, type Row, type Status, type Tab } from "./model";
import css from "./assisted.module.css";

const NOTHING: Record<Tab, [string, string]> = {
  OPEN: ["No partner is listing now", "A property shows here once a partner starts it for an owner"],
  REVIEW: ["Nothing waits for review", "Finished listings come here before they go live"],
  LIVE: ["Nothing is live yet", "Approve a listing in Properties and it moves here"],
  QUERIES: ["No owner has a question", "A question pauses the listing until you call the owner"],
  CLOSED: ["Nothing was cancelled", "Listings that stopped are kept here"],
};
const ICON: Record<Status, LucideIcon> = { DRAFTING: PencilLine, RETURNED: PencilLine, SUBMITTED: Clock3, APPROVED: CheckCircle2, PAUSED_OBJECTION: MessageCircleQuestion, CANCELLED: XCircle };
type Counts = Partial<Record<Status, number>>;
const countOf = (counts: Counts, tab: Tab) => TAB_STATUS[tab].reduce((sum, status) => sum + (counts[status] ?? 0), 0);

export default function AdminAssistedListingsPage() {
  const [tab, setTab] = useState<Tab>("QUERIES");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState<Row | null>(null);
  const [actError, setActError] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const landed = useRef(false);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = (turn.current += 1);
    setLoading(true);
    try {
      const pages = await Promise.all(TAB_STATUS[tab].map((status) => apiClient.get<{ listings?: Row[]; counts?: Counts }>("/api/admin/sales/assisted-listings", { params: { status, pageSize: 100 } })));
      if (mine !== turn.current) return;
      const next = pages[0].data.counts ?? {};
      setRows(pages.flatMap((page) => page.data.listings ?? []));
      setCounts(next);
      setError("");
      // The first look opens where the work is: owner queries, else the next stage that holds something.
      if (!landed.current) {
        landed.current = true;
        const busiest = (["QUERIES", "REVIEW", "OPEN", "LIVE"] as const).find((key) => countOf(next, key));
        if (busiest && busiest !== tab) { setRows(null); setTab(busiest); }
      }
    } catch (cause: any) {
      if (mine === turn.current) setError(cause?.response?.data?.error || "Could not load assisted listings.");
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, [tab]);
  useEffect(() => { void load(); }, [load]);

  const pick = (key: Tab) => { landed.current = true; setNotice(""); if (key !== tab) { setRows(null); setTab(key); } };
  const act = async (row: Row, kind: Action, why: string) => {
    const name = row.property?.title || "The listing";
    setBusy(kind); setActError("");
    try {
      const { data } = await apiClient.post(`/api/admin/sales/assisted-listings/${row.id}/${kind === "WITHDRAW" ? "cancel" : "resolve"}`, kind === "WITHDRAW" ? { reason: why } : { outcome: kind, reason: why });
      setNotice(kind === "RESUME" ? `${name} was resumed` : kind === "WITHDRAW" ? `${name} was withdrawn` : `${name} was cancelled.${data?.partnerPaused ? ` ${row.partner.code} can no longer list for owners until you clear the pause.` : ""}`);
      setOpen(null);
      await load();
    } catch (cause: any) { setActError(cause?.response?.data?.error || "That did not work. Reload and try again."); }
    finally { setBusy(null); }
  };

  const at = (key: Tab) => (counts ? countOf(counts, key) : undefined);
  return (
    <div className={css.page}>
      <StageRoad<Tab>
        title="Assisted listings"
        stops={[{ key: "OPEN", label: "Being listed", Icon: PencilLine, count: at("OPEN"), warn: counts?.RETURNED ? `${counts.RETURNED} sent back` : false }, { key: "REVIEW", label: "In review", Icon: Clock3, count: at("REVIEW") }, { key: "LIVE", label: "Live", Icon: CheckCircle2, count: at("LIVE") }]}
        aside={[{ key: "QUERIES", label: "Owner queries", Icon: MessageCircleQuestion, count: at("QUERIES"), warn: Boolean(at("QUERIES")) }, { key: "CLOSED", label: "Cancelled", Icon: XCircle, count: at("CLOSED") }]}
        active={tab} onPick={pick} onRefresh={() => void load()} loading={loading}
      />
      <section className={css.list} aria-busy={loading}>
        {notice ? <p role="status" className={css.told}><Check aria-hidden />{notice}</p> : null}
        {error ? <p role="alert" className={css.wrong}>{error} <button type="button" onClick={() => void load()}>Try again</button></p> : null}
        {!rows ? (error ? null : <ol aria-hidden>{[0, 1, 2].map((i) => <li key={i} className={css.ghost}><i /><span /><span /></li>)}</ol>)
          : !rows.length ? <div className={css.none}><i aria-hidden><HandHelping /></i><b>{NOTHING[tab][0]}</b><span>{NOTHING[tab][1]}</span></div>
          : <ol>{rows.map((row, i) => {
            const Icon = ICON[row.status], asks = row.status === "PAUSED_OBJECTION";
            return <li key={row.id} data-warn={asks || row.status === "RETURNED" || undefined} style={{ animationDelay: `${Math.min(i, 6) * 45}ms` }}>
              <i aria-hidden><Icon /></i>
              <p><b>{row.property?.title || "Untitled"}</b><small>{where(row)}</small></p>
              <p><b>{row.ownerName || "Owner"}</b><small>{row.ownerPhone}{row.ownerEngaged ? "" : ", not signed in yet"}</small></p>
              <p className={css.by}><b>{row.partner.name || row.partner.code}</b><small>{row.partner.code}</small></p>
              <p className={css.sign} data-warn={row.visit ? undefined : ""}>{row.status === "CANCELLED" || asks || row.status === "RETURNED" ? <span>{asks ? row.objectionNote || `Asked ${eat(row.objectedAt)}` : row.cancelReason || STATUS_TEXT[row.status]}</span> : <>{row.visit ? <MapPin aria-hidden /> : <MapPinOff aria-hidden />}{row.visit ? "Visited" : "No visit"}</>}</p>
              <button type="button" data-main={asks || undefined} onClick={() => { setActError(""); setOpen(row); }} aria-label={`${asks ? "Settle" : "Open"} ${row.property?.title || "listing"}`}>{asks ? "Settle" : "Open"}<ArrowRight aria-hidden /></button>
            </li>;
          })}</ol>}
      </section>
      {open ? <ListingDialog key={open.id} row={open} busy={busy} error={actError} onClose={() => { if (!busy) setOpen(null); }} onAct={(kind, why) => void act(open, kind, why)} /> : null}
    </div>
  );
}
