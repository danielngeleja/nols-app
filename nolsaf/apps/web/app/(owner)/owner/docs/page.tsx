"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight, BookOpen, Building2, Check, ChevronDown, Clock3, CreditCard, DoorOpen, FileText,
  KeyRound, LayoutGrid, LifeBuoy, Lightbulb, Search, ShieldCheck, Sparkles, Wallet, X,
} from "lucide-react";
import { StepLine } from "@/components/account-security/parts";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./guide.module.css";

/**
 * Owner guide: the handbook for running a property on NoLSAF. Support answers
 * single questions; this page explains each job end to end, the statuses an
 * owner sees, and the rules behind them. Every guide links to the page where
 * the job is done.
 */

type ChapterKey = "start" | "desk" | "rooms" | "money" | "account";
type Guide = {
  id: string;
  chapter: ChapterKey;
  title: string;
  summary: string;
  minutes: number;
  steps: string[];
  tip?: string;
  href: string;
  cta: string;
};

const CHAPTERS: { key: ChapterKey; label: string; Icon: typeof BookOpen }[] = [
  { key: "start", label: "Getting started", Icon: Sparkles },
  { key: "desk", label: "Front desk", Icon: DoorOpen },
  { key: "rooms", label: "Rooms and availability", Icon: LayoutGrid },
  { key: "money", label: "Money", Icon: Wallet },
  { key: "account", label: "Account and safety", Icon: ShieldCheck },
];

