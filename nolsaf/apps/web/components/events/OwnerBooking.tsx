"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarCheck2, Camera, Check, ChevronDown, CircleSlash2, FileText, Handshake, ImageUp, Loader2, LockKeyhole, PartyPopper, Plus, ShieldCheck, TriangleAlert, Wallet, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { StepLine, type Step } from "@/components/account-security/parts";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import type { Booking } from "./EventHireWorkspace";
import { tsh } from "./eventHireTypes";
import { briefOf, DateTile, hours, slotOf } from "./OwnerRequest";
import { bookingStanding, bookingStop, depositSays, hasEnded, isActive, ownTransfers, settling, stamp } from "./ownerEvents";
import css from "./hired-events.module.css";

export const problemOf = (error: any): string => error?.response?.data?.error || "That did not go through. Refresh and try again.";
const tileStop = (stop: string) => ({ confirm: "answer", checks: "check", closed: "closed" } as Record<string, string>)[stop];

/** One booking as a line; what it opens hangs under it. `state` and `under` change with the tab. */
export function OwnerBookingRow({ row, now, open, opening, busy, onToggle, state, under, children }: {
  row: Booking; now: number; open: boolean; opening: boolean; busy: boolean; onToggle: () => void; state?: ReactNode; under?: string; children?: ReactNode;
}) {
  const stop = bookingStop(row, now), act = stop === "confirm" && !open, tone = tileStop(stop);
  const yours = (row.ownerDue ?? 0) + row.claims.reduce((sum, claim) => sum + (claim.award ?? 0), 0);
  return (
    <li className={css.request} data-open={open || undefined}>
      <div className={css.line}>
        <DateTile iso={row.startsAt} stop={tone} />
        <div className={css.what}><h3>{row.propertyTitle}</h3><p>{briefOf(row)}</p></div>
        <div className={css.when}>{state ?? <b data-stop={tone}>{bookingStanding(row, now)}</b>}<p>{under ?? hours(row)}</p></div>
        <div className={css.much}><b>{tsh(yours)}</b><span>{stop === "closed" ? "would have been yours" : stop === "paid" ? "you received" : "you receive"}</span></div>
        <button type="button" className={act ? pay.go : pay.ghost} disabled={busy} aria-expanded={open} aria-label={`${open ? "Close" : act ? "Confirm" : "Open"} the booking at ${row.propertyTitle}, ${slotOf(row)}`} onClick={onToggle}>
          {opening ? "Opening" : open ? "Close" : act ? "Confirm" : "Open"}<ChevronDown aria-hidden />
        </button>
      </div>
      {children}
    </li>
  );
}

const KINDS: Record<string, string> = { BEFORE: "Before the event", AFTER: "After the event", RECEIPT: "Repair receipt", OTHER: "Other photo" };

