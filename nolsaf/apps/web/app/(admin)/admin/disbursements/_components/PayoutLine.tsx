"use client";

// The way a payout travels, drawn as one pipe. The money standing at each stop
// is written on it. Two gates belong to people: approving, and releasing with a
// code. The automatic lane passes over both, under its daily limit. The last
// gate is the switch that lets anything reach AzamPay at all.

import type { CSSProperties } from "react";
import { KeyRound, Lock, UserCheck, Zap } from "lucide-react";
import { FlowWords, type FlowStop } from "@/components/admin/DeskFlow";
import { shortMoney, type Controls } from "./payoutWords";
import css from "./payout-line.module.css";

export type LineStop = Omit<FlowStop, "level"> & { status: string; amount: number; count: number };

const at = (percent: number) => ({ left: `${percent}%` }) as CSSProperties;

export default function PayoutLine({ stops, controls, onControls }: { stops: LineStop[]; controls: Controls | null; onControls: () => void }) {
  const each = 100 / stops.length, middle = (i: number) => (i + 0.5) * each, after = (i: number) => (i + 1) * each;
  const asked = stops[0].count > 0, toRelease = Boolean(stops[2].need), auto = controls?.automatic, sending = controls?.sending !== false;
  const used = auto?.dailyCapTzs ? Math.min(1, auto.usedTodayTzs / auto.dailyCapTzs) : 0;
  return (
    <div className={css.line}>
      <div className={css.scene}>
        <i className={css.pipe} data-cut={!sending || undefined} style={{ "--cut": `${after(3)}%` } as CSSProperties} aria-hidden />
        <i className={css.lane} data-off={auto && !auto.on ? true : undefined} style={{ left: `${middle(1)}%`, right: `${100 - middle(3)}%` }} aria-hidden />
        <button type="button" className={css.auto} data-off={auto && !auto.on ? true : undefined} style={at(middle(2))} onClick={onControls}>
          <Zap aria-hidden />
          {!auto ? "Safeguards" : !auto.on ? "Automatic is off" : <>Automatic<u aria-hidden><i style={{ width: `${used * 100}%` }} /></u><b>{shortMoney(auto.usedTodayTzs)}</b> of {shortMoney(auto.dailyCapTzs ?? 0)} today</>}
        </button>
        {stops.map(({ status, Icon, count, amount, need, on }, i) => (
          <span key={status} className={css.stop} data-need={need || undefined} data-on={on || undefined} data-full={count > 0 || undefined} data-end={i === stops.length - 1 || undefined} style={at(middle(i))} aria-hidden>
            <i><Icon /></i>{count > 0 && i < stops.length - 1 ? <b>{shortMoney(amount)}</b> : null}
          </span>
        ))}
        <span className={css.gate} data-shut={asked || undefined} style={at(after(0))} title={asked ? "Waiting for an admin to approve" : "An admin approves here"}><UserCheck aria-hidden /></span>
        <span className={css.gate} data-shut={toRelease || undefined} style={at(after(2))} title={toRelease ? "Waiting for an admin to release with a code" : "An admin releases a batch with a code here"}><KeyRound aria-hidden /></span>
        {!sending ? <span className={css.gate} data-shut style={at(after(3))} title="Sending to AzamPay is switched off"><Lock aria-hidden /></span> : null}
      </div>
      <FlowWords stops={stops} />
    </div>
  );
}
