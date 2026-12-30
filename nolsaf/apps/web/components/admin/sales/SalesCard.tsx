"use client";

/**
 * The card every admin Sales page stands in: its name and tabs, one figure that
 * says how things are, a line of stops, and the rows below. Same look as payouts.
 */
import type { ReactNode } from "react";
import { CheckCircle2, CircleAlert, RefreshCw, Search, X, type LucideIcon } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./sales-card.module.css";

export type SalesTab<K extends string> = { key: K; label: string; Icon: LucideIcon; count?: number };

export default function SalesCard<K extends string>({ title, says, tabs, tab, onTab, onRefresh, loading, children }: {
  title: string; says: string; tabs?: SalesTab<K>[]; tab?: K; onTab?: (key: K) => void; onRefresh: () => void; loading: boolean; children: ReactNode;
}) {
  return (
    <div className={pay.card}>
      <header className={pay.top}>
        <div className={css.head}>
          <div><h1>{title}</h1><p>{says}</p></div>
          <button type="button" className={css.fresh} onClick={onRefresh} disabled={loading} aria-label="Refresh" title="Refresh"><RefreshCw className={loading ? pay.spin : undefined} aria-hidden /></button>
        </div>
        {tabs ? <div className={css.tabs} role="tablist" aria-label={`${title} views`}>{tabs.map(({ key, label, Icon, count }) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => onTab?.(key)}><Icon aria-hidden />{label}{count ? <small>{count}</small> : null}</button>)}</div> : null}
      </header>
      {children}
    </div>
  );
}

/** How things are, in one figure, facing the next thing to do. */
export function SalesLead({ label, big, says, warm, children }: { label: string; big: string; says: ReactNode; warm?: boolean; children?: ReactNode }) {
  return (
    <section className={pay.lead} aria-label={label}>
      <div><p className={pay.soft}>{label}</p><p className={pay.big}>{big}</p><p className={pay.say} data-warm={warm || undefined}>{says}</p></div>
      {children ? <div className={css.side}>{children}</div> : null}
    </section>
  );
}

export function Note({ text, bad, onClose }: { text: string; bad?: boolean; onClose?: () => void }) {
  if (!text) return null;
  return <p className={css.note} data-bad={bad || undefined} role={bad ? "alert" : "status"}>{bad ? <CircleAlert aria-hidden /> : <CheckCircle2 aria-hidden />}<span>{text}</span>{onClose ? <button type="button" onClick={onClose}>Close</button> : null}</p>;
}

export function Find({ value, onChange, hint }: { value: string; onChange: (value: string) => void; hint: string }) {
  return (
    <div className={css.find}>
      <Search aria-hidden />
      <input data-field-focus value={value} onChange={(e) => onChange(e.target.value)} placeholder={hint} aria-label={hint} />
      {value ? <button type="button" onClick={() => onChange("")} aria-label="Clear search"><X aria-hidden /></button> : null}
    </div>
  );
}

export const Waiting = ({ label }: { label: string }) => <div className={pay.wait} role="status" aria-label={label}><i /><i /><i /></div>;
export const Dot = ({ tone, children }: { tone?: "good" | "held" | "bad" | "moving"; children: ReactNode }) => <span className={css.dot} data-tone={tone}>{children}</span>;
export const Meter = ({ percent, held }: { percent: number; held?: boolean }) => <span className={css.meter} data-held={held || undefined} aria-hidden><i style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} /></span>;
