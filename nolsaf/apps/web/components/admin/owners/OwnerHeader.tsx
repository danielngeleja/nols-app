"use client";

// Who the owner is, and one line showing how far they have come: account,
// identity, places, NRMS and payments. Orange waits for an admin.

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, CalendarDays, Check, CircleAlert, IdCard, Mail, Phone, Printer, Radar, UserCheck, Wallet, type LucideIcon } from "lucide-react";
import { phoneCell } from "@/lib/ownersSheet";
import css from "@/components/admin/desk-header.module.css";

type Facts = {
  name: string | null; email: string | null; phone: string | null; joined: string; suspended: boolean; kyc: string | null; places: number;
  nrms: { active: boolean; since: string | null; count: number } | null; payments: { active: boolean; since: string | null; stage: string | null; merchant: string | null } | null;
};
type Step = { key: string; colour: string; Icon: LucideIcon; name: string; says: string; more?: string | null; state: "done" | "wait" | "need" };

export function stepsOf(owner: Facts): Step[] {
  const { nrms, payments, kyc } = owner;
  return [
    { key: "account", colour: "green", Icon: UserCheck, name: "Account", says: owner.suspended ? "Suspended" : "Active", state: owner.suspended ? "need" : "done" },
    { key: "identity", colour: "blue", Icon: IdCard, name: "Identity", says: kyc === "APPROVED_KYC" ? "Approved" : kyc === "PENDING_KYC" ? "To check" : kyc === "REJECTED_KYC" ? "Rejected" : "Not sent", state: kyc === "APPROVED_KYC" ? "done" : kyc === "PENDING_KYC" || kyc === "REJECTED_KYC" ? "need" : "wait" },
    { key: "places", colour: "olive", Icon: Building2, name: "Places", says: owner.places ? `${owner.places} listed` : "None yet", state: owner.places ? "done" : "wait" },
    { key: "nrms", colour: "clay", Icon: Radar, name: "NRMS", says: !nrms ? "Not read" : nrms.active ? `On in ${nrms.count}` : "Off", more: nrms?.active && nrms.since ? `since ${nrms.since}` : null, state: nrms?.active ? "done" : "wait" },
    // Running NRMS with no way to be paid is worth a call.
    { key: "payments", colour: "stone", Icon: Wallet, name: "Payments", says: !payments ? "Not read" : payments.active ? "Ready" : payments.stage ? "In setup" : "None", more: payments?.active ? payments.merchant || (payments.since ? `since ${payments.since}` : null) : payments?.stage ?? null, state: payments?.active ? "done" : nrms?.active && payments && !payments.stage ? "need" : "wait" },
  ];
}

export default function OwnerHeader({ owner, statement, children }: { owner: Facts; statement: string; children?: ReactNode }) {
  const name = owner.name?.trim() || "Name not set", phone = phoneCell(owner.phone);
  const letters = (owner.name || owner.email || "?").trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("") || "?";
  return (
    <header className={css.head}>
      <div className={css.top}>
        <Link href="/admin/owners" className={css.back} aria-label="Back to owners" title="Back to owners"><ArrowLeft aria-hidden /></Link>
        <span className={css.face} data-off={owner.suspended || undefined} aria-hidden>{letters}</span>
        <div className={css.who}>
          <h1>{name}</h1>
          <p>
            {owner.email ? <span><Mail aria-hidden />{owner.email}</span> : null}
            {phone ? <span data-wrong={phone.wrong || undefined} title={phone.wrong ? "This number has the wrong length" : undefined}><Phone aria-hidden />{phone.text}</span> : null}
            <span><CalendarDays aria-hidden />Joined {owner.joined}</span>
          </p>
        </div>
        <Link href={statement} className={css.statement} title="Open a printable statement for this owner"><Printer aria-hidden />Statement</Link>
        {children}
      </div>
      <ol className={css.path} aria-label="How far this owner has come">
        {stepsOf(owner).map(({ key, colour, Icon, name: step, says, more, state }) => (
          <li key={key} data-colour={colour} data-state={state}>
            <i aria-hidden><Icon />{state === "wait" ? null : <em>{state === "done" ? <Check /> : <CircleAlert />}</em>}</i>
            <span><small>{step}</small><b>{says}</b>{more ? <small className={css.more} title={more}>{more}</small> : null}</span>
          </li>
        ))}
      </ol>
    </header>
  );
}
