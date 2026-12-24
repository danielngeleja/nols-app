"use client";

import { AlertCircle, BedDouble, Building2, ExternalLink, Phone, Share2, ShieldCheck, Users } from "lucide-react";
import { CROWDS, FROMS, KINDS, OWN_STAYS, PROOFS, TIES, wordFor } from "@/lib/eventApplication";
import type { PartnerApplication } from "./model";
import css from "./application.module.css";

/** What the partner answered, beside the form, so the event can be checked before it is published. */
export default function ApplicationCard({ eventKey, application: a }: { eventKey: string; application: PartnerApplication }) {
  const mail = a.organiserContact.includes("@"), phone = a.organiserContact.replace(/[^\d+]/g, "");
  const proof = a.hasPhoto ? `/api/admin/sales/events/${eventKey}/proof` : a.proofUrl;
  return (
    <section className={css.card} aria-label="What the partner answered">
      <h3>The partner&apos;s application<small>How they know it: &quot;{wordFor(TIES, a.tie)}&quot;</small></h3>
      <ul>
        <li><Building2 aria-hidden /><b>{a.organiser}</b><span>{wordFor(KINDS, a.kind)}</span></li>
        <li><Phone aria-hidden /><b>{mail || phone ? <a href={mail ? `mailto:${a.organiserContact.trim()}` : `tel:${phone}`}>{a.organiserContact}</a> : a.organiserContact}</b><span>Call before you publish</span></li>
        <li><ShieldCheck aria-hidden /><b>{proof ? <a href={proof} target="_blank" rel="noopener noreferrer nofollow">Open the {wordFor(PROOFS, a.proofKind).toLowerCase()} <ExternalLink aria-hidden /></a> : "No proof kept"}</b><span>Proof</span></li>
        <li><Users aria-hidden /><b>{wordFor(CROWDS, a.crowd)} people</b><span>From {wordFor(FROMS, a.guestsFrom).toLowerCase()}, {a.nights === 1 ? "1 night" : a.nights === 4 ? "4 nights or more" : `${a.nights} nights`}</span></li>
        <li><BedDouble aria-hidden /><b>{a.ownStaysNear ? `${a.ownStaysNear} of their stays near it` : "None of their stays near it"}</b><span>They said: &quot;{wordFor(OWN_STAYS, a.ownStays)}&quot;</span></li>
        <li><Share2 aria-hidden /><b>{a.sharePlan}</b><span>How they will share it</span></li>
      </ul>
      {a.doubts.length ? <div className={css.doubts}>{a.doubts.map((doubt) => <p key={doubt}><AlertCircle aria-hidden />{doubt}</p>)}</div> : null}
    </section>
  );
}