/** Private photos of the venue. The server only takes "before" ahead of the event and "after" once it ends. */
function Photos({ booking: b, base, now, onReload }: { booking: Booking; base: string; now: number; onReload: () => Promise<void> }) {
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  const open = Boolean(b.paidAt) && isActive(b) && !settling(b), before = new Date(b.startsAt).getTime() > now;
  const kinds = !open ? [] : before ? ["BEFORE", "OTHER"] : hasEnded(b, now) ? ["AFTER", "RECEIPT", "OTHER"] : ["OTHER"];
  const add = async (kind: string, file?: File) => {
    if (!file) return;
    setBusy(kind); setError("");
    try {
      const body = new FormData();
      body.append("kind", kind);
      body.append("file", file);
      await apiClient.post(`${base}/bookings/${b.reference}/evidence`, body);
      await onReload();
    } catch (cause) { setError(problemOf(cause)); } finally { setBusy(""); }
  };
  return (
    <details className={css.fold} open={before && open && !b.evidence.length}>
      <summary><Camera aria-hidden />Photos of the venue{b.evidence.length ? ` (${b.evidence.length})` : ""}<ChevronDown aria-hidden /></summary>
      <p>{before ? "Take photos before the event starts. Without them you cannot claim for damage." : "Only you, the client and NoLSAF can see these."}</p>
      {b.evidence.length > 0 && <ul className={css.photos}>{b.evidence.map((e) => <li key={e.reference}><a href={`${base}/bookings/${b.reference}/evidence/${e.reference}`} target="_blank" rel="noopener noreferrer"><FileText aria-hidden /><b>{KINDS[e.kind] ?? "Photo"}</b><span>{e.own ? "Yours" : "From the client"}, {stamp(e.createdAt)}</span></a></li>)}</ul>}
      {kinds.length > 0 && <div className={css.adds}>{kinds.map((kind) => (
        <label key={kind} className={pay.ghost} data-busy={busy ? "" : undefined}>{busy === kind ? <Loader2 className={pay.spin} aria-hidden /> : <ImageUp aria-hidden />}{busy === kind ? "Adding" : `Add: ${KINDS[kind].toLowerCase()}`}
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busy)} onChange={(e) => { void add(kind, e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      ))}</div>}
      {error && <p className={css.wrong} role="alert">{error}</p>}
    </details>
  );
}

type Item = { description: string; cost: string; worn: string };
const blank: Item = { description: "", cost: "", worn: "" };

/** A claim against the deposit. The server caps it at the deposit; this shows the same sum. */
function DamageForm({ booking: b, base, onReload, onCancel }: { booking: Booking; base: string; onReload: () => Promise<void>; onCancel: () => void }) {
  const [said, setSaid] = useState(""), [items, setItems] = useState<Item[]>([blank]), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const mine = b.evidence.filter((e) => e.own), before = mine.some((e) => e.kind === "BEFORE"), after = mine.some((e) => e.kind === "AFTER");
  const lines = items.map((item) => ({ description: item.description.trim(), cost: Math.round(Number(item.cost) || 0), depreciationPercent: Math.round(Number(item.worn) || 0) }));
  const asked = Math.min(b.deposit, lines.reduce((sum, line) => sum + Math.round((line.cost * (100 - line.depreciationPercent)) / 100), 0));
  const ready = before && after && said.trim().length >= 30 && asked > 0 && lines.every((line) => line.description.length >= 5 && line.cost >= 1 && line.depreciationPercent >= 0 && line.depreciationPercent <= 100);
  const change = (i: number, patch: Partial<Item>) => setItems((all) => all.map((item, n) => (n === i ? { ...item, ...patch } : item)));
  return (
    <form className={css.claim} onSubmit={async (e) => {
      e.preventDefault();
      if (!ready || busy) return;
      setBusy(true); setError("");
      try {
        await apiClient.post(`${base}/bookings/${b.reference}/claim`, { version: b.version, description: said.trim(), items: lines, evidence: mine.slice(0, 24).map(({ reference, kind }) => ({ reference, kind })) });
        await onReload();
      } catch (cause) { setError(problemOf(cause)); } finally { setBusy(false); }
    }}>
      <h4>Report damage</h4>
      <p>The client answers within 48 hours, then NoLSAF decides. Normal wear does not count.</p>
      <ul className={css.needs}>{[[before, "Your photo from before"], [after, "Your photo from after"]].map(([ok, name]) => <li key={String(name)} data-ok={ok || undefined}>{ok ? <Check aria-hidden /> : <Camera aria-hidden />}{name}</li>)}</ul>
      {!before && <p className={css.wrong}>{hasEnded(b, Date.now()) ? "There is no photo of yours from before the event, so a claim cannot be sent here. Ask NoLSAF to review the booking instead." : "Add a photo from before the event."}</p>}
      <label>What happened?<textarea rows={3} maxLength={2000} value={said} onChange={(e) => setSaid(e.target.value)} placeholder="What was damaged, and how" /><small>{said.trim().length < 30 ? `${30 - said.trim().length} more letters` : "Good"}</small></label>
      <div className={css.broken}>
        {items.map((item, i) => (
          <div key={i}>
            <label>Damaged item<input maxLength={200} value={item.description} onChange={(e) => change(i, { description: e.target.value })} placeholder="Two glass tables" /></label>
            <label>Cost to repair, TSh<input inputMode="numeric" value={item.cost && Number(item.cost).toLocaleString("en-US")} onChange={(e) => change(i, { cost: e.target.value.replace(/\D/g, "").slice(0, 9) })} placeholder="0" /></label>
            <label>Already worn, %<input inputMode="numeric" value={item.worn} onChange={(e) => change(i, { worn: String(Math.min(100, Number(e.target.value.replace(/\D/g, "").slice(0, 3)))) })} placeholder="0" /></label>
            {items.length > 1 && <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => setItems((all) => all.filter((_, n) => n !== i))}><X aria-hidden /></button>}
          </div>
        ))}
        {items.length < 20 && <button type="button" className={css.link} onClick={() => setItems((all) => [...all, blank])}><Plus aria-hidden />Another item</button>}
      </div>
      {error && <p className={css.wrong} role="alert">{error}</p>}
      <footer><p>You ask for <b>{tsh(asked)}</b> of the {tsh(b.deposit)} deposit</p><span><button type="button" className={pay.ghost} disabled={busy} onClick={onCancel}>Back</button><button className={pay.go} disabled={!ready || busy}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : null}Send the claim</button></span></footer>
    </form>
  );
}

