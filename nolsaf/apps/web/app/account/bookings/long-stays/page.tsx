"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, FileSignature, Home, CalendarCheck, Hourglass, IdCard, KeyRound, MessageCircleQuestion, Search, Wallet, Waypoints, Archive, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { dayLabel, LABEL, money, nextStep, type Item } from "@/components/longStay/TenancyList";
import BookingTypeNav from "@/components/longStay/BookingTypeNav";
import AccountCard, { CardLead, Fold, Go } from "@/components/account/AccountCard";
import { dayOf, leftOf } from "@/components/account/travel";
import { StepLine } from "@/components/account-security/parts";
import MoneyLine, { type Stop } from "@/components/owner-payouts/MoneyLine";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import card from "@/components/account/account-card.module.css";
import shared from "@/components/account/account.module.css";
import css from "../bookings.module.css";

type Enquiry = {
  ref: string;
  kind: "QUESTION" | "VISIT";
  text: string;
  status: "OPEN" | "ANSWERED" | "CLOSED";
  answer: string | null;
  visitAt: string | null;
  createdAt: string;
  home: { title: string | null; key: string | null } | null;
};
type Identity = { status: "NONE" | "PENDING" | "APPROVED" | "REJECTED"; expiring: boolean; barred: boolean };

type Key = "waiting" | "sign" | "moving" | "living" | "past";
const AT: Record<string, Key> = { OFFERED: "waiting", ACCEPTED: "sign", AWAITING_PAYMENT: "sign", RESERVED: "moving", MOVE_IN: "moving", ENDED: "past", CANCELLED: "past" };
const stopOf = (item: Item): Key => AT[item.status] ?? "living";
const STOPS: Array<{ key: Key; label: string; title: string; Icon: LucideIcon }> = [
  { key: "waiting", label: "With landlord", title: "Waiting for the landlord", Icon: Hourglass },
  { key: "sign", label: "Sign and pay", title: "Sign and pay the first month", Icon: FileSignature },
  { key: "moving", label: "Moving in", title: "Moving in", Icon: KeyRound },
  { key: "living", label: "Living there", title: "Living there", Icon: Home },
  { key: "past", label: "Past", title: "Ended and closed", Icon: Archive },
];
/** How far along its road a stay is: asked, signed, paid, moved in, living there. */
const REACHED: Record<string, number> = { OFFERED: 0, ACCEPTED: 1, AWAITING_PAYMENT: 2, RESERVED: 3, MOVE_IN: 3 };

