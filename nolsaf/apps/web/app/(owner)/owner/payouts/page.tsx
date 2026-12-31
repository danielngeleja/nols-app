"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Banknote, CircleCheck, Clock3, KeyRound, PauseCircle, RotateCcw, Scale, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import ClaimsBoard from "@/components/owner-payouts/ClaimsBoard";
import Balances from "@/components/owner-payouts/Balances";
import MoneyLine, { type Stop } from "@/components/owner-payouts/MoneyLine";
import OwnerActivity, { Feed, withdrawalItems } from "@/components/owner-payouts/OwnerActivity";
import { PayoutRow } from "@/components/owner-payouts/PayoutList";
import PayTrip from "@/components/owner-payouts/PayTrip";
import WithdrawPanel from "@/components/owner-payouts/WithdrawPanel";
import { isMoving, moneyFigures, movingAmount, staysAt, type StopKey } from "@/components/owner-payouts/figures";
import { Wait } from "@/components/owner-payouts/parts";
import { PROVIDER_NAMES, formatEat, formatTzs, readableDestination, timeLeft, useNow, useOwnerPayouts, type OwnerWithdrawal } from "@/components/owner-payouts/shared";
import PageProblem from "@/components/ui/PageProblem";
import css from "@/components/owner-payouts/owner-payouts.module.css";

type PayoutAccount = { type: string; provider: string; accountNumber: string; isVerified: boolean; isActive: boolean; isDefault: boolean };
type Account = { state: "loading" | "none" | "unknown" } | { state: "set"; label: string; usableFrom: string | null };

const SHOWN = 8;
const TITLES: Record<StopKey, string> = {
  checking: "Being checked", held: "On hold", ready: "Ready to withdraw", moving: "On its way to you", paid: "Paid this month",
};

function useAccount(): Account {
  const [account, setAccount] = useState<Account>({ state: "loading" });
  useEffect(() => {
    apiClient.get<{ accounts: PayoutAccount[]; activeUsableFrom?: string | null }>("/api/owner/payouts/accounts")
      .then(({ data }) => {
        const usable = (data?.accounts ?? []).filter((a) => a.isActive && a.isVerified && ["BANK", "MOBILE_MONEY"].includes(a.type));
        const it = usable.find((a) => a.isDefault) ?? usable[0];
        setAccount(it
          ? { state: "set", label: `${PROVIDER_NAMES[it.provider.toLowerCase()] ?? it.provider} ***${it.accountNumber.slice(-3)}`, usableFrom: data.activeUsableFrom ?? null }
          : { state: "none" });
      })
      .catch(() => setAccount({ state: "unknown" }));
  }, []);
  return account;
}

