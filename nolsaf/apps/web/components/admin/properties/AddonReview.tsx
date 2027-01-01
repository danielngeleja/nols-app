"use client";

/**
 * The monthly part of a nightly listing: which rooms go by the month on the one
 * calendar, and the decision on it. It never changes the nightly listing.
 */
import { useState } from "react";
import { ArrowUpDown, CalendarRange, CheckCircle2, CircleAlert, FileSignature, Hourglass, Loader2, MoonStar, Pause, Play, Undo2 } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { many, money, type Addon, type AddonStatus } from "./longStayReviewModel";
import css from "./long-stay-review.module.css";

export const ADDON_STATUS: Record<AddonStatus, { label: string; tone?: "good" | "held" | "bad" }> = { DRAFT: { label: "Draft" }, PENDING: { label: "Waiting", tone: "held" }, APPROVED: { label: "On sale", tone: "good" }, PAUSED: { label: "Paused" }, REJECTED: { label: "Sent back", tone: "bad" } };
export const ADDON_HEADLINE: Record<AddonStatus, string> = { DRAFT: "The owner is still setting it up", PENDING: "Ready for your decision", APPROVED: "On sale by the month", PAUSED: "Paused, no new monthly tenants", REJECTED: "Sent back to the owner" };
type Action = "APPROVE" | "REJECT" | "PAUSE" | "RESUME";
const ACTIONS: Record<AddonStatus, Array<{ action: Action; label: string; Icon: typeof Play; main?: boolean; reason?: boolean }>> = {
  PENDING: [{ action: "REJECT", label: "Send back", Icon: Undo2, reason: true }, { action: "APPROVE", label: "Approve monthly", Icon: CheckCircle2, main: true }],
  APPROVED: [{ action: "PAUSE", label: "Pause monthly", Icon: Pause, reason: true }], PAUSED: [{ action: "RESUME", label: "Resume monthly", Icon: Play, main: true }], DRAFT: [], REJECTED: [],
};
const DONE: Record<Action, string> = { APPROVE: "Approved. It now also rents by the month, and the owner was told.", REJECT: "Sent back. The owner was told why.", PAUSE: "Paused. Running leases continue.", RESUME: "Resumed." };
/** Beds drawn one by one up to here, then as a number. */
const MOST = 10;

export default function AddonReview({ addon, pendingChecks, currency, onDecided }: { addon: Addon; pendingChecks?: boolean; currency: string; onDecided: () => void }) {
  const [note, setNote] = useState(""), [busy, setBusy] = useState(""), [error, setError] = useState(""), [done, setDone] = useState("");
  const actions = ACTIONS[addon.status];
  // One row per room type let by the month; the whole place is one row of one.
  const lines = addon.roomLines?.length ? addon.roomLines : [{ code: addon.roomCode ?? "whole", label: addon.roomCode ? addon.room?.label || addon.roomCode : "The whole place", rooms: addon.roomCode ? addon.room?.rooms ?? 1 : 1, maxLeases: addon.roomCode ? addon.maxLeases : 1, monthlyRent: 0 }];

  const decide = async (action: Action, reason?: boolean) => {
    if (reason && note.trim().length < 5) { setError("Write the owner a reason first."); return; }
    setBusy(action); setError("");
    try {
      await apiClient.post(`/api/admin/long-stay/addons/${encodeURIComponent(addon.ref)}/decide`, { action, note: note.trim() || null });
      setNote(""); setDone(DONE[action]); onDecided();
    } catch (cause: any) { setError(cause?.response?.data?.error || "Could not save the decision."); } finally { setBusy(""); }
  };

  return (
    <>
      <div className={css.split}>
        <h3>What goes by the month</h3>
        <ul>{lines.map((line) => {
          const all = Math.max(line.rooms, line.maxLeases), monthly = Math.min(line.maxLeases, all), nightly = all - monthly, whole = !addon.roomLines?.length && !addon.roomCode;
          return (
            <li key={line.code}>
              <p><b>{line.label}</b><span>{whole ? "One tenant at a time" : `${monthly} by the month${nightly ? `, ${nightly} by the night` : ""}`}</span></p>
              {all <= MOST
                ? <div aria-hidden>{Array.from({ length: all }, (_, i) => <i key={i} data-monthly={i < monthly || undefined}>{i < monthly ? <CalendarRange /> : <MoonStar />}</i>)}</div>
                : <div className={css.share} aria-hidden><i style={{ flexGrow: monthly }} data-monthly="" /><i style={{ flexGrow: nightly }} /></div>}
              {line.monthlyRent ? <strong>{money(line.monthlyRent, currency)}<small> a month</small></strong> : null}
            </li>
          );
        })}</ul>
        <p className={css.ways}>
          <span><Hourglass aria-hidden />{addon.turnoverDays ? `${many(addon.turnoverDays, "day")} between tenants` : "No gap between tenants"}</span>
          <span><ArrowUpDown aria-hidden />{addon.monthlyPriority ? "Monthly first, nights open 60 days ahead" : "First come, first served"}</span>
          {addon.runningLeases ? <span><FileSignature aria-hidden />{many(addon.runningLeases, "lease")} running</span> : null}
        </p>
      </div>
      {addon.note && addon.status !== "PENDING" ? <p className={css.last}><b>Last note to the owner</b>{addon.note}</p> : null}
      {pendingChecks ? <p className={css.warn} role="status"><CircleAlert aria-hidden />A partner must check the monthly items on site before you approve.</p> : null}
      {!addon.bookingsOpen && (addon.status === "PENDING" || addon.status === "PAUSED") ? <p className={css.warn}><CircleAlert aria-hidden />Long stays are switched off (LONG_STAY_OPEN), so approval is refused for now.</p> : null}
      {done ? <p className={css.done} role="status"><CheckCircle2 aria-hidden />{done}</p> : null}
      {actions.length ? (
        <div className={css.decide}>
          {actions.some(({ reason }) => reason) ? <textarea value={note} rows={1} maxLength={300} aria-label="Note to the owner" placeholder={`Note to the owner, needed to ${addon.status === "PENDING" ? "send back" : "pause"}`} onChange={(event) => { setNote(event.target.value); setError(""); }} /> : null}
          {actions.map(({ action, label, Icon, main, reason }) => <button key={action} type="button" className={main ? pay.go : pay.ghost} disabled={Boolean(busy) || (pendingChecks && main)} onClick={() => void decide(action, reason)}>{busy === action ? <Loader2 className={css.spin} aria-hidden /> : <Icon aria-hidden />}{label}</button>)}
          {error ? <p role="alert">{error}</p> : null}
        </div>
      ) : null}
    </>
  );
}