const GUIDES: Guide[] = [
  // Getting started
  {
    id: "add-property",
    chapter: "start",
    title: "Add a new property",
    summary: "Create the listing, add rooms and photos, and send it for review.",
    minutes: 6,
    steps: [
      "Open Add a property from the New button or the sidebar",
      "Fill in the basics: name, type, location and a short description",
      "Add each room type with its price, beds, amenities and how many rooms you have",
      "Set how many floors the building has and which floor each room type is on",
      "Upload clear photos: the outside, every room type and the bathroom",
      "Submit for review. You can save a draft and come back at any time",
    ],
    tip: "Good photos and complete room details are the most common reason a listing is approved on the first review.",
    href: "/owner/properties/add",
    cta: "Add a property",
  },
  {
    id: "approval",
    chapter: "start",
    title: "How approval works",
    summary: "What happens after you submit, and what each listing status means.",
    minutes: 3,
    steps: [
      "Draft: saved by you, not yet sent. Only you can see it",
      "Awaiting approval: sent to NoLSAF. The team checks details, photos and location, usually within 1 to 2 business days",
      "Approved: live on NoLSAF and open for bookings",
      "Needs changes: the team explains what to fix. Edit it and submit again",
    ],
    tip: "You are notified at every step, so there is no need to keep checking.",
    href: "/owner/properties/pending",
    cta: "Awaiting approval",
  },
  {
    id: "payout-account-first",
    chapter: "start",
    title: "Set up where you get paid",
    summary: "Add the mobile money or bank account your payouts go to, before your first guest.",
    minutes: 3,
    steps: [
      "Open My Payouts, then Payout account",
      "Add your mobile money number or bank account in your own name",
      "Wait for it to be verified. Payouts are only ever sent to a verified account",
    ],
    href: "/owner/payouts/account",
    cta: "Payout account",
  },
  // Front desk
  {
    id: "check-in",
    chapter: "desk",
    title: "Check a guest in",
    summary: "Confirm the guest with their booking code, the way that releases your payout.",
    minutes: 2,
    steps: [
      "Open Check in a guest",
      "Type the guest's 8 character code, or scan the QR on their receipt",
      "Read the arrival pass: compare the name and phone with the person in front of you",
      "Tick the NoLSAF Disbursement Policy",
      "Press Confirm check-in. The guest moves to Guests in house",
    ],
    tip: "After 3 wrong codes in a row, entry pauses for 5 minutes. 0 and O, 1 and I, 5 and S are easy to mix up.",
    href: "/owner/bookings/validate",
    cta: "Check in a guest",
  },
  {
    id: "lost-code",
    chapter: "desk",
    title: "When a guest lost their code",
    summary: "NoLSAF sends the code to the guest's own phone. You never see it.",
    minutes: 2,
    steps: [
      "On Check in a guest, tap Guest lost their code?",
      "Pick the arriving guest from the list",
      "Press Send the code. It goes by SMS to the phone on the booking",
      "Ask the guest to read the code to you, then check them in as usual",
    ],
    tip: "If the guest's phone matches yours, or no phone works, the request goes to the NoLSAF team, who confirm the guest and tell you the outcome.",
    href: "/owner/bookings/validate",
    cta: "Open check-in",
  },
  {
    id: "late-arrival",
    chapter: "desk",
    title: "Late arrivals",
    summary: "A guest who misses the first night can still check in.",
    minutes: 1,
    steps: [
      "A code works from the check-in day up to and including the check-out day, in Tanzania time",
      "Check the guest in on the day they arrive. Nothing extra is needed",
      "The room stays held for them for the whole booking, including the missed night",
      "After the check-out day the code no longer works",
    ],
    href: "/owner/bookings?tab=waiting",
    cta: "Awaiting arrivals",
  },
  {
    id: "nrms-room",
    chapter: "desk",
    title: "Properties that run NRMS",
    summary: "Each booked room needs a room number before check-in.",
    minutes: 2,
    steps: [
      "Check in a guest shows Assign a room first when a room number is missing",
      "Tap Assign the room. It opens the guest's stay in NRMS with the room picker",
      "Choose the room, return to the pass and tap I assigned it",
      "Confirm check-in. The code is only used once check-in succeeds",
    ],
    href: "/owner/nrms",
    cta: "Open NRMS",
  },
  {
    id: "check-out",
    chapter: "desk",
    title: "Check a guest out",
    summary: "Close the stay once the guest has left.",
    minutes: 1,
    steps: [
      "Open Departures. Guests appear there on the day they leave",
      "Confirm check-out after the guest has left and rate the stay",
      "Past stays move to Check-out history",
    ],
    tip: "If your property runs NRMS, check the guest out in NRMS so the folio is settled there.",
    href: "/owner/bookings/check-out",
    cta: "Open Departures",
  },
  // Rooms
  {
    id: "availability",
    chapter: "rooms",
    title: "Read the room availability board",
    summary: "Every room and night, with who is in it and what is free.",
    minutes: 3,
    steps: [
      "Open Room availability and touch a home at the top",
      "Each room is a line and each night is a square",
      "Green is booked on NoLSAF, orange is held by you, white is free to sell",
      "Touch a guest to see their dates. Use the arrows to see later nights",
    ],
    href: "/owner/properties/availability",
    cta: "Room availability",
  },
  {
    id: "block-room",
    chapter: "rooms",
    title: "Block a room booked outside NoLSAF",
    summary: "Stop double bookings from walk-ins, Airbnb or Booking.com.",
    minutes: 2,
    steps: [
      "Open Room availability and find the room",
      "Touch the first night, then the last night they sleep",
      "Choose where the guest is from. Their name and phone are optional",
      "Press Hold. The room stops selling on NoLSAF for those nights",
    ],
    href: "/owner/properties/availability",
    cta: "Block a room",
  },
  {
    id: "floor-plan",
    chapter: "rooms",
    title: "Keep the floor plan right",
    summary: "The plan is built from your room types and floors.",
    minutes: 2,
    steps: [
      "Edit the property to change rooms or the floor each room type is on",
      "Open the floor plan from Room availability",
      "Press Rebuild plan. Bookings and blocks are kept; only room positions change",
    ],
    href: "/owner/properties/availability",
    cta: "Open a floor plan",
  },
  // Money
  {
    id: "payouts",
    chapter: "money",
    title: "How you get paid",
    summary: "From check-in to money in your account, step by step.",
    minutes: 4,
    steps: [
      "Check the guest in with their code. This starts the payout for that stay",
      "The payout is ready once the check-in and the guest's payment are both confirmed",
      "When it shows Ready, tap Withdraw on My Payouts and confirm with your passkey, or the one-time code sent to your phone if you have no passkey",
      "On its way: NoLSAF pays your verified payout account",
      "Paid: the receipt is under History, with a code anyone can scan to verify it",
    ],
    tip: "Forgot to withdraw? You get a reminder, and an unclaimed payout is sent to your verified account for you after 14 days.",
    href: "/owner/payouts",
    cta: "My Payouts",
  },
  {
    id: "auto-or-review",
    chapter: "money",
    title: "Automatic or reviewed payouts",
    summary: "Why most payouts go straight through and some wait for a person.",
    minutes: 2,
    steps: [
      "Your first payout is checked by the NoLSAF team once",
      "After that, payouts within the daily limit are sent automatically",
      "Anything unusual, or a payout while an earlier refund is being recovered, goes to a short review and shows Under review",
    ],
    href: "/owner/payouts/in-progress",
    cta: "Payouts in progress",
  },
  {
    id: "fees",
    chapter: "money",
    title: "The NoLSAF fee",
    summary: "Your room rate is your payout. The fee is added on top for the guest.",
    minutes: 1,
    steps: [
      "You set the room rate in your listing",
      "NoLSAF adds its fee on top of that rate in the price the guest pays",
      "Your payout is your full room rate. Transport, when booked, is not part of it",
    ],
    href: "/owner/reports/revenue",
    cta: "Revenue reports",
  },
  {
    id: "holds",
    chapter: "money",
    title: "Holds, refunds and recoveries",
    summary: "What pauses a payout, and what happens after a refund.",
    minutes: 2,
    steps: [
      "On hold means something needs checking first, such as a cancellation or a refund. The reason is shown on the payout",
      "It moves on by itself once the check clears",
      "If a stay is refunded after you were paid, your share comes off your next payouts, never from your account directly",
      "Each receipt shows any amount deducted",
    ],
    href: "/owner/payouts",
    cta: "My Payouts",
  },
  {
    id: "older-claims",
    chapter: "money",
    title: "Older invoice claims",
    summary: "Stays from before the new payout flow are claimed with an invoice.",
    minutes: 2,
    steps: [
      "Open My Payouts, Claims",
      "Create the invoice for the stay and send it to NoLSAF",
      "It moves through Verified, Approved and Paid. Download the invoice or receipt as a PDF at any time",
    ],
    href: "/owner/payouts/older-claims",
    cta: "Claims",
  },
  // Account
  {
    id: "payout-account",
    chapter: "account",
    title: "Change your payout account",
    summary: "Safely move payouts to a different number or bank.",
    minutes: 2,
    steps: [
      "Open My Payouts, Payout account and add the new account",
      "It must be verified before money can go to it",
      "For your safety, payouts can pause briefly after a change",
    ],
    href: "/owner/payouts/account",
    cta: "Payout account",
  },
  {
    id: "policies",
    chapter: "account",
    title: "Policies you agree to",
    summary: "The rules behind payouts, cancellations and verification.",
    minutes: 3,
    steps: [
      "The Disbursement Policy covers payout timing, holds, recoveries and limits. You agree to it at each check-in",
      "The Cancellation Policy covers what happens when a guest cancels",
      "The Verification Policy covers how NoLSAF confirms owners and properties",
    ],
    href: "/owner/property-owner-disbursement-policy",
    cta: "Read the policy",
  },
];

