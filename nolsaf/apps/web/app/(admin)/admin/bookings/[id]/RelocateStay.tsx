"use client";

// Moving a paid guest to another place. One line shows how far the move is; under it
// is the one thing to do now. Nothing about the booking changes before the last step.

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowRightLeft, Banknote, BadgeCheck, Car, Check, Hotel, KeyRound, Loader2, MapPin, Phone, RotateCcw, Search, Smartphone, User, UserRound, X, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import RefundTo from "@/components/admin/RefundTo";
import DisbursementModal from "../../disbursements/_components/DisbursementModal";
import css from "./move.module.css";

type SavedOffer = {
  id: number; title: string; roomCode: string | null; distanceKm?: string | null; guests: number; children: number; listTotal: string; ownerNet: string; status: string;
  owner: { name: string; phone: string }; ownerNote?: string | null; guestNote?: string | null; ownerRespondedAt?: string | null; guestRespondedAt?: string | null; ownerRecordedByName?: string | null; guestRecordedByName?: string | null;
};
type Case = {
  id: number; revision: number; status: string; active: boolean | null; reason: string; resolution?: string | null; paid: string; fromTitle: string; createdAt: string; closedAt?: string | null; openedByName?: string | null; startedBy?: "GUEST" | "OWNER" | "NOLSAF"; closedByName?: string | null;
  firstOwner?: { said: "CAN_HOST" | "CANNOT_HOST" | null; at: string | null; checkedByName: string | null; until: string | null; holds: string | null };
  offers: SavedOffer[]; unjustifiedCount: number; refusal?: { finding: string; reviewNote?: string | null } | null;
  settlement?: { paid: string; agreedTotal: string; listTotal: string; estimatedOwnerNet: string; compensation: string; recovery: string; reconciledAt?: string | null; reconciliationNote?: string | null } | null;
};
type Ride = { at: string; vehicle: string | null; from: string | null; driver: { name: string | null; phone: string | null } | null };
type Person = { name: string | null; phone: string | null };
type Booking = {
  reference: string; status: string; updatedAt: string; roomsQty?: number; property: { id: number; title: string }; relocationCases?: Case[]; rides?: Ride[];
  code?: { status: string } | null; invoices: { status: string }[]; nrmsReservation?: { adults: number; children: number } | null;
};
type Sent = { sent: boolean; inbox: boolean; needsReview: boolean; owners?: { oldOwner: boolean; newOwner: boolean } };
type Ask = "START" | "STOP" | "PASS" | "CHECKED" | { judge: Case } | { settle: Case };

