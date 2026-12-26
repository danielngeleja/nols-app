"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Banknote, FileText, Send, ShieldCheck } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import MoneyLine, { type Stop } from "./MoneyLine";
import { claimStop, type ClaimStop } from "./figures";
import { formatEat, formatTzs, useOwnerClaims } from "./shared";
import { Filters, More, Wait } from "./parts";
import css from "./owner-payouts.module.css";

/**
 * Claims paid by invoice: the owner sends the invoice, NoLSAF verifies and
 * approves it, then pays. Stays in the withdrawal flow are never listed here
 * (scope=legacy), so no money appears twice.
 */
const OPEN = "DRAFT,REQUESTED,VERIFIED,APPROVED,PROCESSING";
const STOPS: Array<{ key: ClaimStop; label: string; Icon: Stop<ClaimStop>["Icon"]; says: string }> = [
  { key: "send", label: "Yours to send", Icon: Send, says: "Send it, and we start checking." },
  { key: "verify", label: "Being verified", Icon: ShieldCheck, says: "We are checking it against the stay." },
  { key: "approve", label: "Being approved", Icon: BadgeCheck, says: "Verified. Waiting for approval." },
  { key: "pay", label: "Payment coming", Icon: Banknote, says: "Approved. The payment is next." },
];

export default function ClaimsBoard({ main = false }: { /** True on the overview, while every stay is still paid by claim. */ main?: boolean }) {
  const { claims, loading, error, reload } = useOwnerClaims(OPEN);
  const [open, setOpen] = useState<ClaimStop | null>(null);
  const [shown, setShown] = useState(10);

  const stops = useMemo(() => STOPS.map((stop): Stop<ClaimStop> => {
    const here = claims.filter((claim) => claimStop(claim.status) === stop.key);
    return { ...stop, held: stop.key === "send", count: here.length, amount: here.reduce((t, c) => t + (Number(c.netPayable) || 0), 0) };
  }), [claims]);

  if (loading) return <Wait />;
  if (error) return <PageProblem what="page" title="Your claims did not open" kind="offline" onRetry={reload} />;

  const total = stops.reduce((t, s) => t + s.amount, 0);
  const toSend = stops[0].count;
  const rows = open ? claims.filter((claim) => claimStop(claim.status) === open) : claims;

  return (
    <>
      <div className={css.lead}>
        <div>
          <p className={css.soft}>{main ? "Coming to you" : "Still to be paid"}</p>
          <p className={css.big}>{formatTzs(total)}</p>
          <p className={toSend ? css.warm : css.soft}>
            {toSend ? `${toSend} ${toSend === 1 ? "claim waits" : "claims wait"} for you to send ${toSend === 1 ? "it" : "them"}.`
              : claims.length ? "Nothing needs you. We are working on each claim."
              : main ? "No claim is open right now." : "No older claim is open."}
          </p>
        </div>
        {main && <Link href="/owner/bookings/checked-in" className={css.ghost}>Claim a stay</Link>}
      </div>
      <MoneyLine stops={stops} open={open} onOpen={(key) => { setOpen(key); setShown(10); }} label="Your open claims by step" />
      {claims.length > 0 ? (
        <section className={css.part}>
          <div className={css.partTop}>
            <h2>{open ? STOPS.find((s) => s.key === open)?.label : "Open claims"}</h2>
            {open && <Filters items={[{ key: "all", label: "Show all", count: claims.length }]} on="" onPick={() => setOpen(null)} />}
          </div>
          <ul className={css.rows}>
            {rows.slice(0, shown).map((claim) => {
              const stop = STOPS.find((s) => s.key === claimStop(claim.status))!;
              const mine = stop.key === "send";
              const at = STOPS.indexOf(stop);
              return (
                <li key={claim.invoiceNumber} className={css.row}>
                  <div className={css.what}>
                    <b>{claim.booking?.property?.title || "Your property"}</b>
                    <span>{claim.invoiceNumber}, {formatEat(claim.issuedAt, false)}</span>
                  </div>
                  <div className={css.where}>
                    <div className={css.track} data-tone={mine ? "held" : stop.key === "pay" ? "ready" : "wait"}>
                      <span className={css.dots} role="img" aria-label={`Step ${at + 1} of 4`}>
                        {STOPS.map((s, i) => <i key={s.key} title={s.label} data-done={i < at || undefined} data-now={i === at || undefined} />)}
                      </span>
                      <b>{stop.label}</b>
                    </div>
                    <p>{stop.says}</p>
                  </div>
                  <div className={css.much}>
                    <b>{formatTzs(claim.netPayable)}</b>
                    <Link href={`/owner/invoices/${encodeURIComponent(claim.invoiceReference ?? String(claim.id))}`} className={mine ? css.go : undefined}>
                      {mine ? <><Send aria-hidden /> Send it</> : <><FileText aria-hidden /> View claim</>}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          <More shown={shown} total={rows.length} onMore={() => setShown((n) => n + 10)} />
        </section>
      ) : (
        <p className={css.none}>
          {main ? <>After you check in a guest, open their stay and send the claim. <Link href="/owner/payouts/account">Check where you are paid</Link></>
            : <>Finished claims are in <Link href="/owner/payouts/history">History</Link>.</>}
        </p>
      )}
    </>
  );
}