/** Green is done or yours, amber waits, blue is moving, red is stopped, grey is closed. */
const BOOKING_STATUSES = [
  { label: "Awaiting arrival", dot: "#c4703f", body: "Paid and confirmed. The guest has not checked in yet." },
  { label: "Checked in", dot: "#02665e", body: "Confirmed with the guest's code. The guest is in house." },
  { label: "Checked out", dot: "#8fa29c", body: "The stay is closed." },
  { label: "Cancelled", dot: "#a03a26", body: "The booking was cancelled and cannot be checked in." },
];

const PAYOUT_STATUSES = [
  { label: "Being checked", dot: "#2b7389", body: "The code was checked, and the guest's payment is being confirmed." },
  { label: "Waiting", dot: "#c4703f", body: "Waiting on the guest payment, the guest check-in alert or your payout account." },
  { label: "Ready", dot: "#7fc4ae", body: "Tap Withdraw." },
  { label: "On its way", dot: "#2b7389", body: "Withdrawn and on its way to your account." },
  { label: "Under review", dot: "#2b7389", body: "With the NoLSAF payments team for a quick check." },
  { label: "On hold", dot: "#a03a26", body: "Paused while something is checked. The reason is shown." },
  { label: "Paid", dot: "#02665e", body: "Sent. Your receipt is ready." },
  { label: "Settled", dot: "#8fa29c", body: "Used in full to cover an earlier refund. Nothing was sent." },
];

