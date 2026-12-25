import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { eventFacts, eventHead } from "@/lib/eventSeo";
import { payLine, readEventPage, type EventPage } from "@/lib/eventStays";
import { serializeJsonLd } from "@/lib/safeJsonLd";
import EventStays from "./EventStays";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ by?: string | string[]; city?: string | string[] }> };

const loadEvent = cache(readEventPage);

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
  let page: EventPage | null;
  try { page = await loadEvent(slug, partnerCode(by), cityOf(city)); }
  // A passing fault must not tell Google to forget the page.
  catch { return { title: "Event stays" }; }
  if (!page) return { title: "Event stays", robots: { index: false } };
  const { title, description, canonical, picture, keep } = eventHead(page, Boolean(city));
  return {
    title, description, alternates: { canonical }, ...(keep ? {} : { robots: { index: false } }),
    openGraph: { type: "website", siteName: "NoLSAF", title: `NoLSAF | ${title}`, description, url: canonical, images: [picture] },
    twitter: { card: "summary_large_image", title: `NoLSAF | ${title}`, description, images: [picture.url] },
  };
}

export default async function EventStaysPage({ params, searchParams }: Props) {
  const [{ slug }, { by, city }] = await Promise.all([params, searchParams]);
  const code = partnerCode(by);
  const [page, payWays] = await Promise.all([loadEvent(slug, code, cityOf(city)), loadPayWays()]);
  if (!page) notFound();
  // Another city is another set of nights and stays, so the page starts again for it.
  const nonce = (await headers()).get("x-nonce") || undefined;
  return (
    <>
      <script type="application/ld+json" nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: serializeJsonLd(eventFacts(page)) }} />
      <EventStays key={page.city} page={page} code={code} payWays={payWays} />
    </>
  );
}
