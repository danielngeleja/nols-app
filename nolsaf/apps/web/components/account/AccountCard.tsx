"use client";

// The guest's side of the workspace, in the same shape as the owner's payouts: one card, its name and
// tabs joined to it, one figure facing its button, and a line of stops to touch.

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { AccountTabs } from "./AccountNav";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./account-card.module.css";

export default function AccountCard({ title, says, face, side, children }: { title: string; says: ReactNode; face?: ReactNode; side?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`${pay.card} ${css.card}`}>
      <header className={pay.top}>
        <div className={css.me}>{face}<div><h1 id="account-name">{title}</h1><div className={css.says}>{says}</div></div>{side ? <div className={css.beside}>{side}</div> : null}</div>
        <AccountTabs className={pay.tabs} />
      </header>
      {children}
    </div>
  );
}

/** One figure, what it means, and the way to act on it. */
export function CardLead({ label, big, says, children }: { label: string; big: string; says: Array<{ text: string; warm?: boolean }>; children: ReactNode }) {
  return (
    <section className={pay.lead} aria-label={label}>
      <div><p className={pay.soft}>{label}</p><p className={pay.big}>{big}</p>{says.map(({ text, warm }) => <p key={text} className={pay.say} data-warm={warm || undefined}>{text}</p>)}</div>
      <div className={css.acts}>{children}</div>
    </section>
  );
}
export const Go = ({ href, main, children }: { href: string; main?: boolean; children: ReactNode }) => <Link href={href} className={main ? pay.go : pay.ghost}>{children}</Link>;

/** Something worth keeping near the card without taking its room: one line that opens. */
export function Fold({ Icon, title, note, warm, open = false, children }: { Icon: LucideIcon; title: string; note?: string; warm?: boolean; open?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  return (
    <section className={pay.part}>
      <button type="button" className={css.fold} aria-expanded={shown} onClick={() => setShown(!shown)}><Icon aria-hidden /><b>{title}</b>{note ? <span data-warm={warm || undefined}>{note}</span> : null}<ChevronDown aria-hidden /></button>
      {shown ? children : null}
    </section>
  );
}