const EAT = "Africa/Dar_es_Salaam";
const tzs = (value: unknown) => `TZS ${Math.round(Number(value) || 0).toLocaleString("en-US")}`;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const moment = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: EAT }).replace(",", "")} EAT`;
const problem = (cause: unknown) => {
  const said = (cause as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
  return typeof said === "string" ? said : "We could not tell if that was saved. Look at the booking again before you retry.";
};
const wantsCode = (cause: unknown) => Boolean((cause as { response?: { data?: { require2fa?: boolean } } })?.response?.data?.require2fa);
const FINDINGS: Record<string, string> = { REPORTED: "To be judged", JUSTIFIED: "The owner had good reason", UNJUSTIFIED: "The owner had no good reason", DISMISSED: "Not a refusal" };
const ANSWERS: Record<string, string> = { OWNER_DECLINED: "Owner said no", GUEST_DECLINED: "Guest said no", WITHDRAWN: "Not reached", CONFIRMED: "Guest moved here" };

function Note({ label, value, onChange, placeholder, busy }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; busy: boolean }) {
  return <label className={css.note}><span>{label}</span><textarea rows={3} required minLength={5} maxLength={500} disabled={busy} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /></label>;
}
/** Who gets what at this place. The amounts come from the server; the guest's refund is what is left over. */
function Money({ paid, listed, ownerNet }: { paid: number; listed: number; ownerNet: number }) {
  const refund = Math.max(0, paid - listed), keeps = Math.max(0, paid - refund - ownerNet);
  return (
    <p className={css.sum}><Banknote aria-hidden /><span><b>{tzs(paid)}</b> paid</span><span>New place <b>{tzs(listed)}</b></span>
      <span data-back={refund > 0 || undefined}>{refund > 0 ? <>Guest gets back <b>{tzs(refund)}</b></> : "Guest adds nothing"}</span>
      <span>New owner gets <b>{tzs(ownerNet)}</b></span><span>NoLSAF keeps <b>{tzs(keeps)}</b></span></p>
  );
}
/** An offer at the owner's full price is like any paid booking: that owner is not asked. */
const fullPrice = (offer?: SavedOffer) => Boolean(offer && offer.status !== "PENDING" && !offer.ownerRecordedByName && !offer.ownerNote);
/** Guests and owners can start a move from their own account. */
const STARTED: Record<string, string> = { GUEST: "Started by the guest", OWNER: "Started by the owner" };
const enough = (text: string) => text.trim().length >= 5;

/** What the owner being left says, in the first stop. */
const firstSays = (row: Case) => {
  const word = row.firstOwner;
  if (!word || row.status === "RELOCATED") return "";
  if (word.checkedByName) return `Checked by ${word.checkedByName}`;
  return word.said === "CANNOT_HOST" ? "Owner says they cannot host" : word.said === "CAN_HOST" ? "Owner says they can host" : "Owner has not answered";
};
/** Leaving, going to, owner, guest, moved. */
function Route({ row, place }: { row: Case; place?: { title: string; detail: string } }) {
  const offer = row.offers.find((one) => ["PENDING", "OWNER_ACCEPTED", "ACCEPTED", "CONFIRMED"].includes(one.status));
  const moved = row.status === "RELOCATED";
  const at = moved ? 5 : row.status === "READY" ? 4 : row.status === "AWAITING_GUEST" ? 3 : row.status === "AWAITING_OWNER" ? 2 : row.status === "REFUND_REQUIRED" ? -1 : 1;
  const stops: Array<{ Icon: LucideIcon; name: string; fact: string; detail: string }> = [
    { Icon: MapPin, name: "Leaving", fact: row.fromTitle, detail: firstSays(row) },
    { Icon: Hotel, name: "Going to", fact: place?.title ?? "Not chosen", detail: place?.detail ?? "" },
    { Icon: UserRound, name: "Owner", fact: fullPrice(offer) ? "Full price" : at > 2 ? "Said yes" : at === 2 ? "To be called" : "Not asked", detail: fullPrice(offer) ? "No need to ask" : offer?.ownerRespondedAt ? moment(offer.ownerRespondedAt) : "" },
    { Icon: User, name: "Guest", fact: at > 3 ? "Said yes" : at === 3 ? "To be called" : "Not asked", detail: offer?.guestRespondedAt ? moment(offer.guestRespondedAt) : "" },
    { Icon: KeyRound, name: "Move", fact: moved ? "Done" : at === 4 ? "Ready" : "Not yet", detail: moved && row.closedAt ? moment(row.closedAt) : "" },
  ];
  return (
    <ol className={css.route} aria-label="How far the move is">
      {stops.map(({ Icon, name, fact, detail }, n) => (
        <li key={name} data-state={n < at || n === 0 ? "done" : n === at ? "now" : "later"} aria-current={n === at ? "step" : undefined}>
          <i aria-hidden>{n > 1 && n < at ? <Check /> : <Icon />}</i>
          <span><small>{name}</small><b title={fact}>{fact}</b>{detail ? <small title={detail}>{detail}</small> : null}</span>
        </li>
      ))}
    </ol>
  );
}

const Call = ({ who, fallback }: { who: Person; fallback: string }) => (
  <div className={css.call}><i aria-hidden><Phone /></i><span><b>Call {who.name || fallback}</b>{who.phone ? <a href={`tel:${who.phone.replace(/[^\d+]/g, "")}`}>{who.phone}</a> : <span>No phone number saved</span>}</span></div>
);

export default function RelocateStay({ booking: b, guest, reload }: { booking: Booking; guest: Person; reload: () => Promise<void> }) {
  const cases = b.relocationCases ?? [], active = cases.find((row) => row.active), past = cases.filter((row) => !row.active);
  const offer = active?.offers.find((one) => ["PENDING", "OWNER_ACCEPTED", "ACCEPTED"].includes(one.status));
  const party = active?.status === "AWAITING_OWNER" ? "OWNER" : active?.status === "AWAITING_GUEST" ? "GUEST" : null;
  const canMove = ["CONFIRMED", "PENDING_CHECKIN", "NEW"].includes(b.status) && (!b.code || b.code.status === "ACTIVE") && b.invoices?.some((one) => ["PAID", "CUSTOMER_PAID"].includes(one.status));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<Sent>();
  const [ask, setAsk] = useState<Ask>();
  const [text, setText] = useState("");
  const [refused, setRefused] = useState(false);
  const [stop, setStop] = useState<"CLOSE" | "REFUND">("CLOSE");
  const [finding, setFinding] = useState("");
  const [reference, setReference] = useState("");
  /** The code the owner or the guest reads out, and where it was sent. */
  const [code, setCode] = useState("");
  const [codeAt, setCodeAt] = useState<{ offer: string; to: string }>();
  const [people, setPeople] = useState({ adults: String(b.nrmsReservation?.adults || 1), children: String(b.nrmsReservation?.children || 0) });
  /** The system looked and nothing fits. */
  const [nothing, setNothing] = useState(false);
  /** What waits for the finance code. */
  const waiting = useRef<{ input: Record<string, unknown>; row?: Case } | null>(null);

  const url = `/api/admin/bookings/${encodeURIComponent(b.reference)}/relocation`;
  const open = (next: Ask, way: "CLOSE" | "REFUND" = "CLOSE") => { setAsk(next); setText(""); setError(""); setRefused(false); setStop(way); setFinding(""); setReference(""); };

  const send = useCallback(async (input: Record<string, unknown>, row: Case | undefined) => {
    waiting.current = null; setBusy(true); setError("");
    try {
      const { data } = await apiClient.post(url, { ...input, ...(row ? { caseId: row.id, revision: row.revision } : {}) });
      setNothing(data?.found === false); setText(""); setCode(""); setAsk(undefined);
      setSent(input.action === "CONFIRM" ? data as Sent : undefined);
      await reload();
    } catch (cause) {
      // apiClient opens the finance code window by itself. The step goes on once the code is right.
      if (wantsCode(cause)) { waiting.current = { input, row }; setError("Enter your finance code to go on."); }
      else { setError(problem(cause)); await reload(); }
    } finally { setBusy(false); }
  }, [url, reload]);

  useEffect(() => {
    const go = () => { const next = waiting.current; if (next) void send(next.input, next.row); };
    window.addEventListener("finance-grant-granted", go);
    return () => window.removeEventListener("finance-grant-granted", go);
  }, [send]);

  if (!canMove && !cases.length) return null;

  const shown = offer ? { title: offer.title, detail: [offer.roomCode || "Whole place", offer.distanceKm != null ? `${Number(offer.distanceKm).toFixed(1)} km away` : ""].filter(Boolean).join(", ") } : undefined;
  const rides = active || past[0]?.status === "RELOCATED" ? b.rides ?? [] : [], leaving = active?.fromTitle ?? past[0]?.fromTitle ?? b.property.title;
  const Wait = busy ? <Loader2 className={css.spin} aria-hidden /> : null;
  const alert = error ? <p className={css.error} role="alert">{error}</p> : null;
  const answer = (accepted: boolean) => void send({ action: "RESPOND", offerId: offer?.id, party, accepted, ...(accepted ? { code } : {}), note: enough(text) ? text : "Agreed with the code from their phone" }, active);
  const asked = `${offer?.id}-${party}`, sentTo = codeAt?.offer === asked ? codeAt.to : "";
  /** Nothing on the booking changes, so the page stays as it is. */
  const sendCode = async () => {
    setBusy(true); setError("");
    try { const { data } = await apiClient.post(url, { action: "SEND_CODE", offerId: offer?.id, caseId: active?.id, revision: active?.revision }); setCode(""); setCodeAt({ offer: asked, to: data.sentTo }); }
    catch (cause) { setError(problem(cause)); }
    finally { setBusy(false); }
  };

  const popup = (title: string, submit: () => void, ready: boolean, button: string, children: ReactNode) => (
    <DisbursementModal area="Bookings" title={title} onClose={() => { waiting.current = null; setAsk(undefined); setError(""); }} locked={busy}
      footer={<div className={`${css.move} ${css.foot}`}><button type="submit" form="move-ask" className={css.go} disabled={busy || !ready}>{Wait}{button}</button></div>}>
      <form id="move-ask" className={`${css.move} ${css.ask}`} onSubmit={(e: FormEvent) => { e.preventDefault(); if (ready && !busy) submit(); }}>{children}{alert}</form>
    </DisbursementModal>
  );

  return (
    <section className={css.move} aria-label="Move the guest">
      <header className={css.head}>
        <i aria-hidden><ArrowRightLeft /></i>
        <div><h2>{active ? "Moving this guest" : "Move this guest"}</h2><p>{active ? <>{STARTED[active.startedBy ?? ""] ? <b>{STARTED[active.startedBy ?? ""]}. </b> : null}{active.reason}</> : canMove ? "When the owner cannot host them. Same dates, same payment." : "Earlier moves of this stay"}</p></div>
        {active ? <button type="button" className={css.plain} disabled={busy} onClick={() => open("STOP")}><X aria-hidden />Stop the move</button>
          : canMove ? <button type="button" className={past.length ? css.plain : css.go} disabled={busy} onClick={() => open("START")}>Find another place<ArrowRight aria-hidden /></button> : null}
      </header>

      {!ask ? alert : null}
      {sent ? (
        <ul className={css.told} role="status">
          <li><KeyRound aria-hidden />Old code closed</li>
          <li data-need={sent.needsReview || undefined}><Smartphone aria-hidden />{sent.sent ? "New code sent to the guest" : sent.needsReview ? "The new code did not reach the guest by SMS" : "New code is in the guest's My Bookings"}</li>
          {sent.owners ? <><li data-need={!sent.owners.oldOwner || undefined}><UserRound aria-hidden />{sent.owners.oldOwner ? "Old owner told" : "Old owner only told in the app, call them"}</li>
          <li data-need={!sent.owners.newOwner || undefined}><UserRound aria-hidden />{sent.owners.newOwner ? "New owner told" : "New owner only told in the app, call them"}</li></> : null}
        </ul>
      ) : null}
      {rides.map((ride) => (
        <p key={ride.at} className={css.ride}><Car aria-hidden /><span>The guest has a paid ride to {leaving} on {moment(ride.at)}. It does not move with the stay.{" "}
          {ride.driver ? <>Call the driver, {ride.driver.name || "name not saved"}{ride.driver.phone ? <> <a href={`tel:${ride.driver.phone.replace(/[^\d+]/g, "")}`}>{ride.driver.phone}</a></> : null}.</> : "No driver has it yet."}</span></p>
      ))}

      {active ? <>
        <Route row={active} place={shown} />
        {offer ? <Money paid={Number(active.paid)} listed={Number(offer.listTotal)} ownerNet={Number(offer.ownerNet)} /> : null}

        {active.firstOwner?.holds ? (
          <div className={css.now} data-need role="status">
            <p><b>{active.firstOwner.said === "CAN_HOST" ? `${active.fromTitle} says they can host the guest.` : `${active.fromTitle} was asked and has not answered.`}</b> {active.firstOwner.said === "CAN_HOST" ? "Nothing moves until another admin has checked with both of them." : active.startedBy === "GUEST" ? "The guest started this, so silence is not a yes. The guest can choose a place once the owner answers, or once an admin has checked." : `You can prepare the move now. It can go ahead ${active.firstOwner.until ? `after ${moment(active.firstOwner.until)}` : "later"}, or once another admin has checked with them.`}</p>
            <button type="button" className={css.warm} disabled={busy} onClick={() => open("CHECKED")}><BadgeCheck aria-hidden />I checked with them</button>
          </div>
        ) : null}

        {active.status === "INVESTIGATING" ? <div className={css.now}><p>The stay is still at {active.fromTitle}, and the code still works there.</p><button type="button" className={css.go} disabled={busy} onClick={() => void send({ action: "SEARCH" }, active)}>{Wait}Look for places nearby<ArrowRight aria-hidden /></button></div> : null}

        {active.status === "SEARCHING" ? (nothing ? (
          <div className={css.now} data-need role="status">
            <p><b>No place fits.</b> The system looked for the same kind of place, at about the same price, as far as the rules allow. Offer the guest a full refund.</p>
            <button type="button" className={css.go} disabled={busy} onClick={() => open("STOP", "REFUND")}>Go to refund<ArrowRight aria-hidden /></button>
          </div>
        ) : (
          <form className={css.pick} onSubmit={(e) => { e.preventDefault(); void send({ action: "PICK", guests: Number(people.adults) + Number(people.children), children: Number(people.children) }, active); }}>
            <p><b>The system picks the place.</b> Same kind and rating, a free room, the closest first, and never more for the guest to pay.</p>
            {(["adults", "children"] as const).map((who) => <label key={who}><span>{who === "adults" ? "Adults" : "Children"}</span><input type="number" required min={who === "adults" ? 1 : 0} max={250} value={people[who]} disabled={busy} onChange={(e) => setPeople({ ...people, [who]: e.target.value })} /></label>)}
            <button type="submit" className={css.go} disabled={busy}>{busy ? Wait : <Search aria-hidden />}{busy ? "Looking" : "Find a place"}</button>
          </form>
        )) : null}

        {offer && party ? (
          <div className={css.answer} key={`${offer.id}-${offer.status}`}>
            <div><Call who={party === "OWNER" ? offer.owner : guest} fallback={party === "OWNER" ? "the owner" : "the guest"} />
              <p>{party === "OWNER" ? <>Can they take {many(offer.guests, "guest")} in {offer.roomCode || "this place"} for <b>{tzs(offer.ownerNet)}</b>? That is a little under their price. NoLSAF covers the other half.</> : <>Do they agree to stay at {offer.title}? {Number(active.paid) > Number(offer.listTotal) ? <>They get <b>{tzs(Number(active.paid) - Number(offer.listTotal))}</b> back.</> : "They pay nothing more."}</>}</p></div>
            <div>
              <div className={css.code}>
                <label><span>Code from their phone</span><input inputMode="numeric" autoComplete="off" maxLength={6} placeholder="6 digits" value={code} disabled={busy} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></label>
                <button type="button" className={css.plain} disabled={busy} onClick={() => void sendCode()}><Smartphone aria-hidden />{sentTo ? "Send a new code" : "Send them a code"}</button>
                <p role="status">{sentTo ? <>Sent to <b>{sentTo}</b>. It ends in 5 minutes.</> : "They get the offer with a code. The code they read to you is their yes."}</p>
              </div>
              <Note label="What did they say?" value={text} onChange={setText} busy={busy} placeholder={party === "OWNER" ? "Needed for a no. For example: the room is not ready" : "Needed for a no. For example: too far from the airport"} />
              <div className={css.pair}><button type="button" className={css.no} disabled={busy || !enough(text)} onClick={() => answer(false)}><X aria-hidden />They said no</button><button type="button" className={css.go} disabled={busy || code.length !== 6} onClick={() => answer(true)}>{busy ? Wait : <Check aria-hidden />}They said yes</button></div></div>
          </div>
        ) : null}

        {active.status === "READY" && offer ? (
          <div className={css.ready}>
            <ul aria-label="What happens when you move the guest">
              <li><KeyRound aria-hidden />The old code stops working at {active.fromTitle}</li>
              <li><Smartphone aria-hidden />{guest.name || "The guest"} gets a new code by SMS and in My Bookings</li>
              <li><UserRound aria-hidden />Both owners are told in the app, by SMS and by email</li>
              <li><Banknote aria-hidden />{offer.owner.name || "The new owner"} is paid {tzs(offer.ownerNet)} after check-in</li>
              {Number(active.paid) > Number(offer.listTotal) ? <li><RotateCcw aria-hidden />Finance is asked to send {tzs(Number(active.paid) - Number(offer.listTotal))} back to the guest</li> : null}
            </ul>
            <button type="button" className={css.go} disabled={busy || Boolean(active.firstOwner?.holds)} onClick={() => void send({ action: "CONFIRM", offerId: offer.id }, active)}>{Wait}Move the guest now</button>
          </div>
        ) : null}

        {active.status === "REFUND_REQUIRED" ? <div className={css.now} data-need><p><b>A full refund waits for approval.</b> Another admin approves it, with a finance code. {active.resolution}</p><Link className={css.go} href="/admin/cancellations">Open cancellations<ArrowRight aria-hidden /></Link></div> : null}

        {offer ? (
          <footer className={css.quiet}>
            {offer.ownerNote ? <p><b>Owner:</b> {offer.ownerNote}{offer.ownerRecordedByName ? ` (written by ${offer.ownerRecordedByName})` : ""}</p> : null}
            {offer.guestNote ? <p><b>Guest:</b> {offer.guestNote}{offer.guestRecordedByName ? ` (written by ${offer.guestRecordedByName})` : ""}</p> : null}
            <button type="button" className={css.plain} disabled={busy} onClick={() => open("PASS")}><RotateCcw aria-hidden />Cannot reach them</button>
          </footer>
        ) : null}
      </> : null}

      {past.length ? (
        <ul className={css.past} aria-label="Earlier moves">
          {past.map((row) => {
            const to = row.offers.find((one) => one.status === "CONFIRMED"), s = row.settlement;
            return (
              <li key={row.id}>
                <details>
                  <summary><b>{to ? <>{row.fromTitle}<ArrowRight aria-label="to" />{to.title}</> : `Stayed at ${row.fromTitle}`}</b><span>{row.closedAt ? moment(row.closedAt) : moment(row.createdAt)}{row.closedByName ? `, ${row.closedByName}` : ""}</span></summary>
                  <div>
                    <p><b>Why:</b> {row.reason}{row.openedByName ? ` (${row.openedByName}, ${moment(row.createdAt)})` : ""}</p>
                    {row.resolution ? <p><b>How it ended:</b> {row.resolution}</p> : null}
                    {row.offers.map((one) => <p key={one.id}><b>{one.title}:</b> {ANSWERS[one.status] ?? "No answer"}{one.ownerNote ? `. Owner: ${one.ownerNote}` : ""}{one.guestNote ? `. Guest: ${one.guestNote}` : ""}</p>)}
                    {row.refusal && row.refusal.finding !== "REPORTED" ? <p><b>Refusal:</b> {FINDINGS[row.refusal.finding]}. {row.refusal.reviewNote}</p> : null}
                    {s && to ? <p><b>Money:</b> {to.title} is paid {tzs(s.estimatedOwnerNet)}.{Number(s.paid) > Number(s.agreedTotal) ? ` ${tzs(Number(s.paid) - Number(s.agreedTotal))} ${s.reconciledAt ? "was sent back to the guest." : "must go back to the guest."}` : ""}{Number(s.compensation) ? ` NoLSAF covered ${tzs(s.compensation)}.` : ""}{Number(s.recovery) ? ` The first owner owes ${tzs(s.recovery)}.` : ""} {s.reconciliationNote}</p> : null}
                  </div>
                </details>
                {row.refusal?.finding === "REPORTED" ? <button type="button" className={css.warm} onClick={() => open({ judge: row })}>Judge the refusal</button> : null}
                {s && !s.reconciledAt && row.refusal?.finding !== "REPORTED" ? <button type="button" className={css.warm} onClick={() => open({ settle: row })}>{Number(s.paid) > Number(s.agreedTotal) ? `Refund ${tzs(Number(s.paid) - Number(s.agreedTotal))}` : "Close the accounts"}</button> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {ask === "START" ? popup("Why must the guest move?", () => void send({ action: "OPEN", reason: text, refusal: refused, version: b.updatedAt }, undefined), enough(text), "Start the move", <>
        <Note label="What happened?" value={text} onChange={setText} busy={busy} placeholder="For example: the owner called, the room was double booked" />
        <label className={css.tick}><input type="checkbox" checked={refused} disabled={busy} onChange={(e) => setRefused(e.target.checked)} /><span><b>The owner refused this guest</b>It is kept on the owner&apos;s record until someone judges it.</span></label>
        <p>{b.property.title} is asked at once if this is true. The guest is not told yet, and the booking stays as it is.</p>
      </>) : null}

      {ask === "STOP" && active ? popup("Stop the move", () => void send({ action: stop, note: text, ...(stop === "REFUND" ? { guests: Number(people.adults) + Number(people.children), children: Number(people.children) } : {}) }, active), enough(text), stop === "CLOSE" ? "Keep the guest there" : "Send to refund", <>
        <div className={css.ways}>
          <label data-on={stop === "CLOSE" || undefined}><input type="radio" name="stop" checked={stop === "CLOSE"} onChange={() => setStop("CLOSE")} /><span><b>Keep the guest at {active.fromTitle}</b>The booking and the code stay as they are.</span></label>
          {active.status !== "REFUND_REQUIRED" ? <label data-on={stop === "REFUND" || undefined}><input type="radio" name="stop" checked={stop === "REFUND"} onChange={() => setStop("REFUND")} /><span><b>Give all the money back</b>Only when no place fits or the guest said no to three. Another admin approves it in Cancellations.</span></label> : null}
        </div>
        <Note label="Why?" value={text} onChange={setText} busy={busy} placeholder="For example: the owner found a room after all" />
        {offer && !fullPrice(offer) ? <p>{offer.owner.name || "The other owner"} is told that the guest is not coming.</p> : null}
      </>) : null}

      {ask === "CHECKED" && active ? popup("Check with the first owner", () => void send({ action: "VOUCH", note: text }, active), enough(text), "I checked, the guest must move", <>
        <p>Call {active.fromTitle} and the guest yourself. When there is another admin, the one who started this move cannot do this step.</p>
        <Note label="What did they tell you?" value={text} onChange={setText} busy={busy} placeholder="For example: the guest is at the gate and was turned away" />
      </>) : null}

      {ask === "PASS" && offer ? popup("Cannot reach them", () => void send({ action: "WITHDRAW", offerId: offer.id, note: text }, active), enough(text), "Let the system pick again", <>
        <p>{offer.title} is taken off this move and will not be offered again. You can do this twice for one booking.</p>
        <Note label="What happened?" value={text} onChange={setText} busy={busy} placeholder="For example: called three times, no answer" />
      </>) : null}

      {typeof ask === "object" && "judge" in ask ? popup("Judge the refusal", () => void send({ action: "REVIEW", finding, note: text }, ask.judge), Boolean(finding) && enough(text), "Save for good", <>
        <p><b>Reported:</b> {ask.judge.reason}</p>
        <p>{ask.judge.unjustifiedCount ? `This owner already refused ${many(ask.judge.unjustifiedCount, "guest")} with no good reason.` : "This owner has no bad refusals so far."}</p>
        <div className={css.ways}>{["JUSTIFIED", "UNJUSTIFIED", "DISMISSED"].map((key) => <label key={key} data-on={finding === key || undefined}><input type="radio" name="finding" checked={finding === key} onChange={() => setFinding(key)} /><span><b>{FINDINGS[key]}</b></span></label>)}</div>
        <Note label="What shows this?" value={text} onChange={setText} busy={busy} placeholder="What you checked and what you found" />
      </>) : null}

      {typeof ask === "object" && "settle" in ask && ask.settle.settlement ? (() => {
        const s = ask.settle.settlement, refund = Number(s.paid) - Number(s.agreedTotal), covered = Number(s.listTotal) > Number(s.paid);
        return popup(refund > 0 ? "Refund the difference" : "Close the accounts", () => void send({ action: "RECONCILE", reference, note: text }, ask.settle), enough(text) && (refund <= 0 || reference.trim().length >= 4), refund > 0 ? "The refund is sent" : "Close the accounts", <>
          {refund > 0 ? <>
            <p className={css.big}><small>Send back to {guest.name || "the guest"}</small><b>{tzs(refund)}</b></p>
            <RefundTo url={`${url}/refund-to`} />
            <p>Send it there first, then write the payment reference here. Saving this sends no money, and it tells the guest.</p>
            <label className={css.note}><span>Payment reference</span><input type="text" required minLength={4} maxLength={120} autoComplete="off" value={reference} disabled={busy} onChange={(e) => setReference(e.target.value)} /></label>
          </> : <p>{covered ? `The new place cost more, so NoLSAF covered half the gap.${ask.settle.refusal?.finding === "UNJUSTIFIED" ? " The first owner had no good reason, so the whole gap is written down as owed by them." : ""}` : "The new place cost the same. Nobody owes anything."}</p>}
          <Note label="Note" value={text} onChange={setText} busy={busy} placeholder="What you checked" />
        </>);
      })() : null}
    </section>
  );
}
