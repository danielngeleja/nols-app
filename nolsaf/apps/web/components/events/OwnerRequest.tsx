"use client";

import type { ReactNode } from "react";
import { CalendarCheck2, CheckCircle2, ChevronDown, CircleSlash2, CreditCard, Handshake, Inbox, Send, ShieldCheck } from "lucide-react";
import { StepLine, type Step } from "@/components/account-security/parts";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import type { RequestRow } from "./EventRequestDesk";
import { ALLOWED, endLabel, EVENT_TYPES, tsh } from "./eventHireTypes";
import { requestDeadline } from "./eventRequestTiming";
import css from "./hired-events.module.css";

export type OwnerStop = "answer" | "check" | "pay" | "booked" | "closed";
export const OWNER_STOPS: { key: OwnerStop; label: string; title: string; Icon: typeof Inbox }[] = [
  { key: "answer", label: "For you to answer", title: "Can you host these?", Icon: Inbox },
  { key: "check", label: "Being checked", title: "NoLSAF is checking these", Icon: Handshake },
  { key: "pay", label: "Client pays", title: "Waiting for the client to pay", Icon: CreditCard },
  { key: "booked", label: "Booked", title: "Booked and paid", Icon: CalendarCheck2 },
  { key: "closed", label: "Closed", title: "Closed requests", Icon: CircleSlash2 },
];

/** A partner's phone call still needs the owner's own yes. */
export const ownerMustAnswer = (row: RequestRow) => row.status === "WAITING_OWNER" || (row.status === "OWNER_CONFIRMED" && row.confirmationVia === "PARTNER_CALL");
/** An answer that came too late counts as closed, even before the server has marked it. */
const ranOut = (row: RequestRow, now: number) => ["WAITING_OWNER", "OWNER_CONFIRMED", "READY_TO_PAY"].includes(row.status) && (requestDeadline(row)?.at ?? Infinity) <= now;

export function ownerStop(row: RequestRow, now: number): OwnerStop {
  if (ranOut(row, now) || ["DECLINED", "CANCELLED", "EXPIRED"].includes(row.status)) return "closed";
  if (row.status === "BOOKED") return "booked";
  if (ownerMustAnswer(row)) return "answer";
  return row.status === "OWNER_CONFIRMED" ? "check" : "pay";
}

const EAT = "Africa/Dar_es_Salaam";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: EAT, day: "numeric", month: "short", year: "numeric" });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: EAT, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const part = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-GB", { timeZone: EAT, ...options });
type Slot = { startsAt: string; endsAt: string };
export const hours = (row: Slot) => day(row.startsAt) === day(row.endsAt) ? `${clock(row.startsAt)} to ${clock(row.endsAt)} EAT` : `${clock(row.startsAt)} to ${day(row.endsAt)}, ${clock(row.endsAt)} EAT`;
export const slotOf = (row: Slot) => `${day(row.startsAt)}, ${hours(row)}`;
export const briefOf = (row: { eventType: string; people: number }) => `${EVENT_TYPES.find((event) => event.key === row.eventType)?.label ?? "Event"} for ${row.people} ${row.people === 1 ? "guest" : "guests"}`;

function standing(row: RequestRow, now: number) {
  if (ranOut(row, now)) return "Time ran out";
  if (ownerMustAnswer(row)) return row.confirmationVia === "PARTNER_CALL" ? "Confirm what you told the sales partner" : "Waiting for your answer";
  if (row.status === "OWNER_CONFIRMED") return row.partnerAssigned ? "You said yes, a sales partner is checking" : "You said yes, NoLSAF is checking";
  return ({ READY_TO_PAY: "The time is held, the client can pay", PAYMENT_PENDING: "The client is paying", PAYMENT_REVIEW: "NoLSAF is checking the payment", BOOKED: "Booked and paid", DECLINED: "You declined it", CANCELLED: "Cancelled", EXPIRED: "Time ran out" } as Record<string, string>)[row.status] ?? "";
}

/** The day an event starts, as a tile. */
export const DateTile = ({ iso, stop }: { iso: string; stop?: string }) => <time className={css.date} dateTime={iso} data-stop={stop}><b>{part(iso, { day: "numeric" })}</b><span>{part(iso, { month: "short" })}</span></time>;