const RULES = [
  { Icon: Clock3, title: "Tanzania time", body: "Every date and time is East Africa Time (EAT)." },
  { Icon: KeyRound, title: "Codes have a window", body: "A booking code works from the check-in day to the check-out day." },
  { Icon: ShieldCheck, title: "3 tries, then a pause", body: "Three wrong codes pause entry for 5 minutes." },
  { Icon: Wallet, title: "Check-in starts the payout", body: "No confirmed check-in, no payout for that stay." },
  { Icon: CreditCard, title: "Verified accounts only", body: "Money only goes to a payout account in your name that is verified." },
  { Icon: FileText, title: "You never see guest codes", body: "Resent codes go only to the guest's booking phone." },
];

const GLOSSARY = [
  { term: "Booking code", body: "The 8 character code the guest receives after paying. It proves they are the guest." },
  { term: "Arrival pass", body: "What you see after entering a code: who the guest is and whether check-in is open today." },
  { term: "NRMS", body: "NoLSAF's property management system for front desk, rooms, folios and outlets." },
  { term: "Block", body: "A room marked taken for an outside booking, so NoLSAF does not sell it." },
  { term: "One-time code", body: "The SMS code that confirms a withdrawal is really from you, used when you have no passkey." },
  { term: "Passkey", body: "Your fingerprint, face or screen lock on your own device. Once registered, it confirms every withdrawal instead of a code." },
  { term: "Folio", body: "The guest's bill in NRMS: room, extras and payments." },
];

const JOURNEY = [
  { name: "List your property", text: "Rooms, prices, photos", href: "/owner/properties/add", Icon: Building2 },
  { name: "Get approved", text: "1 to 2 business days", href: "/owner/properties/pending", Icon: Check },
  { name: "Check guests in", text: "With their code", href: "/owner/bookings/validate", Icon: DoorOpen },
  { name: "Get paid", text: "Withdraw when ready", href: "/owner/payouts", Icon: Wallet },
];
const TABS = [{ key: "all" as const, label: "All guides", Icon: BookOpen }, ...CHAPTERS];
/** Every word must be there, in any order. Guides with more of the words in their title come first. */
const has = (text: string, q: string) => q.split(/\s+/).every((word) => text.toLowerCase().includes(word));
const find = (q: string) => {
  const inTitle = (guide: Guide) => q.split(/\s+/).filter((word) => guide.title.toLowerCase().includes(word)).length;
  return GUIDES.filter((guide) => has(`${guide.title} ${guide.summary} ${guide.steps.join(" ")} ${guide.tip ?? ""}`, q)).sort((a, b) => inTitle(b) - inTitle(a));
};

function States({ title, rows }: { title: string; rows: { label: string; dot: string; body: string }[] }) {
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      <div className={css.states}><table><tbody>
        {rows.map((s) => <tr key={s.label}><th scope="row" style={{ "--dot": s.dot } as React.CSSProperties}>{s.label}</th><td>{s.body}</td></tr>)}
      </tbody></table></div>
    </section>
  );
}

