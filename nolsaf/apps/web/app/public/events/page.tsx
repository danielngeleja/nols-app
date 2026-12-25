import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { cache } from "react";
import { readFinding } from "@/lib/eventFinder";
import { eventList } from "@/lib/eventSeo";
import { serializeJsonLd } from "@/lib/safeJsonLd";
import { OG_IMAGE, SITE_URL } from "@/lib/seo";
import EventFinder from "./EventFinder";
import { type RoadEvent } from "./EventRoad";
import css from "./events.module.css";

const title = "Stays for marathons, matches and festivals";
const description = "Upcoming events and the stays near each venue. Pick your nights and book a room close to the start.";
const url = `${SITE_URL}/public/events`;

/** Null when they could not be read, which is not the same as none. */
const loadEvents = cache(async (): Promise<RoadEvent[] | null> => {
  try {
    const response = await fetch(new URL("/api/public/event-stays", process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000"), { cache: "no-store" });
    return response.ok ? ((await response.json()).items as RoadEvent[]) : null;
  } catch {
    return null;
  }
});

export async function generateMetadata(): Promise<Metadata> {
  const events = await loadEvents();
  return {
    title, description, alternates: { canonical: url }, ...(!events || events.length ? {} : { robots: { index: false } }),
    openGraph: { type: "website", siteName: "NoLSAF", title: `NoLSAF | ${title}`, description, url, images: [OG_IMAGE] },
  };
}

export default async function EventsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [found, asked, nonce] = [await loadEvents(), await searchParams, (await headers()).get("x-nonce") || undefined], events = found ?? [];
  return (
    <main className={`header-offset ${css.page}`}>
      {events.length ? <script type="application/ld+json" nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: serializeJsonLd(eventList(events)) }} /> : null}
      <div className="public-container">
        <h1>Stays for the big days</h1>
        <p className={css.lead}>Marathons, matches and festivals, with the rooms closest to each venue.</p>
        {events.length ? (
          <EventFinder events={events} asked={readFinding(asked)} today={new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" })} />
        ) : <p className={css.none}>No events are listed yet. <Link href="/public/properties">See all stays</Link></p>}
      </div>
    </main>
  );
}
