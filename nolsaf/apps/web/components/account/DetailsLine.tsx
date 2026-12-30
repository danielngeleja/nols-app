"use client";

import type { ReactNode } from "react";
import { Check, type LucideIcon } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./account-card.module.css";

export type Detail<K extends string> = { key: K; label: string; Icon: LucideIcon; ok: boolean; said: string; body: ReactNode };

/** What NoLSAF knows about the guest, as stops on the house line. Orange is still missing; touch a stop to see or change it. */
export default function DetailsLine<K extends string>({ details, open, onOpen }: { details: Detail<K>[]; open: K | null; onOpen: (key: K | null) => void }) {
  const shown = details.find((one) => one.key === open);
  return (
    <>
      <div className={`${pay.road} ${css.details}`} role="group" aria-label="Your details" style={{ "--stops": details.length } as React.CSSProperties}>
        <i className={pay.rail} aria-hidden />
        {details.map(({ key, label, Icon, ok, said }) => (
          <button key={key} type="button" className={pay.stop} aria-pressed={open === key} data-on data-held={!ok || undefined} onClick={() => onOpen(open === key ? null : key)}>
            <i aria-hidden><Icon />{ok ? <em><Check /></em> : null}</i><b>{label}</b><span>{said}</span>
          </button>
        ))}
      </div>
      {shown ? <div className={css.detail} data-warm={!shown.ok || undefined}>{shown.body}</div> : null}
    </>
  );
}