export default function OwnerDocsPage() {
  const [query, setQuery] = useState("");
  const [chapter, setChapter] = useState<ChapterKey | "all">("all");
  const [open, setOpen] = useState<string | null>("check-in");
  const tabs = useRef<HTMLElement>(null);
  // On a phone the row is wider than the screen, so the chosen chapter is brought into view.
  useEffect(() => {
    const row = tabs.current, on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }, [chapter]);

  const q = query.trim().toLowerCase();
  // A search looks through every chapter and opens the best answer.
  const search = (text: string) => {
    const next = text.trim().toLowerCase();
    setQuery(text);
    setChapter("all");
    setOpen(next ? find(next)[0]?.id ?? null : null);
  };
  const matches = (q ? find(q) : GUIDES).filter((guide) => chapter === "all" || guide.chapter === chapter);
  const glossary = GLOSSARY.filter((g) => !q || has(`${g.term} ${g.body}`, q));

  return (
    <div className={css.page}>
      <div className={pay.card}>
        <header className={css.head}>
          <div><h1>Owner guide</h1><p>Every job, step by step. {GUIDES.length} short guides.</p></div>
          <label className={css.search}>
            <Search aria-hidden />
            <input value={query} onChange={(e) => search(e.target.value)} placeholder="Try: lost code, withdraw, block a room" aria-label="Search the owner guide" />
            {query && <button type="button" onClick={() => search("")} aria-label="Clear search"><X aria-hidden /></button>}
          </label>
        </header>
        {!q && <StepLine label="From listing to getting paid" steps={JOURNEY} />}

        <nav ref={tabs} className={css.tabs} aria-label="Guide chapters">
          {TABS.map(({ key, label, Icon }) => {
            const count = (q ? find(q) : GUIDES).filter((g) => key === "all" || g.chapter === key).length;
            return <button key={key} type="button" aria-pressed={chapter === key} onClick={() => setChapter(key)}><Icon aria-hidden />{label}<small>{count}</small></button>;
          })}
        </nav>

        {matches.length === 0 ? (
          <div className={css.none} role="status">
            <h2>{q ? <>No guide matches &ldquo;{query.trim()}&rdquo;{chapter === "all" ? "" : " here"}</> : "No guides here"}</h2>
            <p>Try another word, or ask the NoLSAF team.</p>
            <Link href="/owner/support" className={pay.go}><LifeBuoy aria-hidden />Get help</Link>
          </div>
        ) : CHAPTERS.filter(({ key }) => matches.some((guide) => guide.chapter === key)).map(({ key, label, Icon }) => (
          <section key={key} className={css.chapter} aria-label={label}>
            {chapter === "all" && <h2>{label}</h2>}
            <ul>
              {matches.filter((guide) => guide.chapter === key).map((guide) => {
                const expanded = open === guide.id;
                return (
                  <li key={guide.id}>
                    <button type="button" className={css.guide} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : guide.id)}>
                      <i aria-hidden><Icon /></i><b>{guide.title}</b><span>{guide.summary}</span><small>{guide.minutes} min</small><ChevronDown aria-hidden />
                    </button>
                    {expanded && (
                      <div className={css.open}>
                        <ol>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                        <aside>
                          {guide.tip && <p><Lightbulb aria-hidden />{guide.tip}</p>}
                          <Link href={guide.href} className={pay.go}>{guide.cta}<ArrowRight aria-hidden /></Link>
                        </aside>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <div className={`${pay.card} ${css.look}`}>
        {!q && <>
          <section aria-label="Rules to remember">
            <h2>Rules to remember</h2>
            <ul className={css.facts}>{RULES.map(({ Icon, title, body }) => <li key={title}><Icon aria-hidden /><span><b>{title}</b>{body}</span></li>)}</ul>
          </section>
          <div className={css.halves}><States title="What a booking says" rows={BOOKING_STATUSES} /><States title="What a payout says" rows={PAYOUT_STATUSES} /></div>
        </>}
        {glossary.length > 0 && (
          <section className={q ? undefined : css.words} aria-label="Words you will see">
            <h2>Words you will see</h2>
            <dl>{glossary.map((g) => <div key={g.term}><dt>{g.term}</dt><dd>{g.body}</dd></div>)}</dl>
          </section>
        )}
        <div className={css.stuck}>
          <p><b>Still stuck?</b>Phone, WhatsApp and email. The team is available every day.</p>
          <Link href="/owner/support" className={pay.go}><LifeBuoy aria-hidden />Help and support</Link>
        </div>
      </div>
    </div>
  );
}
