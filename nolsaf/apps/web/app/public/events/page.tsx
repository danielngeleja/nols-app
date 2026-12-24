import type { Metadata } from "next";
import Link from "next/link";
import { readFinding } from "@/lib/eventFinder";
import { OG_IMAGE, SITE_URL } from "@/lib/seo";
import EventFinder from "./EventFinder";
import { type RoadEvent } from "./EventRoad";
import css from "./events.module.css";

const title = "Stays for marathons, matches and festivals";
const description = "Upcoming events and the stays near each venue. Pick your nights and book a room close to the start.";
const url = `${SITE_URL}/public/events`;

async function loadEvents(): Promise<RoadEvent[]> {
  try {
    const response = await fetch(new URL("/api/public/event-stays", process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000"), { cache: "no-store" });
    return response.ok ? ((await response.json()).items as RoadEvent[]) : [];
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

export default async function EventsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [events, asked] = await Promise.all([loadEvents(), searchParams]);
  return (
    <main className={`header-offset ${css.page}`}>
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