const MOVES: Record<string, string> = { OWNER_PAYOUT: "Venue money, to you", DAMAGE_AWARD: "Damage money, to you", DEPOSIT_REFUND: "Deposit, back to the client", CANCELLATION_REFUND: "Refund to the client" };
const AT: Record<string, string> = { REVIEW: "Being checked", APPROVED: "Being sent", PAID: "Paid" };

/** One booking opened: its road, the one thing the owner does now, the money, and the rest folded. */
export function OwnerBookingBody({ booking: b, base, now, busy, onAct, onReload }: {
  booking: Booking; base: string; now: number; busy: boolean; onAct: (action: "COMPLETE" | "REQUEST_CANCEL", note?: string) => Promise<boolean>; onReload: () => Promise<void>;
}) {
  const [form, setForm] = useState<"damage" | "help" | null>(null), [note, setNote] = useState("");
  const stop = bookingStop(b, now), ended = hasEnded(b, now), claim = b.claims[0], own = ownTransfers(b), award = b.claims.reduce((sum, c) => sum + (c.award ?? 0), 0);
  const inWindow = new Date(b.claimDeadline).getTime() > now, untouched = Boolean(b.paidAt) && isActive(b) && !settling(b);
  const canClaim = untouched && ended && inWindow && !claim && b.deposit > 0, canAsk = untouched && inWindow && !b.cancellationRequestedAt;
  const confirmed = b.status === "COMPLETED", paid = stop === "paid";
  const steps: Step[] = stop === "closed"
    ? [{ name: b.paidAt ? "Paid" : "Not paid", text: b.paidAt ? "By the client" : "Time ran out", Icon: Wallet, done: Boolean(b.paidAt), later: !b.paidAt }, { name: "Closed", text: b.status === "CANCELLED" ? "Cancelled" : "The day is free", Icon: CircleSlash2, later: true }]
    : [
      { name: "Client paid", text: b.paidAt ? stamp(b.paidAt).split(",")[0] : "Not yet", Icon: Wallet, done: Boolean(b.paidAt), strong: !b.paidAt },
      { name: "Event day", text: stamp(b.startsAt).split(",")[0], Icon: PartyPopper, done: ended && Boolean(b.paidAt), strong: Boolean(b.paidAt) && !ended, later: !b.paidAt },
      { name: "Both confirm", text: confirmed ? "It took place" : b.ownerCompletedAt ? "Client next" : "You, then the client", Icon: Handshake, done: confirmed, held: stop === "confirm", strong: ended && !confirmed && stop !== "confirm", later: !ended },
      { name: "Checks", text: claim && claim.status !== "RESOLVED" ? "Damage claim" : "48 hours after", Icon: ShieldCheck, done: paid, strong: confirmed && !paid, later: !confirmed },
      { name: "Paid to you", text: paid && own[0]?.paidAt ? stamp(own[0].paidAt).split(",")[0] : "Your share", Icon: CalendarCheck2, done: paid, later: !paid },
    ];
  const ask = async () => { if (await onAct("REQUEST_CANCEL", note.trim())) { setForm(null); setNote(""); } };
  return (
    <div className={css.open} aria-label={`Booking at ${b.propertyTitle}`} role="group">
      <StepLine label="Where this booking stands" steps={steps} />
      <div className={css.halves}>
        <div>
          {form === "damage" ? <DamageForm booking={b} base={base} onReload={async () => { await onReload(); setForm(null); }} onCancel={() => setForm(null)} />
            : form === "help" ? (
              <div className={css.claim}>
                <h4>Ask NoLSAF to step in</h4>
                <p>For a cancellation, or a problem with this event. Your money waits until NoLSAF has answered.</p>
                <label>What is wrong?<textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened, and what you want" /><small>{note.trim().length < 12 ? `${12 - note.trim().length} more letters` : "Good"}</small></label>
                <footer><p>The booking stays until NoLSAF decides.</p><span><button type="button" className={pay.ghost} disabled={busy} onClick={() => setForm(null)}>Back</button><button type="button" className={pay.go} disabled={busy || note.trim().length < 12} onClick={() => void ask()}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : null}Send to NoLSAF</button></span></footer>
              </div>
            ) : stop === "confirm" ? (
              <div className={css.ask}>
                <h3>Did the event take place?</h3>
                <p>{canClaim ? `Check your venue first. Damage can be reported until ${stamp(b.claimDeadline)}.` : "Your payout is prepared once you and the client confirm."}</p>
                <div><button type="button" className={pay.go} disabled={busy} onClick={() => void onAct("COMPLETE")}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : <Check aria-hidden />}Yes, it took place</button>
                  {canClaim && <button type="button" className={`${pay.ghost} ${css.bad}`} disabled={busy} onClick={() => setForm("damage")}><TriangleAlert aria-hidden />Report damage</button>}</div>
              </div>
            ) : <>
              <p className={css.said}>{bookingStanding(b, now)}.</p>
              <p className={css.hold}>{b.cancellationRequestedAt ? `Reason given: ${b.cancellationReason}` : stop === "closed" ? (b.status === "CANCELLED" ? b.cancellationReason || "Nothing is left to do." : "The day is free for others.") : `${slotOf(b)}${b.organizer ? `, for ${b.organizer}` : ""}.`}</p>
              {canClaim && <div className={css.ask}><div><button type="button" className={`${pay.ghost} ${css.bad}`} disabled={busy} onClick={() => setForm("damage")}><TriangleAlert aria-hidden />Report damage</button></div></div>}
            </>}

          {claim && (
            <details className={css.fold} open={claim.status !== "RESOLVED"}>
              <summary><TriangleAlert aria-hidden />Your damage claim<ChevronDown aria-hidden /></summary>
              <p>{claim.description}</p>
              <dl>
                {claim.items.map((item, i) => <div key={i}><dt>{item.description}{item.depreciationPercent ? `, ${item.depreciationPercent}% worn` : ""}</dt><dd>{tsh(item.cost)}</dd></div>)}
                <div><dt>You asked for</dt><dd>{tsh(claim.requestedAmount)}</dd></div>
                {claim.status === "RESOLVED" ? <div><dt>NoLSAF gave you</dt><dd>{tsh(claim.award ?? 0)}</dd></div> : !claim.clientResponse ? <div><dt>The client answers by</dt><dd>{stamp(claim.responseDueAt)}</dd></div> : null}
              </dl>
              {claim.clientResponse && <p><b>The client said:</b> {claim.clientResponse}</p>}
              {claim.decisionReason && <p><b>Why:</b> {claim.decisionReason}</p>}
            </details>
          )}
          {b.paidAt && <Photos booking={b} base={base} now={now} onReload={onReload} />}
        </div>
        <dl className={css.money} aria-label="The money">
          <div><dt>{b.paidAt ? "The client paid" : "The client pays"}</dt><dd>{tsh(b.total)}</dd></div>
          {b.deposit > 0 && <div><dt>Deposit, not yours</dt><dd>- {tsh(b.deposit)}</dd></div>}
          {b.fee ? <div><dt>NoLSAF fee</dt><dd>- {tsh(b.fee)}</dd></div> : null}
          {award > 0 && <div><dt>For the damage</dt><dd>+ {tsh(award)}</dd></div>}
          <div data-yours data-line><dt>{paid ? "You received" : stop === "closed" ? "Would have been yours" : "You receive"}</dt><dd>{tsh((b.ownerDue ?? 0) + award)}</dd></div>
          {b.deposit > 0 && <div className={css.aside}><dt>{depositSays(b)}</dt><dd>{tsh(b.deposit)}</dd></div>}
          {b.transfers.length > 0 && <div className={css.moves}><dt>Where the money went</dt><dd>{b.transfers.map((t) => <p key={t.reference} data-paid={t.status === "PAID" || undefined}><span>{MOVES[t.kind] ?? "Extra payment, back to the client"}<small>{t.paidAt ? `Paid ${stamp(t.paidAt)}` : AT[t.status] ?? "Being checked"}</small></span><b>{tsh(t.amount)}</b></p>)}</dd></div>}
        </dl>
      </div>
      <div className={css.links}>
        {b.paidAt && <Link href={`/owner/properties/events/payments/${encodeURIComponent(b.reference)}`} target="_blank" rel="noopener noreferrer"><FileText aria-hidden />Payment confirmation</Link>}
        {b.venueRef && <Link href={`/owner/properties/${encodeURIComponent(b.venueRef)}/events`}><LockKeyhole aria-hidden />Venue rules and prices</Link>}
        {canAsk && form !== "help" && <button type="button" className={css.quiet} disabled={busy} onClick={() => setForm("help")}>Cancel or report a problem</button>}
      </div>
    </div>
  );
}
