import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { eventDays, inWords, payLine, placesLine, type EventPage } from "@/lib/eventStays";
import { OG_IMAGE, SITE_URL } from "@/lib/seo";
import { shareText } from "@/lib/shareText";
import EventStays from "./EventStays";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ by?: string | string[]; city?: string | string[] }> };

const loadEvent = cache(async (slug: string, by: string, city: string): Promise<EventPage | null> => {
  const url = new URL(`/api/public/event-stays/${encodeURIComponent(slug)}`, process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000");
  if (by) url.searchParams.set("by", by);
  if (city) url.searchParams.set("city", city);
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Could not load the event");
  return await response.json() as EventPage;
});

/** The ways to pay that are on right now, from the same switches the checkout reads; nothing is said when they cannot be read. */
const loadPayWays = async (): Promise<string | null> => {
  try {
    const url = new URL("/api/public/service-availability/payment-methods", process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000");
    const response = await fetch(url, { next: { revalidate: 60 }, signal: AbortSignal.timeout(2500) });
    return response.ok ? payLine(await response.json()) : null;
  } catch {
    return null;
  }
};

/** A partner's code, when the link carries one. */
const partnerCode = (value: string | string[] | undefined) => (typeof value === "string" && /^[a-f0-9]{20}$/.test(value) ? value : "");
const cityOf = (value: string | string[] | undefined) => (typeof value === "string" && /^[a-z0-9-]{1,60}$/.test(value) ? value : "");

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, { by, city }] = await Promise.all([params, searchParams]);
  const page = await loadEvent(slug, partnerCode(by), cityOf(city)).catch(() => null);
  if (!page) return { title: "Event stays", robots: { index: false } };
  const { event } = page;
  // One address for the whole event, so its cities do not compete in search; a shared city still names itself.
  const place = city ? event.places.find((p) => p.slug === page.city) : undefined;
  const title = `Stays${place && event.places.length > 1 ? ` in ${place.region}` : ""} for ${event.name}`;
  const description = shareText(`Places to sleep in ${place?.region ?? placesLine(event.places.some((p) => p.open) ? event.places.filter((p) => p.open) : event.places)} for ${event.name}, ${eventDays(event)}. ${inWords(event.story) ?? ""}`);
  const canonical = `${SITE_URL}/public/events/${event.slug}`;
  return {
    title, description, alternates: { canonical }, ...(event.ended ? { robots: { index: false } } : {}),
    openGraph: { type: "website", siteName: "NoLSAF", title: `NoLSAF | ${title}`, description, url: canonical, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title: `NoLSAF | ${title}`, description, images: [OG_IMAGE.url] },
  };
}

export default async function EventStaysPage({ params, searchParams }: Props) {
  const [{ slug }, { by, city }] = await Promise.all([params, searchParams]);
  const code = partnerCode(by);
  const [page, payWays] = await Promise.all([loadEvent(slug, code, cityOf(city)), loadPayWays()]);
  if (!page) notFound();
  // Another city is another set of nights and stays, so the page starts again for it.
  return <EventStays key={page.city} page={page} code={code} payWays={payWays} />;
}
