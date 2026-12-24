"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, BedDouble, CalendarHeart, Check, Loader2, Mail, MapPin, MessageCircle, Phone, Search, Sparkles } from "lucide-react";
import SalesDialog, { dialogPrimary, dialogSecondary } from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { INTEREST, dial, failure, initials, origin, when, type VisitPartner, type VisitRequest } from "./model";
import css from "./visits.module.css";

const PRODUCTS = [["MARKETPLACE", "Bookings"], ["NRMS", "NRMS"], ["NRMS_AND_MARKETPLACE", "Both"]] as const;
const REASONS = ["Could not reach the owner", "Not a real property", "Already asked before", "Changed their mind"];
/** Fewer than this are read faster than searched. */
const SEARCH_FROM = 7;

const fits = (p: VisitPartner) => (p.knows ? "Already working with this owner" : p.sent ? "Their event link brought this owner" : `${p.region ?? "No region"}, ${p.toCall ? `${p.toCall} still to call` : "free now"}`);

/** The same ticks the partner sees on the lead. */
function Done({ progress: p }: { progress: NonNullable<VisitRequest["progress"]> }) {
  const called = Boolean(p.calledAt) || p.stage === "CALLED";
  return (
    <div className={css.done}>
      <ul>{([["Called", called, p.calledAt, p.late ? "Not reached after 48 hours" : "Not yet"], ["Followed up", Boolean(p.followedUpAt), p.followedUpAt, p.nextAt ? `Next ${when(p.nextAt)}` : "Not yet"], ["Visited", Boolean(p.visitedAt), p.visitedAt, "Not yet"]] as const).map(([name, ok, at, open]) => <li key={name} data-done={ok || undefined} data-late={(name === "Called" && !ok && p.late) || undefined}><i aria-hidden>{ok ? <Check /> : null}</i><b>{name}</b><small>{at ? when(at) : ok ? "Done" : open}</small></li>)}</ul>
      {p.last ? <p><b>{p.last.text}</b>Partner&apos;s last note, {when(p.last.at)}</p> : null}
    </div>
  );
}

