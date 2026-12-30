"use client";

// Moving a paid guest to another place. One line shows how far the move is; under it
// is the one thing to do now. Nothing about the booking changes before the last step.

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowRightLeft, Banknote, Car, Check, Hotel, KeyRound, Loader2, MapPin, Phone, RotateCcw, Search, Smartphone, User, UserRound, X, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import DisbursementModal from "../../disbursements/_components/DisbursementModal";
import ReplacementRooms, { type Option } from "./ReplacementRooms";
import css from "./move.module.css";

type SavedOffer = {
  id: number; title: string; roomCode: string | null; distanceKm?: string | null; guests: number; children: number; listTotal: string; ownerNet: string; status: string;
  owner: { name: string; phone: string }; ownerNote?: string | null; guestNote?: string | null; ownerRespondedAt?: string | null; guestRespondedAt?: string | null; ownerRecordedByName?: string | null; guestRecordedByName?: string | null;
};
type Case = {
  id: number; revision: number; status: string; active: boolean | null; reason: string; resolution?: string | null; paid: string; fromTitle: string; createdAt: string; closedAt?: string | null; openedByName?: string | null; closedByName?: string | null;
  offers: SavedOffer[]; unjustifiedCount: number; refusal?: { finding: string; reviewNote?: string | null } | null;
  settlement?: { compensation: string; recovery: string; reconciledAt?: string | null; reconciliationNote?: string | null } | null;
};
type Ride = { at: string; vehicle: string | null; from: string | null; driver: { name: string | null; phone: string | null } | null };
type Person = { name: string | null; phone: string | null };
type Booking = {
  reference: string; status: string; updatedAt: string; roomsQty?: number; property: { id: number; title: string }; relocationCases?: Case[]; rides?: Ride[];
  code?: { status: string } | null; invoices: { status: string }[]; nrmsReservation?: { adults: number; children: number } | null;
};
type Results = { options: Option[]; more: boolean; paid: number; rooms: number; fromId: number; version: string };
type Sent = { sent: boolean; inbox: boolean; needsReview: boolean; owners?: { oldOwner: boolean; newOwner: boolean } };
type Ask = "START" | "STOP" | { judge: Case } | { settle: Case };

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
const ANSWERS: Record<string, string> = { OWNER_DECLINED: "Owner said no", GUEST_DECLINED: "Guest said no", WITHDRAWN: "Taken back", CONFIRMED: "Guest moved here" };

function Note({ label, value, onChange, placeholder, busy }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; busy: boolean }) {
  return <label className={css.note}><span>{label}</span><textarea rows={3} required minLength={5} maxLength={500} disabled={busy} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /></label>;
}
const enough = (text: string) => text.trim().length >= 5;