const eat = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT`;
const hrefOf = (item: Item) => `/account/bookings/long-stays/${encodeURIComponent(item.ref)}`;
const nameOf = (item: Item) => item.homeTitle || "Long stay";
const soon = (iso: string | null) => (iso ? Date.parse(iso) : Infinity);

export default function AccountLongStaysPage() {
  const [stays, setStays] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [identity, setIdentity] = useState<Identity | null>(null);
  /** The stop open on the line. Until one is touched, the one that needs the guest. */
  const [picked, setPicked] = useState<Key | null | undefined>(undefined);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setFailed(null);
    try {
      const [open, closed] = await Promise.all((["open", "closed"] as const).map((scope) => apiClient.get<{ items: Item[] }>("/api/customer/long-stay/tenancies", { params: { scope } })));
      setStays([...open.data.items, ...closed.data.items]);
    } catch (error) {
      setFailed(error);
    }
  }, []);
  useEffect(() => {
    void load();
    apiClient.get<{ items: Enquiry[] }>("/api/customer/long-stay/enquiries").then((r) => setEnquiries(r.data.items)).catch(() => setEnquiries([]));
    apiClient.get<Identity>("/api/customer/long-stay/identity").then((r) => setIdentity(r.data)).catch(() => setIdentity(null));
  }, [load]);

  if (!stays && !failed) return <div className={css.wait} role="status" aria-label="Loading your long stays"><i /><i /><i /></div>;

  const all = stays ?? [];
  const at = (key: Key) => all.filter((item) => stopOf(item) === key);
  const yours = all.filter((item) => nextStep(item, "TENANT")?.urgent);
  const deadline = (item: Item) => soon(item.status === "AWAITING_PAYMENT" ? item.paymentDueAt : item.replyBy ?? null);
  const first = [...yours].sort((a, b) => deadline(a) - deadline(b))[0];
  const moving = at("moving").sort((a, b) => soon(a.moveInDate) - soon(b.moveInDate))[0], living = at("living")[0], waiting = at("waiting").sort((a, b) => soon(a.confirmBy) - soon(b.confirmBy))[0];
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const open = picked === undefined ? (first ? stopOf(first) : STOPS.find(({ key }) => at(key).length)?.key ?? null) : picked;
  const rows = words.length ? all.filter((item) => words.every((word) => `${nameOf(item)} ${item.ref} ${item.otherPartyName ?? ""}`.toLowerCase().includes(word))) : open ? at(open).sort((a, b) => Number(yours.includes(b)) - Number(yours.includes(a))) : [];

  const find = <Go href="/public/properties" main={!first && !moving && !living}><Search aria-hidden />Find a home</Go>;
  const lead = () => {
    const now = Date.now();
    if (first) {
      const href = hrefOf(first), home = nameOf(first), until = deadline(first), timed = Number.isFinite(until) && until > now;
      if (first.status === "AWAITING_PAYMENT") return <CardLead label="Left to pay the first month" big={timed ? leftOf(until, now) : "Pay now"} says={[{ text: `${home}. The lease is signed, so paying makes the home yours.`, warm: true }]}><Go href={href} main>Pay the first month</Go></CardLead>;
      if (first.status === "ACCEPTED") return <CardLead label="The landlord said yes" big="Sign your lease" says={[{ text: `${home}${first.moveInDate ? `, from ${dayLabel(first.moveInDate)}` : ""}. You pay only after both of you sign.`, warm: true }]}><Go href={href} main><FileSignature aria-hidden />Read and sign</Go></CardLead>;
      if (first.status === "DISPUTED") return <CardLead label="Left to answer" big={timed ? leftOf(until, now) : "Answer now"} says={[{ text: `A problem was reported about ${home}. NoLSAF needs your side.`, warm: true }]}><Go href={href} main>Answer</Go></CardLead>;
      return <CardLead label="Did you get the keys?" big={home} says={[{ text: "Confirm your payment and keys, so the home is recorded as yours.", warm: true }]}><Go href={href} main><KeyRound aria-hidden />Confirm</Go></CardLead>;
    }
    if (moving) {
      const away = moving.moveInDate ? dayOf(moving.moveInDate) - dayOf(now) : NaN;
      return <CardLead label="You move in" big={away > 1 ? `In ${away} days` : away === 1 ? "Tomorrow" : away === 0 ? "Today" : nameOf(moving)} says={[{ text: `${nameOf(moving)}${moving.moveInDate ? `, ${dayLabel(moving.moveInDate)}` : ""}. Pay the balance to the landlord when you get the keys.` }]}>{find}<Go href={hrefOf(moving)} main>Open my stay</Go></CardLead>;
    }
    if (living) return <CardLead label="Your home now" big={nameOf(living)} says={[{ text: living.endDate ? `Until ${dayLabel(living.endDate)}.` : LABEL.TENANT[living.status] }]}>{find}<Go href={hrefOf(living)} main>Open my stay</Go></CardLead>;
    if (waiting) return <CardLead label="Left for the landlord to answer" big={soon(waiting.confirmBy) > now && waiting.confirmBy ? leftOf(soon(waiting.confirmBy), now) : "Any time now"} says={[{ text: `${nameOf(waiting)}. Nothing is charged while you wait.` }]}><Go href={hrefOf(waiting)}>Open my request</Go>{find}</CardLead>;
    return <CardLead label="Your next home" big="Stay for months" says={[{ text: "Reserve at the listed price. You pay only after you and the landlord sign." }]}>{find}</CardLead>;
  };

  const id = identity && (identity.barred ? { text: "Not accepted", warm: true } : { NONE: { text: "You need it to sign a lease", warm: true }, PENDING: { text: "NoLSAF is checking it", warm: false }, REJECTED: { text: "Not accepted, send it again", warm: true }, APPROVED: identity.expiring ? { text: "Checked, but it expires soon", warm: true } : { text: "Checked, you can sign", warm: false } }[identity.status]);
  /** The whole road in one line. The ID is the only stop the guest can clear before finding a home. */
  const road = (
    <StepLine label="How long stays work" steps={[
      { Icon: IdCard, name: "Your ID", text: !identity ? "Needed to sign" : identity.barred ? "Not accepted" : { NONE: "Add it to sign", PENDING: "Being checked", REJECTED: "Send it again", APPROVED: identity.expiring ? "Expires soon" : "Checked" }[identity.status], href: "/account/long-stay-id", held: id?.warm, done: identity?.status === "APPROVED" && !identity.expiring && !identity.barred },
      { Icon: CalendarCheck, name: "Reserve", text: "Nothing is charged" },
      { Icon: FileSignature, name: "Sign", text: "Once the landlord agrees" },
      { Icon: Wallet, name: "Pay", text: "First month and fee, in 48 hours" },
      { Icon: KeyRound, name: "Move in", text: "Balance to the landlord" },
    ]} />
  );
  const replies = enquiries.filter((one) => one.status === "ANSWERED").length;

  return (
    <div className={shared.page}>
      <AccountCard title="My stays" says={<p>Homes you rent by the month.</p>} side={<BookingTypeNav current="long" />}>
        {failed ? <PageProblem what="page" title="Your long stays did not open" cause={failed} onRetry={load} compact /> : lead()}
        {!failed && all.length ? (
          <>
            <MoneyLine label="Your long stays, step by step" open={words.length ? null : open} onOpen={(key) => { setQuery(""); setPicked(key); }}
              stops={STOPS.map(({ key, label, Icon }): Stop<Key> => ({ key, label, Icon, amount: at(key).length, count: at(key).length, held: at(key).some((item) => yours.includes(item)), strong: key === "living" }))} />
            <section className={pay.part} aria-label="Long stays">
              <div className={css.top}>
                <h2>{words.length ? `${rows.length} found` : STOPS.find(({ key }) => key === open)?.title ?? "Touch a stop to see its homes"}</h2>
                {all.length > 5 ? <div className={`${css.find} ${css.end}`}><label><Search aria-hidden /><input type="search" data-field-focus maxLength={100} aria-label="Search your long stays" placeholder="Home, landlord or reference" value={query} onChange={(event) => setQuery(event.target.value)} /></label></div> : null}
              </div>
              {words.length && !rows.length ? <p className={pay.none}>No home matches that.</p> : null}
              <ul className={pay.rows}>{rows.map((item) => <Row key={item.ref} item={item} />)}</ul>
            </section>
          </>
        ) : null}
        {!failed && !all.length ? road : <section className={pay.part}><Link href="/account/long-stay-id" className={card.fold}><IdCard aria-hidden /><b>Long-stay ID</b><span data-warm={id?.warm || undefined}>{id?.text ?? "You need it to sign a lease"}</span><ChevronRight aria-hidden /></Link></section>}
        {enquiries.length ? (
          <Fold Icon={MessageCircleQuestion} title="Questions and visits" note={replies ? `${replies} answered` : "Waiting for NoLSAF"}>
            <ul className={card.talk}>
              {enquiries.map((one) => (
                <li key={one.ref}>
                  <header><b>{one.home?.title || "Long-stay home"}</b><span data-warm={one.status === "OPEN" || undefined}>{one.status === "OPEN" ? "Waiting for NoLSAF" : one.status === "ANSWERED" ? "Answered" : "Closed"}</span>{one.visitAt ? <span>Visit {eat(one.visitAt)}, with a NoLSAF Sales Partner</span> : null}</header>
                  <p>{one.text}</p>
                  {one.answer ? <blockquote><b>NoLSAF</b><br />{one.answer}</blockquote> : null}
                  {one.home?.key && one.status !== "OPEN" ? <p><Link href={`/public/properties/${encodeURIComponent(one.home.key)}`}>See this home</Link></p> : null}
                </li>
              ))}
            </ul>
          </Fold>
        ) : null}
        {failed || all.length ? <Fold Icon={Waypoints} title="How long stays work">{road}</Fold> : null}
      </AccountCard>
    </div>
  );
}

function Row({ item }: { item: Item }) {
  const step = nextStep(item, "TENANT"), over = stopOf(item) === "past", reached = over ? 4 : REACHED[item.status] ?? 4;
  const dates = [item.moveInDate && `${dayLabel(item.moveInDate)}${item.endDate ? ` to ${dayLabel(item.endDate)}` : ""}`, item.termMonths && `${item.termMonths} ${item.termMonths === 1 ? "month" : "months"}`].filter(Boolean).join(" · ");
  return (
    <li className={pay.row}>
      <div className={`${pay.what} ${card.names}`}><b><Link href={hrefOf(item)}>{nameOf(item)}</Link></b><span>{dates || "Dates to be agreed"}</span></div>
      <div className={pay.where}>
        <div className={pay.track} data-tone={step?.urgent ? "held" : over ? "off" : reached === 4 ? "done" : undefined}>
          <span className={pay.dots} aria-hidden>{[0, 1, 2, 3, 4].map((dot) => <i key={dot} data-done={dot < reached || undefined} data-now={dot === reached || undefined} />)}</span>
          <b>{LABEL.TENANT[item.status] ?? item.status}</b>
        </div>
        {step ? <p>{step.text}</p> : null}
      </div>
      <div className={pay.much}>
        {item.monthlyRent != null && item.currency ? <><b>{money(item.monthlyRent, item.currency)}</b><span>a month</span></> : null}
        <Link href={hrefOf(item)} className={step?.urgent ? pay.go : card.act}>{step?.urgent ? "Continue" : "Open"}</Link>
        {item.receiptAvailable ? <Link href={`${hrefOf(item)}/receipt`} aria-label={`Receipt for ${nameOf(item)}`}>Receipt</Link> : null}
      </div>
    </li>
  );
}
