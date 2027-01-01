"use client"

import type { CSSProperties, ReactNode } from "react"
import Link from "next/link"
import { Check, type LucideIcon } from "lucide-react"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import css from "./security.module.css"

/** The card around a security page, unless the page it stands in already is one. */
export const Frame = ({ bare, children }: { bare?: boolean; children: ReactNode }) => (bare ? <>{children}</> : <div className={pay.card}>{children}</div>)
export const Wait = ({ label }: { label: string }) => <div className={pay.wait} role="status" aria-label={label}><i /><i /><i /></div>

/** One big answer, what it means, and the way to act on it. */
export function Lead({ label, big, says, warm, children }: { label: string; big: string; says: ReactNode; warm?: boolean; children?: ReactNode }) {
  return (
    <section className={pay.lead} aria-label={label}>
      <div><p className={pay.soft}>{label}</p><p className={pay.big}>{big}</p><p className={pay.say} data-warm={warm || undefined}>{says}</p></div>
      {children ? <div className={css.main}>{children}</div> : null}
    </section>
  )
}

export type Step = { name: string; text: string; Icon: LucideIcon; href?: string; held?: boolean; strong?: boolean; done?: boolean; later?: boolean }
/** Steps on one line. With an address, a step leads to its own page. */
export function StepLine({ steps, label, upToDone }: { steps: Step[]; label: string; /** Nothing leads on by itself: green only joins the steps that are done from the start. */ upToDone?: boolean }) {
  // Where some steps are still to come, the line is green only as far as things have gone.
  const ahead = steps.findIndex((step) => step.later || (upToDone && !step.done)), part = ahead < 0 ? (steps.every((step) => step.done) ? 100 : null) : (Math.max(0, ahead - 1) / (steps.length - 1)) * 100
  return (
    <div className={pay.road} role="group" aria-label={label} style={{ "--stops": steps.length } as CSSProperties}>
      <i className={pay.rail} style={part == null ? undefined : { background: `linear-gradient(90deg, #02665e ${part}%, #dbe6e2 ${part}%)` }} aria-hidden />
      {steps.map(({ name, text, Icon, href, held, strong, done, later }) => {
        const inside = <><i aria-hidden>{done ? <Check /> : <Icon />}</i><b>{name}</b><span>{text}</span></>
        const look = { "data-on": !later || undefined, "data-later": later || undefined, "data-held": held || undefined, "data-strong": strong || undefined, "data-done": done || undefined }
        return href ? <Link key={name} href={href} className={`${pay.stop} ${css.still} ${css.link}`} {...look}>{inside}</Link> : <div key={name} className={`${pay.stop} ${css.still}`} {...look}>{inside}</div>
      })}
    </div>
  )
}

export function Part({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return <section className={pay.part} aria-label={title}><div className={pay.partTop}><h2>{title}</h2>{side ? <span>{side}</span> : null}</div>{children}</section>
}
export const Ways = ({ children }: { children: ReactNode }) => <ul className={css.ways}>{children}</ul>
/** One line of a list: what it is, a few words, and its button or switch. */
export function Way({ Icon, name, tag, text, warm, on, side, children }: { Icon: LucideIcon; name: ReactNode; tag?: string; text: ReactNode; warm?: boolean; on?: boolean; side?: ReactNode; children?: ReactNode }) {
  return (
    <li data-on={on || undefined} data-warm={warm || undefined}>
      <div className={css.way}><i aria-hidden><Icon /></i><div className={css.words}><b>{name}{tag ? <em>{tag}</em> : null}</b><span>{text}</span></div>{side}</div>
      {children}
    </li>
  )
}
export function Switch({ on, busy, onChange, label }: { on: boolean; busy?: boolean; onChange: (next: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => onChange(!on)} className={css.switch}><i /></button>
}
export const Said = ({ text, bad }: { text: string; bad?: boolean }) => <p className={bad ? css.wrong : css.good} role={bad ? "alert" : "status"}>{bad ? null : <Check aria-hidden />}{text}</p>
