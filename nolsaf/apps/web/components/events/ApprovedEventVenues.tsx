"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Armchair, ArrowRight, MapPin, PartyPopper, Search, UsersRound } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { EVENT_TYPES, SPACE_TYPES, tsh } from "@/components/events/eventHireTypes";
import css from "./hired-events.module.css";

export type EventVenue = {
  ref: string; title: string; spaceType?: string | null; capacitySeated?: number | null; capacityStanding?: number | null;
  photo?: string | null; location?: string[]; fromPrice?: number | null; priceLabel?: string | null; eventTypes?: string[];
};
function readable(value: string) {
  const text = value.trim();
  return text === text.toUpperCase() && /[A-Z]/.test(text) ? text.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : text;
}
const placeOf = (parts: string[] = []) => Array.from(new Map(parts.filter(Boolean).map((p) => [p.trim().toLowerCase(), readable(p)])).values()).join(", ");
const spaceOf = (venue: EventVenue) => SPACE_TYPES.find((space) => space.key === venue.spaceType)?.label || "Event space";

/** The owner's approved venues: what each one is, holds and costs. */
export default function ApprovedEventVenues({ items, loading, hasMore, problem, onRetry, onManage }: {
  items: EventVenue[]; loading: boolean; hasMore: boolean; problem: unknown; onRetry: () => unknown; onManage: (ref: string) => void;
}) {
  const [search, setSearch] = useState("");
  const shown = useMemo(() => { const term = search.trim().toLowerCase(); return items.filter((v) => `${v.title} ${placeOf(v.location)} ${spaceOf(v)}`.toLowerCase().includes(term)); }, [items, search]);
  if (problem && !items.length) return <PageProblem what="page" title="Your venues did not open" cause={problem} onRetry={onRetry} compact />;
  if (loading && !items.length) return <div className={pay.wait} role="status" aria-label="Loading your venues"><i /><i /><i /></div>;
  if (!items.length) return <p className={pay.none}>A venue shows here once NoLSAF approves it for events. <Link href="/owner/properties/approved">Go to my properties</Link></p>;
  return (
    <section aria-label="Your event venues">
      <div className={pay.partTop}><h2>{items.length}{hasMore ? "+" : ""} approved {items.length === 1 ? "venue" : "venues"}</h2>
        {items.length > 4 && <label className={css.find}><Search aria-hidden /><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a venue" aria-label="Find a venue" /></label>}</div>
      <ul className={css.venues}>{shown.map((venue) => <VenueRow key={venue.ref} venue={venue} onManage={onManage} />)}</ul>
      {!shown.length && <p className={pay.none}>No venue has that name. <button type="button" className={css.link} onClick={() => setSearch("")}>Show all</button></p>}
      {hasMore && <p className={css.foot}>The latest 100 venues.</p>}
    </section>
  );
}

function VenueRow({ venue, onManage }: { venue: EventVenue; onManage: (ref: string) => void }) {
  const [lost, setLost] = useState<string | null>(null);
  const title = readable(venue.title) || "Event venue", space = spaceOf(venue), place = placeOf(venue.location);
  const events = (venue.eventTypes || []).map((key) => EVENT_TYPES.find((type) => type.key === key)?.label).filter(Boolean);
  return (
    <li>
      <span className={css.venuePhoto}>{venue.photo && venue.photo !== lost ? <Image src={venue.photo} alt={`${space} at ${title}`} fill sizes="(max-width: 760px) 110px, 190px" onError={() => setLost(venue.photo!)} /> : <PartyPopper aria-hidden />}</span>
      <div className={css.venueWhat}>
        <h3>{title}</h3>
        <p>{space}</p>
        {place && <p><MapPin aria-hidden />{place}</p>}
        {events.length > 0 && <p>{events.slice(0, 3).join(", ")}{events.length > 3 ? ` and ${events.length - 3} more` : ""}</p>}
      </div>
      <dl>
        {venue.capacitySeated != null && <div><dt><Armchair aria-hidden />Seated</dt><dd>{venue.capacitySeated.toLocaleString("en-US")}</dd></div>}
        {venue.capacityStanding != null && <div><dt><UsersRound aria-hidden />Standing</dt><dd>{venue.capacityStanding.toLocaleString("en-US")}</dd></div>}
        {venue.fromPrice ? <div data-price><dt>{venue.priceLabel ? `${venue.priceLabel}, from` : "From"}</dt><dd>{tsh(venue.fromPrice)}</dd></div> : null}
      </dl>
      <div className={css.venueActs}><button type="button" className={pay.go} onClick={() => onManage(venue.ref)}>Open its events<ArrowRight aria-hidden /></button><Link className={css.link} href={`/owner/properties/${encodeURIComponent(venue.ref)}/events`}>Rules and prices</Link></div>
    </li>
  );
}
