"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import PageProblem from "@/components/ui/PageProblem";
import { PayoutRow } from "@/components/owner-payouts/PayoutList";
import { Filters, More, Wait } from "@/components/owner-payouts/parts";
import { formatTzs, useNow, useOwnerPayouts, type PayoutStage } from "@/components/owner-payouts/shared";
import css from "@/components/owner-payouts/owner-payouts.module.css";

const FILTERS: Array<{ key: string; label: string; none: string; stages: PayoutStage[] }> = [
  { key: "all", label: "All", none: "", stages: ["UNLOCKING", "WAITING", "READY", "ON_HOLD", "PROCESSING", "SENDING", "UNDER_REVIEW"] },
  { key: "checking", label: "Being checked", none: "No stay is being checked right now.", stages: ["UNLOCKING", "WAITING"] },
  { key: "ready", label: "Ready", none: "No money is ready right now.", stages: ["READY"] },
  { key: "moving", label: "On its way", none: "Nothing is on its way right now.", stages: ["PROCESSING", "SENDING", "UNDER_REVIEW"] },
  { key: "hold", label: "On hold", none: "Nothing is on hold.", stages: ["ON_HOLD"] },
];

export default function PayoutsInProgressPage() {
  const { payouts, enabled, loading, error, reload } = useOwnerPayouts();
  const now = useNow();
  const [filter, setFilter] = useState("all");
  const [shown, setShown] = useState(20);

  const selected = FILTERS.find((f) => f.key === filter) ?? FILTERS[0];
  const rows = useMemo(
    () => payouts.filter((p) => selected.stages.includes(p.stage))
      .sort((a, b) => new Date(b.releaseAt).getTime() - new Date(a.releaseAt).getTime()),
    [payouts, selected]
  );

  if (loading) return <Wait />;
  if (error) return <PageProblem what="page" title="Your payouts did not open" kind="offline" onRetry={reload} />;
  if (!enabled) {
    return <p className={css.none}>Your stays are paid by claim right now. <Link href="/owner/payouts/older-claims">Open your claims</Link></p>;
  }

  return (
    <section>
      <div className={css.partTop}>
        <Filters items={FILTERS.map((f) => ({ ...f, count: payouts.filter((p) => f.stages.includes(p.stage)).length }))}
          on={selected.key} onPick={(key) => { setFilter(key); setShown(20); }} />
        <span><b>{formatTzs(rows.reduce((t, p) => t + (Number(p.amount) || 0), 0))}</b> here</span>
      </div>
      {rows.length === 0 ? (
        <p className={css.none}>{selected.none || "Nothing is waiting. When you check in a guest with their code, the stay appears here."}</p>
      ) : (
        <ul className={css.rows}>
          {rows.slice(0, shown).map((p) => <PayoutRow key={p.bookingReference} payout={p} now={now} />)}
        </ul>
      )}
      <More shown={shown} total={rows.length} onMore={() => setShown((n) => n + 20)} />
    </section>
  );
}