/** One request as a line of the list; what it opens hangs under it. */
export function OwnerRequestRow({ row, now, open, opening, busy, onToggle, children }: {
  row: RequestRow; now: number; open: boolean; opening: boolean; busy: boolean; onToggle: () => void; children?: ReactNode;
}) {
  const stop = ownerStop(row, now);
  return (
    <li className={css.request} data-open={open || undefined}>
      <div className={css.line}>
        <DateTile iso={row.startsAt} stop={stop} />
        <div className={css.what}><h3>{row.propertyTitle || "Event venue"}</h3><p>{briefOf(row)}</p></div>
        <div className={css.when}><b data-stop={stop}>{standing(row, now)}</b><p>{hours(row)}</p></div>
        <div className={css.much}><b>{tsh(row.quote.ownerReceives)}</b><span>{stop === "closed" ? "would have been yours" : "you receive"}</span></div>
        <button type="button" className={stop === "answer" && !open ? pay.go : pay.ghost} disabled={busy} aria-expanded={open} aria-label={`${open ? "Close" : stop === "answer" ? "Answer" : "Open"} the request for ${row.propertyTitle || "your venue"}, ${slotOf(row)}`} onClick={onToggle}>
          {opening ? "Opening" : open ? "Close" : stop === "answer" ? "Answer" : "Open"}<ChevronDown aria-hidden />
        </button>
      </div>
      {children}
    </li>
  );
}

/** The road of one request, the owner's question, and the money. */
export function OwnerRequestBody({ row, now, question, hold }: { row: RequestRow; now: number; question?: ReactNode; hold?: ReactNode }) {
  const { terms, quote } = row, stop = ownerStop(row, now), at = ["answer", "check", "pay", "booked"].indexOf(stop);
  const step = (index: number, name: string, text: string, Icon: Step["Icon"]): Step => ({ name, text, Icon, done: at > index || stop === "booked", held: stop === "answer" && index === 0, strong: at === index && stop !== "answer", later: at < index });
  const steps: Step[] = stop === "closed"
    ? [{ name: "Asked", text: "By the client", Icon: Send, done: true }, { name: "Closed", text: standing(row, now), Icon: CircleSlash2, later: true }]
    : [
      { name: "Asked", text: "By the client", Icon: Send, done: true },
      step(0, "You answer", at > 0 ? "You said yes" : "Yes or no", Inbox),
      ...(row.assisted ? [step(1, "Checked", row.partnerAssigned || row.partnerApprovedAt ? "By the sales partner" : "By NoLSAF", Handshake)] : []),
      step(2, "Client pays", at > 2 ? "Paid" : "By card", CreditCard),
      step(3, "Booked", "The day is yours", CheckCircle2),
    ];
  const allowed = terms ? ALLOWED.filter((rule) => terms.allowed[rule.key]) : [];
  return (
    <>
      <StepLine label="Where this request stands" steps={steps} />
      <div className={css.halves}>
        <div>
          {question || <p className={css.said}>{standing(row, now)}.</p>}
          {hold}
          {terms ? (
            <details className={css.fold}>
              <summary><ShieldCheck aria-hidden />Your venue rules<ChevronDown aria-hidden /></summary>
              {terms.description ? <p>{terms.description}</p> : null}
              <dl>
                {terms.earliestStart && terms.latestEnd ? <div><dt>Event hours</dt><dd>{terms.earliestStart} to {endLabel(terms.earliestStart, terms.latestEnd)} EAT</dd></div> : null}
                {terms.noiseCutoff ? <div><dt>Music stops</dt><dd>{terms.noiseCutoff} EAT</dd></div> : null}
                <div><dt>Allowed</dt><dd>{allowed.length ? allowed.map((rule) => rule.label).join(", ") : "Only what the approved rules say"}</dd></div>
              </dl>
            </details>
          ) : null}
        </div>
        <dl className={css.money} aria-label="The money">
          <div><dt>Venue hire</dt><dd>{tsh(quote.total - quote.deposit - quote.cleaningFee)}</dd></div>
          {quote.cleaningFee > 0 ? <div><dt>Cleaning</dt><dd>{tsh(quote.cleaningFee)}</dd></div> : null}
          {quote.deposit > 0 ? <div><dt>Deposit, held by NoLSAF</dt><dd>{tsh(quote.deposit)}</dd></div> : null}
          <div data-line><dt>The client pays</dt><dd>{tsh(quote.total)}</dd></div>
          <div data-yours><dt>You receive</dt><dd>{tsh(quote.ownerReceives)}</dd></div>
        </dl>
      </div>
    </>
  );
}
