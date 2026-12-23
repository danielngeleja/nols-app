import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { eventDays, placesLine, shortDay, type EventBasics } from "@/lib/eventStays";
import { OG_IMAGE, SITE_URL } from "@/lib/seo";
import css from "./events.module.css";

const title = "Stays for marathons, matches and festivals";
const description = "Upcoming events and the stays near each venue. Pick your nights and book a room close to the start.";
const url = `${SITE_URL}/public/events`;

async function loadEvents(): Promise<EventBasics[]> {
  try {
    const response = await fetch(new URL("/api/public/event-stays", process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000"), { cache: "no-store" });
    return response.ok ? ((await response.json()).items as EventBasics[]) : [];
  } catch {
    return [];
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const events = await loadEvents();
  return {
    title, description, alternates: { canonical: url }, ...(events.length ? {} : { robots: { index: false } }),
    openGraph: { type: "website", siteName: "NoLSAF", title: `NoLSAF | ${title}`, description, url, images: [OG_IMAGE] },
  };
}

export default async function EventsPage() {
  const events = await loadEvents();
  return (
    <main className={`header-offset ${css.page}`}>
      <div className="public-container">
        <h1>Stays for the big days</h1>
        <p className={css.lead}>Marathons, matches and festivals, with the rooms closest to each venue.</p>
        {events.length ? (
          <ol className={css.line}>
            {events.map((event) => {
              const [date, month] = event.startsOn ? shortDay(event.startsOn).split(" ") : [];
              return (
                <li key={event.slug}>
                  <Link href={`/public/events/${event.slug}`}>
                    <span className={css.when}>{date ? <><b>{date}</b>{month} {event.startsOn!.slice(0, 4)}</> : <em>To be announced</em>}</span>
                    <span className={css.what}><strong>{event.name}</strong><small>{placesLine(event.places)}</small><small>{eventDays(event)}</small></span>
                    <ArrowRight aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ol>
        ) : <p className={css.none}>No events are listed yet. <Link href="/public/properties">See all stays</Link></p>}
      </div>
    </main>
  );
}
