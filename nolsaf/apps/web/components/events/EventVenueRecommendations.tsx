"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, MapPin, Search, Send } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { PropertyGalleryImage } from "@/components/PropertyPhotoGrid";
import { eventVenueDetailHref, type EventHirePackageKey } from "@/lib/publicEventVenue";
import { tsh } from "./eventHireTypes";
import s from "./event-venue-recommendations.module.css";

export type RecommendedVenue = { slug: string; title: string; location: string; photo?: string | null; package: EventHirePackageKey; total: number; deposit: number };
type Match = RecommendedVenue & { propertyId: number };
const packageName: Record<EventHirePackageKey, string> = { HALF_DAY: "Half day", FULL_DAY: "Full day", EVENING: "Evening" };

function VenueFacts({ venue }: { venue: RecommendedVenue }) {
  return <div className={s.venueRow}>
    {venue.photo && <div className={s.photo}><PropertyGalleryImage src={venue.photo} alt="" sizes="120px" /></div>}
    <div className={s.venue}>
      <strong>{venue.title}</strong>
      <span>{[venue.location, packageName[venue.package]].filter(Boolean).join(" · ")}</span>
      <span><b>{tsh(venue.total)}</b> total{venue.deposit > 0 && ` · ${tsh(venue.deposit)} refundable deposit`}</span>
    </div>
  </div>;
}

export function ClientVenueRecommendations({ venues, note, forPartner = false }: { venues: RecommendedVenue[]; note?: string; forPartner?: boolean }) {
  return <section className={s.panel} aria-label="Recommended venues">
    <header><h3>{forPartner ? "Last recommendations sent" : "Venues your sales partner recommends"}</h3>
      {!forPartner && <p>Choose a venue to review its current rates and request availability.</p>}
    </header>
    {note && <blockquote className={s.note}>{note}</blockquote>}
    <ul className={s.results}>{venues.map(venue => <li key={venue.slug}>
      <VenueFacts venue={venue} />
      <Link className={s.secondary} href={eventVenueDetailHref(venue.slug)}>View venue <ArrowUpRight size={15} aria-hidden /></Link>
    </li>)}</ul>
  </section>;
}

export default function EventVenueRecommendations({ reference, schedule, event, guests, onSent, embedded = false }: {
  reference: string; schedule: string; event?: string; guests: string; onSent: () => void; embedded?: boolean;
}) {
  const [area, setArea] = useState("");
  const [budget, setBudget] = useState("");
  const [note, setNote] = useState("");
  const [results, setResults] = useState<Match[] | null>(null);
  const [picks, setPicks] = useState<number[]>([]);
  const [working, setWorking] = useState<"search" | "send" | null>(null);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const path = `/api/sales/event-requests/${encodeURIComponent(reference)}`;
  const errorText = (cause: any, fallback: string) => cause?.response?.data?.error || fallback;

  return <section className={`${s.panel}${embedded ? ` ${s.embedded}` : ""}`} aria-label="Find alternative venues">
    {!embedded && <header><h3>Find alternative venues</h3><p>{[event, guests, schedule].filter(Boolean).join(" · ")}</p></header>}
    <form className={s.filters} onSubmit={async e => {
      e.preventDefault();
      setWorking("search"); setError(""); setSent(false); setResults(null); setPicks([]);
      try {
        const { data } = await apiClient.get<{ venues: Match[] }>(`${path}/venue-matches`, {
          params: { ...(area.trim() ? { area: area.trim() } : {}), ...(budget ? { budget } : {}) },
        });
        setResults(data.venues);
      } catch (cause) { setError(errorText(cause, "Could not find venues right now.")); }
      finally { setWorking(null); }
    }}>
      <label>Area <input value={area} maxLength={100} placeholder="Any area" onChange={e => setArea(e.target.value)} /></label>
      <label>Max total (TSh) <input value={budget} type="number" min={1} max={1_000_000_000} step={1} placeholder="Any budget" onChange={e => setBudget(e.target.value)} /></label>
      <button className={s.primary} disabled={Boolean(working)}><Search size={16} aria-hidden />{working === "search" ? "Searching…" : "Search venues"}</button>
    </form>
    {results?.length === 0 && <p className={s.feedback} role="status">No available matches in the results. Try a wider area or budget.</p>}
    {results && results.length > 0 && <>
      <p className={s.feedback}><MapPin size={15} aria-hidden /> Select up to three venues. The owner confirms the final availability.</p>
      <ul className={s.results}>{results.map(venue => {
        const picked = picks.includes(venue.propertyId);
        return <li key={venue.propertyId}>
          <VenueFacts venue={venue} />
          <button type="button" className={s.secondary} aria-pressed={picked} aria-label={`${picked ? "Remove" : "Shortlist"} ${venue.title}`}
            disabled={Boolean(working) || (!picked && picks.length >= 3)} onClick={() => {
              setPicks(current => current.includes(venue.propertyId) ? current.filter(id => id !== venue.propertyId) : [...current, venue.propertyId]);
              setSent(false);
            }}>{picked ? <><Check size={15} aria-hidden /> Selected</> : "Shortlist"}</button>
        </li>;
      })}</ul>
      {picks.length > 0 && <form className={s.send} onSubmit={async e => {
        e.preventDefault();
        setWorking("send"); setError("");
        try {
          await apiClient.post(`${path}/recommendations`, { propertyIds: picks, ...(note.trim() ? { note: note.trim() } : {}) });
          setPicks([]); setNote(""); setSent(true); onSent();
        } catch (cause) { setError(errorText(cause, "Could not send recommendations.")); }
        finally { setWorking(null); }
      }}>
        <label>Note for the client (optional)<textarea value={note} maxLength={500} rows={2} onChange={e => setNote(e.target.value)} /></label>
        <button className={s.primary} disabled={Boolean(working)}><Send size={16} aria-hidden />{working === "send" ? "Sending…" : `Send ${picks.length} ${picks.length === 1 ? "venue" : "venues"}`}</button>
      </form>}
    </>}
    {error && <p className={s.error} role="alert">{error}</p>}
    {sent && <p className={s.feedback} role="status"><Check size={16} aria-hidden /> Added to the client’s event request.</p>}
  </section>;
}