export default function PayoutsOverviewPage() {
  const flow = useOwnerPayouts();
  const { payouts, withdrawals, enabled, loading, recoveryDue, reload } = flow;
  const now = useNow();
  const account = useAccount();
  const [open, setOpen] = useState<StopKey | null>(null);
  /** The account whose money is being withdrawn, when there is more than one. */
  const [from, setFrom] = useState("");
  /** The withdrawal confirmed on this visit, followed to the end. */
  const [confirmed, setConfirmed] = useState<OwnerWithdrawal | null>(null);

  useEffect(() => {
    if (loading || !enabled || window.location.hash !== "#withdraw") return;
    const frame = window.requestAnimationFrame(() => document.getElementById("withdraw")?.scrollIntoView({ block: "start" }));
    return () => window.cancelAnimationFrame(frame);
  }, [loading, enabled]);

  if (loading) return <Wait />;
  if (flow.error) return <PageProblem what="page" title="Your payouts did not open" kind="offline" onRetry={reload} />;
  if (!enabled) return <ClaimsBoard main />;

  const at = moneyFigures(payouts, now);
  // The fullest balance first, until the owner chooses.
  const { balances } = flow, chosen = balances.find((b) => b.key === from) ?? [...balances].sort((a, b) => b.ready - a.ready)[0];
  const moving = withdrawals.filter(isMoving);
  const latest = withdrawals[0];
  const trip = confirmed ? withdrawals.find((w) => w.reference === confirmed.reference) ?? confirmed : moving[0];
  const nextUnlock = payouts.filter((p) => p.stage === "UNLOCKING" && p.rule !== "CHECKIN_CONFIRMED")
    .sort((a, b) => new Date(a.releaseAt).getTime() - new Date(b.releaseAt).getTime())[0];

  // At most two short lines under the balance: the most useful facts right now.
  const says: Array<{ Icon: LucideIcon; text: string; warm?: boolean }> = [];
  if (account.state === "set" && account.usableFrom) says.push({ Icon: ShieldCheck, warm: true, text: `Your new account opens for payouts ${formatEat(account.usableFrom)}.` });
  if (recoveryDue > 0) says.push({ Icon: Scale, warm: true, text: `${formatTzs(recoveryDue)} from an earlier refund comes off your next withdrawal.` });
  const others = moving.filter((w) => w.reference !== trip?.reference);
  if (others.length) says.push({ Icon: ArrowUpRight, text: `${formatTzs(others[0].amount)} is also moving to ${readableDestination(others[0].destination)}.` });
  if (!trip && latest?.state === "RETURNED" && at.ready.amount > 0) says.push({ Icon: RotateCcw, warm: true, text: `Your last transfer was not delivered${latest.returnedAt ? ` (${formatEat(latest.returnedAt)})` : ""}. The money is ready again.` });
  if (nextUnlock) says.push({ Icon: Clock3, text: `Next, ${formatTzs(nextUnlock.amount)} ${timeLeft(nextUnlock.releaseAt, now)}.` });
  if (!says.length && !at.ready.count) says.push(at.checking.count
    ? { Icon: Clock3, text: "We are confirming the payment of the guests you checked in." }
    : { Icon: KeyRound, text: "Check in a guest with their code, and their money starts moving here." });

  const stops: Stop<StopKey>[] = [
    { key: "checking", label: "Being checked", Icon: ShieldCheck, ...at.checking },
    ...(at.held.count ? [{ key: "held" as const, label: "On hold", Icon: PauseCircle, held: true, ...at.held }] : []),
    { key: "ready", label: "Ready", Icon: Wallet, strong: true, ...at.ready },
    { key: "moving", label: "On its way", Icon: Banknote, ...at.moving },
    { key: "paid", label: "Paid this month", Icon: CircleCheck, ...at.paid },
  ];
  const shown = open && at[open].count ? open : null;
  const stays = shown ? staysAt(shown, payouts, now) : [];
  const transfers = shown === "moving" ? moving.flatMap(withdrawalItems) : [];

  return (
    <>
      {flow.stale && <p className={css.stale} role="status">These figures may be a little old.<button type="button" onClick={() => void reload()}>Refresh</button></p>}
      {chosen ? <Balances balances={balances} chosen={chosen.key} onChoose={setFrom} /> : null}
      <section id="withdraw" className={css.lead}>
        <div>
          <p className={css.soft}>{chosen ? `Ready for ${readableDestination(chosen.destination)}` : "Ready to withdraw"}</p>
          <p className={css.big}>{formatTzs(chosen ? chosen.ready : at.ready.amount)}</p>
          {says.slice(0, 2).map(({ Icon, text, warm }) => <p key={text} className={css.say} data-warm={warm || undefined}><Icon aria-hidden /> {text}</p>)}
        </div>
        {account.state === "none" && !chosen ? (
          <Link href="/owner/payouts/account" className={css.go}><ShieldCheck aria-hidden /> Add where to be paid</Link>
        ) : (
          <WithdrawPanel
            key={chosen?.key}
            balance={chosen?.key}
            allReady={at.ready.amount}
            readyTotal={chosen ? chosen.ready : at.ready.amount}
            readyCount={chosen ? (chosen.ready > 0 ? at.ready.count : 0) : at.ready.count}
            recoveryDue={recoveryDue}
            dailyLimit={flow.dailyLimit}
            dailyRemaining={flow.dailyRemaining}
            dailyResetAt={flow.dailyResetAt}
            paused={flow.paused}
            destination={chosen ? readableDestination(chosen.destination) : account.state === "set" ? account.label : null}
            onDone={(made) => { if (made) setConfirmed(made); void reload(); }}
          />
        )}
      </section>
      {trip && <PayTrip withdrawal={trip} now={now} onClose={confirmed && !isMoving(trip) ? () => setConfirmed(null) : undefined} />}
      <MoneyLine stops={stops} open={shown} onOpen={setOpen} label="Your money, step by step" />
      {shown ? (
        <section className={css.part}>
          <div className={css.partTop}>
            <h2>{TITLES[shown]}</h2>
            <Link href={shown === "paid" ? "/owner/payouts/history" : "/owner/payouts/in-progress"}>{shown === "paid" ? "All finished payouts" : "All stays"}</Link>
          </div>
          {transfers.length > 0 && <Feed items={transfers} />}
          <ul className={css.rows}>
            {stays.slice(0, SHOWN).map((p) => (
              <PayoutRow key={p.bookingReference} payout={p} now={now}
                part={shown === "moving" ? { of: shown, amount: movingAmount(p) } : shown === "paid" ? { of: shown, amount: Number(p.paidAmount) } : undefined} />
            ))}
          </ul>
        </section>
      ) : (
        <OwnerActivity payouts={payouts} withdrawals={withdrawals} now={now} />
      )}
    </>
  );
}
