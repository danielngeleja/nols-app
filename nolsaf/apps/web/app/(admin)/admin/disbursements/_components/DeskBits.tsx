"use client";

// Small pieces every payout page shares: a message strip, and what a list shows
// when it is loading, empty or could not be read.

import type { ReactNode } from "react";
import { AlertTriangle, CircleCheck, Loader2, X } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import css from "./desk.module.css";

export const Said = ({ children, onClose }: { children: ReactNode; onClose: () => void }) => (
  <p className={css.said} role="status"><CircleCheck aria-hidden />{children}<button type="button" aria-label="Close message" onClick={onClose}><X aria-hidden /></button></p>
);
export const Why = ({ children }: { children: ReactNode }) => <p className={css.why} role="alert"><AlertTriangle aria-hidden /><span>{children}</span></p>;

export const ListState = ({ cause, loading, what, empty, onRetry }: { cause: unknown; loading: boolean; what: string; empty: ReactNode; onRetry: () => unknown }) =>
  cause ? <PageProblem what={what} title={`The ${what} did not open`} cause={cause} onRetry={onRetry} compact />
    : loading ? <p className={css.empty}><Loader2 className={css.turn} aria-hidden />Reading the {what}</p>
    : <p className={css.empty}>{empty}</p>;

/** A written reason, with how much is still missing. */
export const Reason = ({ label, value, min, max, busy, hint, onChange }: { label: string; value: string; min: number; max: number; busy?: boolean; hint: string; onChange: (value: string) => void }) => {
  const missing = min - value.trim().length;
  return <label><span>{label}</span><textarea rows={3} value={value} maxLength={max} disabled={busy} placeholder={hint} onChange={(event) => onChange(event.target.value)} />{missing > 0 && value ? <small>{missing} more {missing === 1 ? "letter" : "letters"}</small> : null}</label>;
};
