"use client";

import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Ban, BedDouble, CalendarCheck, ChevronDown, CircleCheck, CircleDashed, CreditCard, FileText, Gift, Mail, Phone, Shield, UserCheck, UserPlus } from "lucide-react";
import type { CustomerStory, StoryAction, StoryStep } from "@/lib/customerStory";
import styles from "./customer-header.module.css";

type Icon = ComponentType<{ className?: string }>;

const STEP_ICONS: Record<StoryStep["key"], Icon> = { joined: UserPlus, contact: Shield, started: CalendarCheck, confirmed: CreditCard, travelled: BedDouble };
const ACTIONS: Record<StoryAction, { label: string; icon: Icon }> = {
  restore: { label: "Restore", icon: UserCheck },
  security: { label: "Check", icon: Shield },
  attempts: { label: "See payment", icon: CreditCard },
  karibu: { label: "Review", icon: Gift },
  call: { label: "Call", icon: Phone },
  email: { label: "Email", icon: Mail },
};

export type CustomerTab = { key: string; label: string; icon: Icon; count: number | null; total: number | null; alert?: boolean };

type Props = {
  name: string;
  /** Shown only when this is not a plain customer. */
  roles: string | null;
  email: string | null;
  phone: string | null;
  emailConfirmed: boolean;
  phoneConfirmed: boolean;
  canCall: boolean;
  suspended: boolean;
  story: CustomerStory;
  statementHref: string;
  onAction: (action: "restore" | "suspend" | "security" | "attempts" | "karibu") => void;
  open: boolean;
  onOpen: () => void;
  details: ReactNode;
  tabs: CustomerTab[];
  tab: string;
  onTab: (key: string) => void;
  filtered: boolean;
};

const contact = (label: string, value: string | null, ok: boolean) => (
  <span className={ok ? styles.ok : undefined} title={!value ? `No ${label.toLowerCase()} on file` : `${label} ${ok ? "confirmed" : "not confirmed"}`}>
    {ok ? <CircleCheck aria-hidden /> : <CircleDashed aria-hidden />}
    {value ? label : `No ${label.toLowerCase()}`}
    {value && <span className="sr-only">{ok ? " confirmed" : " not confirmed"}</span>}
  </span>
);

/** Who, what is happening, what to do, joined to the tabs below. */
export default function CustomerHeader(p: Props) {
  const { steps, stop, line, alert, action } = p.story;
  const main = action ? ACTIONS[action] : null;
  const MainIcon = main?.icon;
  const mainBody = main && MainIcon ? <><MainIcon />{main.label}</> : null;
  const initials = p.name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";

  return (
    <header className={styles.head}>
      <div className={styles.parts}>
        <div className={styles.who}>
          <Link href="/admin/users/list" className={styles.back} aria-label="All customers" title="All customers"><ArrowLeft aria-hidden /></Link>
          <span className={styles.face} data-off={p.suspended || undefined} aria-hidden>{initials}</span>
          <div className={styles.name}>
            <h1 title={p.name}>{p.name}</h1>
            <div className={styles.contacts}>
              {p.roles && <span className={styles.role} title={p.roles}>{p.roles}</span>}
              {contact("Phone", p.phone, p.phoneConfirmed)}
              {contact("Email", p.email, p.emailConfirmed)}
            </div>
          </div>
          <button type="button" className={styles.more} aria-expanded={p.open} aria-controls="customer-details" aria-label={p.open ? "Hide details" : "Show details"} title={p.open ? "Hide details" : "Show details"} onClick={p.onOpen}><ChevronDown aria-hidden /></button>
        </div>

        <div className={styles.now}>
          <ol className={styles.road}>
            {steps.map((step, i) => {
              const StepIcon = STEP_ICONS[step.key];
              // The road is walked only between two steps that both happened.
              return (
                <li key={step.key} title={step.label} data-done={step.done || undefined} data-stop={stop === step.key || undefined} data-walked={(i > 0 && step.done && steps[i - 1].done) || undefined}>
                  <StepIcon /><span className="sr-only">{step.label}</span>
                </li>
              );
            })}
          </ol>
          <p data-alert={alert || undefined}>{line}</p>
        </div>

        <div className={styles.act}>
          {action === "call" ? <a className={styles.main} href={`tel:${p.phone}`}>{mainBody}</a>
            : action === "email" ? <a className={styles.main} href={`mailto:${p.email}`}>{mainBody}</a>
            : action ? <button type="button" className={styles.main} onClick={() => p.onAction(action)}>{mainBody}</button> : null}
          <div className={styles.small}>
            {p.canCall && p.phone && action !== "call" && <a href={`tel:${p.phone}`} aria-label="Call" title="Call"><Phone aria-hidden /></a>}
            {p.email && action !== "email" && <a href={`mailto:${p.email}`} aria-label="Email" title="Email"><Mail aria-hidden /></a>}
            <Link href={p.statementHref} aria-label="Statement" title="Statement"><FileText aria-hidden /></Link>
            {!p.suspended && <button type="button" className={styles.ban} aria-label="Suspend" title="Suspend" onClick={() => p.onAction("suspend")}><Ban aria-hidden /></button>}
          </div>
        </div>
      </div>

      <div id="customer-details" hidden={!p.open} className={styles.details}>{p.open && p.details}</div>

      <div className={styles.tabs} role="tablist" aria-label="Customer records">
        {p.tabs.map((entry) => {
          const TabIcon = entry.icon;
          const narrowed = p.filtered && entry.total !== null && entry.total !== entry.count;
          const empty = entry.count === 0 && !narrowed;
          return (
            <button key={entry.key} type="button" role="tab" aria-selected={p.tab === entry.key} data-empty={empty || undefined} data-alert={entry.alert || undefined} onClick={() => p.onTab(entry.key)}>
              <TabIcon />{entry.label}
              {entry.count !== null && !empty && <b title={narrowed ? `${entry.count} of ${entry.total} match the current filters` : undefined}>{entry.count}{narrowed && `/${entry.total}`}</b>}
            </button>
          );
        })}
      </div>
    </header>
  );
}
