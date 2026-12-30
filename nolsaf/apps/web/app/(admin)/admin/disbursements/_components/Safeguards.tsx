"use client";

// What stands between a payout and the payee's wallet today, read from the
// server as it is set now. A limit nobody has set shows in orange.

import Link from "next/link";
import { ArrowRight, ShieldCheck, User, Zap } from "lucide-react";
import DisbursementModal from "./DisbursementModal";
import { ListState } from "./DeskBits";
import { money, shortMoney, type Controls } from "./payoutWords";
import css from "./desk.module.css";

export default function Safeguards({ controls, cause, onRetry, onClose }: { controls: Controls | null; cause?: unknown; onRetry: () => void; onClose: () => void }) {
  const limits = controls ? [
    { name: "Checked more closely from", value: controls.limits.reviewFromTzs },
    { name: "One payout, at most", value: controls.limits.onePayoutTzs },
    { name: "One owner in a day", value: controls.limits.ownerDailyTzs },
    { name: "Any one payee in a day", value: controls.limits.payeeDailyTzs },
    { name: "One batch, at most", value: controls.limits.oneBatchTzs },
  ].sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity)) : [];
  // By square root, so a small limit stays visible beside a very large one.
  const top = Math.max(1, ...limits.map((limit) => limit.value ?? 0));
  const auto = controls?.automatic, used = auto?.dailyCapTzs ? Math.min(100, (auto.usedTodayTzs / auto.dailyCapTzs) * 100) : 0;
  return (
    <DisbursementModal title="Safeguards" subtitle="As they are set right now" icon={<ShieldCheck className="h-5 w-5" />} onClose={onClose}
      footer={<div className={css.row}><Link href="/admin/management/settings#payoutsafeguards" className={css.link}>Open settings<ArrowRight aria-hidden /></Link></div>}>
      {!controls ? <ListState what="safeguards" cause={cause} loading empty={null} onRetry={onRetry} /> : (
        <div className={css.guards}>
          <p className={css.switch} data-off={!controls.sending || undefined}><i aria-hidden /><b>{controls.sending ? "Payouts can reach AzamPay" : "Sending is switched off"}</b></p>
          <div>
            <p className={css.auto} data-off={!auto!.on || undefined}><Zap aria-hidden /><b>{auto!.on ? "Automatic payouts" : "Automatic payouts are off"}</b>{auto!.on ? <span>{money(auto!.usedTodayTzs)} of {shortMoney(auto!.dailyCapTzs ?? 0)} today</span> : null}</p>
            {auto!.on ? <div className={css.meter} aria-hidden><i style={{ width: `${used}%` }} /></div> : null}
          </div>
          <ul className={css.limits}>
            {limits.map(({ name, value }) => (
              <li key={name} data-open={value === null || undefined}>
                <span>{name}</span><b>{value === null ? "No limit set" : money(value)}</b>
                <i aria-hidden style={{ width: value === null ? "100%" : `${Math.max(4, Math.sqrt(value / top) * 100)}%` }} />
              </li>
            ))}
          </ul>
          <p className={css.people}><span aria-hidden><User /><User data-off={!controls.twoPeople || undefined} /></span>{controls.twoPeople ? "Two people: one approves, another releases" : "One person can approve and release"}</p>
        </div>
      )}
    </DisbursementModal>
  );
}
