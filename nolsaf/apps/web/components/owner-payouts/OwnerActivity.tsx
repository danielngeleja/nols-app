"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight, Clock3, Home, PauseCircle, RotateCcw, type LucideIcon } from "lucide-react";
import { formatEat, readableDestination, timeLeft, type OwnerPayout, type OwnerWithdrawal } from "./shared";
import { isMoving } from "./figures";
import css from "./owner-payouts.module.css";

/**
 * One feed of what happened to the owner's money: stays that became ready (+),
 * withdrawals (-), and transfers that came back (+). Newest first, like a
 * mobile money history.
 */
type Item = {
  key: string;
  icon: LucideIcon;
  title: string;
  detail: string;
  amount: number;
  sign: "+" | "-" | "";
  tone: "in" | "out" | "pending" | "held";
  at: number;
};

export function withdrawalItems(w: OwnerWithdrawal): Item[] {
  const requested = w.requestedAt ? formatEat(w.requestedAt) : "";
  const detail = {
    PREPARING: `Asked for ${requested}. Being prepared`,
    CHECKING: `Asked for ${requested}. Our team is checking it`,
    SENDING: `Asked for ${requested}. On its way`,
    PAID: `Paid ${w.paidAt ? formatEat(w.paidAt) : requested}`,
    RETURNED: `Asked for ${requested}. Not delivered`,
  }[w.state];
  const items: Item[] = [{
    key: `w-${w.reference}`,
    icon: ArrowUpRight,
    title: `To ${readableDestination(w.destination)}`,
    detail,
    amount: w.amount,
    sign: "-",
    tone: isMoving(w) ? "pending" : "out",
    at: new Date(w.requestedAt ?? 0).getTime(),
  }];
  if (w.state === "RETURNED") {
    const at = w.returnedAt ?? w.requestedAt;
    items.push({
      key: `r-${w.reference}`,
      icon: RotateCcw,
      title: "Back in Ready",
      detail: `The transfer was not delivered${at ? `, ${formatEat(at)}` : ""}`,
      amount: w.amount,
      sign: "+",
      tone: "in",
      at: new Date(at ?? 0).getTime() + 1,
    });
  }
  return items;
}

function stayItem(p: OwnerPayout, now: number): Item | null {
  if (p.stage === "CANCELLED") return null;
  const guest = p.guestName ? `${p.guestName}. ` : "";
  const base = { key: `s-${p.bookingReference}`, title: p.propertyTitle || "Your property", amount: Number(p.originalAmount ?? p.amount ?? 0) };
  if (p.stage === "UNLOCKING" || p.stage === "WAITING" || p.stage === "ON_HOLD") {
    const held = p.stage === "ON_HOLD";
    const detail = held ? "On hold while we check it"
      : p.stage === "WAITING" ? p.reason ?? "One last check is running"
      : p.rule === "CHECKIN_CONFIRMED" ? "Code checked, payment being confirmed"
      : `Ready ${timeLeft(p.releaseAt, now)}`;
    return { ...base, icon: held ? PauseCircle : Clock3, detail: guest + detail, sign: "", tone: held ? "held" : "pending", at: new Date(p.releaseAt).getTime() };
  }
  const readyAt = p.availableAt ?? p.releaseAt;
  return { ...base, icon: Home, detail: `${guest}Ready ${formatEat(readyAt)}`, sign: "+", tone: "in", at: new Date(readyAt).getTime() };
}

export function Feed({ items }: { items: Item[] }) {
  return (
    <ul className={css.feed}>
      {items.map((item) => (
        <li key={item.key} data-tone={item.tone}>
          <i aria-hidden><item.icon /></i>
          <p><b>{item.title}</b><span>{item.detail}</span></p>
          <strong>{item.sign}{Math.round(item.amount).toLocaleString("en-US")}</strong>
        </li>
      ))}
    </ul>
  );
}

export default function OwnerActivity({ payouts, withdrawals, now, limit = 6 }: {
  payouts: OwnerPayout[]; withdrawals: OwnerWithdrawal[]; now: number; limit?: number;
}) {
  const items = [
    ...withdrawals.flatMap(withdrawalItems),
    ...payouts.map((p) => stayItem(p, now)).filter((item): item is Item => !!item),
  ].sort((a, b) => b.at - a.at).slice(0, limit);

  return (
    <section className={css.part}>
      <div className={css.partTop}>
        <h2>Latest</h2>
        <Link href="/owner/payouts/history">All finished payouts <ArrowRight aria-hidden /></Link>
      </div>
      {items.length ? <Feed items={items} /> : <p className={css.none}>Your money appears here after you check in a guest with their code.</p>}
    </section>
  );
}