export default function VisitDialog({ request: r, onClose, onDone }: { request: VisitRequest; onClose: () => void; onDone: (said: string) => void }) {
  const waiting = r.status === "NEW";
  const [partners, setPartners] = useState<VisitPartner[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [find, setFind] = useState("");
  const [product, setProduct] = useState<string>(PRODUCTS.some(([value]) => value === r.interest) ? r.interest : "NRMS_AND_MARKETPLACE");
  const [ending, setEnding] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/admin/sales/visit-requests/${r.ref}`;

  useEffect(() => {
    if (!waiting) return;
    let gone = false;
    apiClient.get<{ partners: VisitPartner[] }>(`${url}/partners`).then(({ data }) => {
      if (gone) return;
      setPartners(data.partners);
      // Only a real fit is chosen beforehand: they know the owner, or work in the same region.
      if (data.partners[0]?.knows || data.partners[0]?.sent || data.partners[0]?.near) setChosen(data.partners[0].code);
    }).catch((cause) => { if (!gone) { setPartners([]); setError(failure(cause)); } });
    return () => { gone = true; };
  }, [url, waiting]);

  const act = async (path: string, body: object, said: (data: any) => string) => {
    setBusy(true); setError("");
    try { onDone(said((await apiClient.post(`${url}/${path}`, body)).data)); } catch (cause) { setError(failure(cause)); setBusy(false); }
  };
  const who = partners?.find((p) => p.code === chosen);
  const word = find.trim().toLowerCase();
  const shown = partners?.filter((p) => !word || `${p.name} ${p.code} ${p.region ?? ""}`.toLowerCase().includes(word)) ?? [];
  const give = () => who && void act("assign", { agentCode: who.code, product }, (data) => `${r.propertyName} was given to ${who.name}${data?.linkedExisting ? ", who already had it" : data?.possibleDuplicate ? ". It may be a duplicate" : ""}`);
  const phone = dial(r.contactPhone);

  return (
    <SalesDialog title={r.propertyName} note={`${r.ref}, asked ${when(r.createdAt)}`} onClose={onClose} footer={!waiting ? undefined : ending ? (
      <>
        <button type="button" className={`${dialogSecondary} mr-auto`} disabled={busy} onClick={() => { setEnding(false); setError(""); }}><ArrowLeft className="h-4 w-4" aria-hidden />Back</button>
        <button type="button" className={dialogPrimary} disabled={busy || reason.trim().length < 3} onClick={() => void act("close", { reason: reason.trim() }, () => `${r.propertyName} was closed`)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Close request</button>
      </>
    ) : (
      <>
        <button type="button" className={`${dialogSecondary} mr-auto`} disabled={busy} onClick={() => { setEnding(true); setError(""); }}>No visit needed</button>
        <button type="button" className={dialogPrimary} disabled={busy || !who} onClick={give}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}{who ? `Give it to ${who.name.split(/\s+/)[0]}` : "Choose a partner"}</button>
      </>
    )}>
      <div className={css.box}>
        <div className={css.person}>
          <i aria-hidden>{initials(r.contactName)}</i>
          <p><b>{r.contactName}</b><small>{r.contactPhone}</small></p>
          <nav aria-label="Reach the owner"><a href={`tel:+${phone}`} aria-label="Call"><Phone aria-hidden /></a><a href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp"><MessageCircle aria-hidden /></a>{r.contactEmail ? <a href={`mailto:${r.contactEmail}`} aria-label={`Email ${r.contactEmail}`}><Mail aria-hidden /></a> : null}</nav>
        </div>
        <ul className={css.facts}>
          <li><BedDouble aria-hidden /><b>{[r.propertyType, r.estimatedRooms ? `${r.estimatedRooms} ${r.estimatedRooms === 1 ? "room" : "rooms"}` : ""].filter(Boolean).join(", ") || "Not said"}</b></li>
          <li><MapPin aria-hidden /><b>{r.location}</b></li>
          <li><Sparkles aria-hidden /><b>{INTEREST[r.interest] ?? r.interest}</b></li>
          {r.from ? <li><CalendarHeart aria-hidden /><b>{origin(r)}</b></li> : null}
        </ul>
        {r.message ? <blockquote>{r.message}</blockquote> : null}

        {!waiting && r.progress ? <Done progress={r.progress} /> : null}
        {!waiting ? (
          <p className={css.told}>{r.status === "CLOSED" ? <><b>{r.closedReason}</b>Closed {when(r.closedAt)}</> : <><b>{r.assignedTo?.name}, {r.assignedTo?.code}</b>Given by {r.assignedByRole === "REGION_LEAD" ? "the regional lead" : "an admin"}, {when(r.assignedAt)}</>}</p>
        ) : ending ? (
          <fieldset className={css.ending}>
            <legend>Why is no visit needed?</legend>
            <div>{REASONS.map((text) => <button key={text} type="button" aria-pressed={reason === text} onClick={() => setReason(reason === text ? "" : text)}>{text}</button>)}</div>
            <input aria-label="Another reason" placeholder="Or write another reason" maxLength={300} value={REASONS.includes(reason) ? "" : reason} onChange={(e) => setReason(e.target.value)} />
          </fieldset>
        ) : (
          <>
            <div className={css.head}><h3>Who should go?</h3>{partners && partners.length >= SEARCH_FROM ? <label><Search aria-hidden /><input aria-label="Find a partner" placeholder="Find a partner" value={find} onChange={(e) => setFind(e.target.value)} /></label> : null}</div>
            {!partners ? <p className={css.wait}><Loader2 aria-hidden />Finding who is near</p>
              : !shown.length ? <p className={css.wait}>{word ? "Nobody by that name" : "No active partner with a current agreement"}</p>
                : (
                  <div role="radiogroup" aria-label="Who should go?" className={css.partners}>
                    {shown.map((p) => <label key={p.code}><input type="radio" name="partner" value={p.code} checked={chosen === p.code} onChange={() => { setChosen(p.code); setError(""); }} /><i aria-hidden><span>{initials(p.name)}</span><Check /></i><p><b>{p.name}</b><small>{fits(p)}</small></p>{p === partners[0] && (p.knows || p.sent || p.near) ? <em>Best fit</em> : null}</label>)}
                  </div>
                )}
            <div className={css.about} role="group" aria-label="What to talk about"><span>To talk about</span><div>{PRODUCTS.map(([value, name]) => <button key={value} type="button" aria-pressed={product === value} onClick={() => setProduct(value)}>{name}</button>)}</div></div>
          </>
        )}
        {error ? <p className={css.error} role="alert">{error}</p> : null}
      </div>
    </SalesDialog>
  );
}
