import { ArrowRight, Check as Tick, FileSignature, Hourglass, type LucideIcon } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { addMonths, inWords, places, type Check, type Programme, type Sales } from "./model";
import css from "./checks.module.css";

type Tab = "setup" | "sponsors";
type Fix = { short: string; /** The same check said as what is left to do. */ todo: string; why?: string; act?: string; onAct?: () => void };

/** One stop for each thing, done ones first, so the line fills up. Only what is missing is explained. */
function Checks({ title, checks, fixes }: { title: string; checks: Check[]; fixes: Record<string, Fix> }) {
  const done = checks.filter((c) => c.done), left = checks.filter((c) => !c.done);
  if (!checks.length) return null;
  return (
    <section className={css.sheet}>
      <header><h2>{title}</h2><p data-all={!left.length || undefined}><b>{done.length} of {checks.length}</b>ready</p></header>
      <ol className={css.line}>{[...done, ...left].map((c) => <li key={c.key} data-done={c.done || undefined}><i aria-hidden>{c.done ? <Tick /> : null}</i><span>{fixes[c.key]?.short ?? c.label}</span><span className="sr-only">{c.done ? "Done" : "Still to do"}</span></li>)}</ol>
      {left.length ? (
        <ul className={css.left}>{left.map((c) => {
          const fix = fixes[c.key], Icon: LucideIcon = fix?.onAct ? FileSignature : Hourglass;
          return <li key={c.key}><i aria-hidden><Icon /></i><p><b>{fix?.todo ?? c.label}</b>{fix?.why}</p>{fix?.onAct ? <button type="button" className={pay.ghost} onClick={fix.onAct}>{fix.act}<ArrowRight aria-hidden /></button> : null}</li>;
        })}</ul>
      ) : null}
    </section>
  );
}

/** What still stands between a yes and the terms. */
export function BeforeJoining({ data, onOpen }: { data: Programme; onOpen: (tab: Tab) => void }) {
  const { settings } = data.programme, last = data.lastDay ?? data.firstDay, until = last ? addMonths(last, settings.routeMonths) : null;
  const short = data.sponsors.filter((s) => s.role !== "TITLE" && s.signedOn && until && (s.endsOn ?? "") < until);
  const sponsors = { act: "Open Sponsors", onAct: () => onOpen("sponsors") }, setup = { act: "Open Set up", onAct: () => onOpen("setup") };
  return <Checks title="Before owners can join" checks={data.checks} fixes={{
    dates: { short: "Event dates", todo: "Set the exact dates", why: "Give the event its first and last day, under Event pages." },
    contract: { short: "Bank or wallet", todo: "A bank or wallet must sign", why: "Record the signed contract of a bank or wallet.", ...sponsors },
    covers: { short: "Contract length", todo: `Extend the contract to ${settings.routeMonths} ${settings.routeMonths === 1 ? "month" : "months"} after the event`, why: short.length ? `${short.map((s) => `${s.name} ends ${inWords(s.endsOn)}`).join(", ")}. It must reach ${inWords(until)}.` : until ? `It must reach ${inWords(until)}.` : undefined, ...sponsors },
    joinBy: { short: "Last day to join", todo: "Close joining at least 14 days before the event", why: data.programme.joinBy ? `Now ${inWords(data.programme.joinBy)}. Choose an earlier day.` : "No day is chosen yet.", ...setup },
    title: { short: "Title", todo: "Correct the title", why: "It names a company that has not signed. Take the name out, or record its contract.", ...setup },
    organiser: { short: "Organiser", todo: "Name the organiser", why: "Write who runs the event.", ...setup },
    payouts: { short: "Sponsor payouts", todo: "Sponsor payouts are not on yet", why: "Nothing to do on this page. NoLSAF switches it on once sponsor payouts are built and owners have had 21 days' notice." },
  }} />;
}

/** The same list once owners are joining: what still stands before tickets. */
export function BeforeTickets({ data, sales, onOpen, onPermits }: { data: Programme; sales: Sales; onOpen: (tab: Tab) => void; onPermits: () => void }) {
  const { settings } = data.programme, more = Math.max(0, settings.ownersToOpen - sales.joined), missing = [settings.entryFee == null ? "the entry fee" : null, settings.entries == null ? "the number of entries" : null].filter(Boolean).join(" and ");
  return <Checks title="Before tickets open" checks={sales.checks} fixes={{
    signed: { short: "Contract", todo: "Record the sponsor's contract", why: "Record the signed contract of a bank or wallet.", act: "Open Sponsors", onAct: () => onOpen("sponsors") },
    price: { short: "Entry fee", todo: "Set the entry fee and the number of entries", why: missing ? `Still missing: ${missing}.` : undefined, act: "Open Set up", onAct: () => onOpen("setup") },
    permits: { short: "Permits", todo: "Attach the permits", why: "Attach them as one PDF.", act: "Attach permits", onAct: onPermits },
    owners: { short: "Places joined", todo: `${places(more)} still to join`, why: `${sales.joined} joined, ${settings.ownersToOpen} needed.` },
    page: { short: "Event page", todo: "Put the event page live", why: "Publish the event, under Event pages." },
    time: { short: "Time to sell", todo: "It is too late to sell tickets", why: `Tickets cannot be sold in the last ${settings.nameDays} days before the event.` },
  }} />;
}
