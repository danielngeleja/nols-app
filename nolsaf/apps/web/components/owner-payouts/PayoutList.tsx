"use client";

import Link from "next/link";
import { FileText } from "lucide-react";
import { STAGES, formatEat, formatTzs, stayDates, timeLeft, type OwnerPayout, type PayoutStage } from "./shared";
import css from "./owner-payouts.module.css";

const STEPS = ["Code checked", "Checks", "Ready", "Withdrawn", "Paid"] as const;

function stepIndex(stage: PayoutStage): number {
  switch (stage) {
    case "UNLOCKING":
    case "WAITING":
    case "ON_HOLD":
      return 1;
    case "READY":
      return 2;
    case "PROCESSING":
    case "SENDING":
    case "UNDER_REVIEW":
      return 3;
    default:
      return 4;
  }
}

/** The same five steps for every stay, as dots on a short line. */
export function StageTracker({ stage }: { stage: PayoutStage }) {
  const at = stepIndex(stage);
  const { label, tone } = STAGES[stage];
  return (
    <div className={css.track} data-tone={tone}>
      <span className={css.dots} role="img" aria-label={`Step ${at + 1} of ${STEPS.length}, ${label}`}>
        {STEPS.map((step, i) => <i key={step} title={step} data-done={i < at || tone === "done" || undefined} data-now={(i === at && tone !== "done") || undefined} />)}
      </span>
      <b>{label}</b>
    </div>
  );
}

const plain = (reason: string | null, fallback: string) => (reason?.trim() || fallback).replace(/\.+$/, "");

/** One plain sentence explaining the current stage. */
export function stageSentence(p: OwnerPayout, now: number): string {
  switch (p.stage) {
    case "UNLOCKING":
      return p.rule === "CHECKIN_CONFIRMED"
        ? "The code was checked. We are confirming the guest's payment."
        : `Ready ${formatEat(p.releaseAt)}, ${timeLeft(p.releaseAt, now)}.`;
    case "WAITING":
      return `${plain(p.reason, "One last check is running")}.`;
    case "ON_HOLD":
      return `${plain(p.reason, "Our team is checking this stay")}. Nothing moves until this is settled.`;
    case "READY":
      return `Ready since ${formatEat(p.availableAt ?? p.releaseAt)}.`;
    case "PROCESSING":
      return "Your withdrawal was received. The transfer is being prepared.";
    case "SENDING":
      return "The transfer was sent. We are waiting for your bank or mobile company to confirm it.";
    case "UNDER_REVIEW":
      return "Our payments team is checking this withdrawal before it is sent.";
    case "PAID":
      return `Paid ${formatEat(p.paidAt ?? p.releasedAt)}.`;
    case "SETTLED":
      return "Used in full to settle an earlier refund.";
    case "CANCELLED":
      return "The booking was cancelled, or the claim was not accepted.";
  }
}

/** `part` shows only the withdrawn or the paid part of a stay that is part-paid. */
export function PayoutRow({ payout: p, now, part }: { payout: OwnerPayout; now: number; part?: { of: "moving" | "paid"; amount: number } }) {
  const inside = p.stage === "READY" || (part?.of === "moving" && p.stage === "PAID") || (part?.of === "paid" && p.stage !== "PAID");
  const only = part && inside ? part.of : null;
  return (
    <li className={css.row}>
      <div className={css.what}>
        <b>{p.propertyTitle || "Your property"}</b>
        <span>{p.guestName ? `${p.guestName}, ` : ""}{stayDates(p.checkIn, p.checkOut)}</span>
      </div>
      <div className={css.where}>
        <StageTracker stage={only === "moving" ? "PROCESSING" : only === "paid" ? "PAID" : p.stage} />
        <p>{only === "moving" ? "This part is in your withdrawal." : only === "paid" ? `This part was paid ${formatEat(p.paidAt)}.` : stageSentence(p, now)}</p>
      </div>
      <div className={css.much}>
        <b>{formatTzs(part?.amount ?? p.amount)}</b>
        {p.recoveryDeducted > 0 && <span>{formatTzs(p.recoveryDeducted)} went to an earlier refund</span>}
        {(p.stage === "PAID" || p.stage === "SETTLED") && (
          <Link href={`/owner/invoices/${encodeURIComponent(p.invoiceReference)}`}><FileText aria-hidden /> Statement</Link>
        )}
      </div>
    </li>
  );
}