/** Leaving, going to, owner, guest, moved. */
function Route({ row, place }: { row: Case; place?: { title: string; detail: string } }) {
  const offer = row.offers.find((one) => ["PENDING", "OWNER_ACCEPTED", "ACCEPTED", "CONFIRMED"].includes(one.status));
  const moved = row.status === "RELOCATED";
  const at = moved ? 5 : row.status === "READY" ? 4 : row.status === "AWAITING_GUEST" ? 3 : row.status === "AWAITING_OWNER" ? 2 : row.status === "REFUND_REQUIRED" ? -1 : 1;
  const stops: Array<{ Icon: LucideIcon; name: string; fact: string; detail: string }> = [
    { Icon: MapPin, name: "Leaving", fact: row.fromTitle, detail: "" },
    { Icon: Hotel, name: "Going to", fact: place?.title ?? "Not chosen", detail: place?.detail ?? "" },
    { Icon: UserRound, name: "Owner", fact: at > 2 ? "Said yes" : at === 2 ? "To be called" : "Not asked", detail: offer?.ownerRespondedAt ? moment(offer.ownerRespondedAt) : "" },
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
  const [money, setMoney] = useState({ compensation: "0", recovery: "0" });
  const [query, setQuery] = useState({ q: "", radius: "10", adults: String(b.nrmsReservation?.adults || 1), children: String(b.nrmsReservation?.children || 0) });
  const [page, setPage] = useState(0);
  const [results, setResults] = useState<Results>();
  const [choice, choose] = useState<Option>();
  const chosen = useRef<HTMLDivElement>(null);
  /** What waits for the finance code. */
  const waiting = useRef<{ input: Record<string, unknown>; row?: Case } | null>(null);

  const url = `/api/admin/bookings/${encodeURIComponent(b.reference)}/relocation`;
  const params = { q: query.q, radius: Number(query.radius), guests: Number(query.adults) + Number(query.children), children: Number(query.children) };

  const open = (next: Ask) => { setAsk(next); setText(""); setError(""); setRefused(false); setStop("CLOSE"); setFinding(""); setMoney({ compensation: "0", recovery: "0" }); };
  const pick = (room?: Option) => {
    choose(room);
    if (room) requestAnimationFrame(() => { chosen.current?.focus({ preventScroll: true }); chosen.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); });
  };
  const forget = () => { setResults(undefined); choose(undefined); setError(""); };

  async function search(next: number) {
    forget(); setBusy(true);
    try {
      const { data } = await apiClient.get<Results>(url, { params: { ...params, page: next } });
      if (data.fromId !== b.property.id || data.version !== b.updatedAt) { await reload(); setError("The booking just changed. Look at it again, then search once more."); return; }
      setResults(data); setPage(next);
    } catch (cause) { setError(problem(cause)); } finally { setBusy(false); }
  }

  const send = useCallback(async (input: Record<string, unknown>, row: Case | undefined) => {
    waiting.current = null; setBusy(true); setError("");
    try {
      const { data } = await apiClient.post(url, { ...input, ...(row ? { caseId: row.id, revision: row.revision } : {}) });
      setResults(undefined); choose(undefined); setText(""); setAsk(undefined);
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

  const place = choice ?? offer, km = choice ? choice.km : offer?.distanceKm;
  const shown = place ? { title: place.title, detail: [place.roomCode || (choice ? choice.room : "Whole place"), km != null ? `${Number(km).toFixed(1)} km away` : ""].filter(Boolean).join(", ") } : undefined;
  const rides = active || past[0]?.status === "RELOCATED" ? b.rides ?? [] : [], leaving = active?.fromTitle ?? past[0]?.fromTitle ?? b.property.title;
  const Wait = busy ? <Loader2 className={css.spin} aria-hidden /> : null;
  const alert = error ? <p className={css.error} role="alert">{error}</p> : null;
  const answer = (accepted: boolean) => void send({ action: "RESPOND", offerId: offer?.id, party, accepted, note: text }, active);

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
        <div><h2>{active ? "Moving this guest" : "Move this guest"}</h2><p>{active ? active.reason : canMove ? "When the owner cannot host them. Same dates, same payment." : "Earlier moves of this stay"}</p></div>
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
        {place ? <p className={css.sum}><Banknote aria-hidden /><span><b>{tzs(active.paid)}</b> already paid, the guest adds nothing</span><span>New place lists <b>{Number(place.listTotal) ? tzs(place.listTotal) : "no price"}</b></span><span>Its owner gets about <b>{tzs(place.ownerNet)}</b></span></p> : null}

        {active.status === "INVESTIGATING" ? <div className={css.now}><p>The stay is still at {active.fromTitle}, and the code still works there.</p><button type="button" className={css.go} disabled={busy} onClick={() => void send({ action: "SEARCH" }, active)}>{Wait}Look for places nearby<ArrowRight aria-hidden /></button></div> : null}

        {active.status === "SEARCHING" ? <>
          <form className={css.search} onSubmit={(e) => { e.preventDefault(); void search(0); }} onChange={forget}>
            <label><span>Place name</span><input type="search" maxLength={100} placeholder="Any place nearby" value={query.q} disabled={busy} onChange={(e) => setQuery({ ...query, q: e.target.value })} /></label>
            <label><span>Within</span><select value={query.radius} disabled={busy} onChange={(e) => setQuery({ ...query, radius: e.target.value })}>{[1, 5, 10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} km</option>)}</select></label>
            {(["adults", "children"] as const).map((who) => <label key={who}><span>{who === "adults" ? "Adults" : "Children"}</span><input type="number" required min={who === "adults" ? 1 : 0} max={250} value={query[who]} disabled={busy} onChange={(e) => setQuery({ ...query, [who]: e.target.value })} /></label>)}
            <button type="submit" className={css.go} disabled={busy}>{busy ? Wait : <Search aria-hidden />}Find places</button>
          </form>
          {results ? <div className={css.rooms}><ReplacementRooms url={url} params={params} version={results.version} options={results.options} paid={results.paid} required={results.rooms} busy={busy} choice={choice} choose={pick} page={page} more={results.more} search={search} /></div> : null}
          {choice ? (
            <div ref={chosen} tabIndex={-1} className={css.now}>
              <p><b>{choice.title}</b>, {choice.roomCode || choice.room}, for {many(params.guests, "guest")}. The owner gets a note in the app, then you call for the answer. The room is not held until the move.</p>
              <button type="button" className={css.go} disabled={busy} onClick={() => void send({ action: "OFFER", propertyId: choice.propertyId, ownerId: choice.ownerId, roomCode: choice.roomCode, guests: params.guests, children: params.children, radius: params.radius, listTotal: choice.listTotal, ownerNet: choice.ownerNet }, active)}>{Wait}Ask {choice.owner.name || "the owner"}<ArrowRight aria-hidden /></button>
            </div>
          ) : null}
        </> : null}

        {offer && party ? (
          <div className={css.answer} key={`${offer.id}-${offer.status}`}>
            <div><Call who={party === "OWNER" ? offer.owner : guest} fallback={party === "OWNER" ? "the owner" : "the guest"} />
              <p>{party === "OWNER" ? <>Can they take {many(offer.guests, "guest")} in {offer.roomCode || "this place"} for the money already paid?</> : <>Do they agree to stay at {offer.title}? They pay nothing more.</>}</p></div>
            <div><Note label="What did they say?" value={text} onChange={setText} busy={busy} placeholder={party === "OWNER" ? "For example: agreed on the phone at 14:20, room is ready from noon" : "For example: agreed on the phone at 14:40, asked for a late check-in"} />
              <div className={css.pair}><button type="button" className={css.no} disabled={busy || !enough(text)} onClick={() => answer(false)}><X aria-hidden />They said no</button><button type="button" className={css.go} disabled={busy || !enough(text)} onClick={() => answer(true)}>{busy ? Wait : <Check aria-hidden />}They said yes</button></div></div>
          </div>
        ) : null}

        {active.status === "READY" && offer ? (
          <div className={css.ready}>
            <ul aria-label="What happens when you move the guest">
              <li><KeyRound aria-hidden />The old code stops working at {active.fromTitle}</li>
              <li><Smartphone aria-hidden />{guest.name || "The guest"} gets a new code by SMS and in My Bookings</li>
              <li><UserRound aria-hidden />Both owners are told in the app, by SMS and by email</li>
              <li><Banknote aria-hidden />The payout goes to {offer.owner.name || "the new owner"} after check-in</li>
            </ul>
            <button type="button" className={css.go} disabled={busy} onClick={() => void send({ action: "CONFIRM", offerId: offer.id }, active)}>{Wait}Move the guest now</button>
          </div>
        ) : null}

        {active.status === "REFUND_REQUIRED" ? <div className={css.now} data-need><p><b>A refund has to be decided.</b> {active.resolution}</p><Link className={css.go} href="/admin/cancellations">Open cancellations<ArrowRight aria-hidden /></Link></div> : null}

        {offer ? (
          <footer className={css.quiet}>
            {offer.ownerNote ? <p><b>Owner:</b> {offer.ownerNote}{offer.ownerRecordedByName ? ` (written by ${offer.ownerRecordedByName})` : ""}</p> : null}
            {offer.guestNote ? <p><b>Guest:</b> {offer.guestNote}{offer.guestRecordedByName ? ` (written by ${offer.guestRecordedByName})` : ""}</p> : null}
            <button type="button" className={css.plain} disabled={busy} onClick={() => void send({ action: "WITHDRAW", offerId: offer.id }, active)}><RotateCcw aria-hidden />Choose another place</button>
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
                    {s?.reconciledAt ? <p><b>Accounts:</b> {tzs(s.compensation)} given to the guest, {tzs(s.recovery)} taken back from the owner. {s.reconciliationNote}</p> : null}
                  </div>
                </details>
                {row.refusal?.finding === "REPORTED" ? <button type="button" className={css.warm} onClick={() => open({ judge: row })}>Judge the refusal</button> : null}
                {s && !s.reconciledAt ? <button type="button" className={css.warm} onClick={() => open({ settle: row })}>Close the accounts</button> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {ask === "START" ? popup("Why must the guest move?", () => void send({ action: "OPEN", reason: text, refusal: refused, version: b.updatedAt }, undefined), enough(text), "Start the move", <>
        <Note label="What happened?" value={text} onChange={setText} busy={busy} placeholder="For example: the owner called, the room was double booked" />
        <label className={css.tick}><input type="checkbox" checked={refused} disabled={busy} onChange={(e) => setRefused(e.target.checked)} /><span><b>The owner refused this guest</b>It is kept on the owner&apos;s record until someone judges it.</span></label>
        <p>Nobody is told yet, and the booking stays as it is.</p>
      </>) : null}

      {ask === "STOP" && active ? popup("Stop the move", () => void send({ action: stop, note: text }, active), enough(text), stop === "CLOSE" ? "Keep the guest there" : "Send to refund", <>
        <div className={css.ways}>
          <label data-on={stop === "CLOSE" || undefined}><input type="radio" name="stop" checked={stop === "CLOSE"} onChange={() => setStop("CLOSE")} /><span><b>Keep the guest at {active.fromTitle}</b>The booking and the code stay as they are.</span></label>
          {active.status !== "REFUND_REQUIRED" ? <label data-on={stop === "REFUND" || undefined}><input type="radio" name="stop" checked={stop === "REFUND"} onChange={() => setStop("REFUND")} /><span><b>Give the money back</b>The guest is told that we are looking at a refund. You make the refund in Cancellations.</span></label> : null}
        </div>
        <Note label="Why?" value={text} onChange={setText} busy={busy} placeholder="For example: the owner found a room after all" />
        {offer ? <p>{offer.owner.name || "The other owner"} is told that the guest is not coming.</p> : null}
      </>) : null}

      {typeof ask === "object" && "judge" in ask ? popup("Judge the refusal", () => void send({ action: "REVIEW", finding, note: text }, ask.judge), Boolean(finding) && enough(text), "Save for good", <>
        <p><b>Reported:</b> {ask.judge.reason}</p>
        <p>{ask.judge.unjustifiedCount ? `This owner already refused ${many(ask.judge.unjustifiedCount, "guest")} with no good reason.` : "This owner has no bad refusals so far."}</p>
        <div className={css.ways}>{["JUSTIFIED", "UNJUSTIFIED", "DISMISSED"].map((key) => <label key={key} data-on={finding === key || undefined}><input type="radio" name="finding" checked={finding === key} onChange={() => setFinding(key)} /><span><b>{FINDINGS[key]}</b></span></label>)}</div>
        <Note label="What shows this?" value={text} onChange={setText} busy={busy} placeholder="What you checked and what you found" />
      </>) : null}

      {typeof ask === "object" && "settle" in ask ? popup("Close the accounts", () => void send({ action: "RECONCILE", compensation: Number(money.compensation), recovery: Number(money.recovery), note: text }, ask.settle), enough(text), "Close the accounts", <>
        <p>Write down money that has already moved. Saving this sends nothing.</p>
        <div className={css.two}>
          <label><span>Given to the guest, TZS</span><input type="number" required min="0" step="0.01" value={money.compensation} disabled={busy} onChange={(e) => setMoney({ ...money, compensation: e.target.value })} /></label>
          <label><span>Taken back from the owner, TZS</span><input type="number" required min="0" step="0.01" value={money.recovery} disabled={busy} onChange={(e) => setMoney({ ...money, recovery: e.target.value })} /></label>
        </div>
        <Note label="Reference" value={text} onChange={setText} busy={busy} placeholder="Payment reference, or why both are zero" />
      </>) : null}
    </section>
  );
}
