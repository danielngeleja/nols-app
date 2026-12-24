import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { OwnersPage } from "@/lib/eventCircle";
import { eventDays } from "@/lib/eventStays";
import { OG_IMAGE, SITE_URL } from "@/lib/seo";
import { shareText } from "@/lib/shareText";
import OwnerCircle from "./OwnerCircle";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ city?: string | string[]; by?: string | string[] }> };

const load = cache(async (slug: string, city: string, by = ""): Promise<OwnersPage | null> => {
  const url = new URL(`/api/public/event-stays/${encodeURIComponent(slug)}/owners`, process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000");
  if (city) url.searchParams.set("city", city);
  if (by) url.searchParams.set("by", by);
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Could not load the event");
  return await response.json() as OwnersPage;
});
const cityOf = (value: string | string[] | undefined) => (typeof value === "string" && /^[a-z0-9-]{1,60}$/.test(value) ? value : "");
const codeOf = (value: string | string[] | undefined) => (typeof value === "string" && /^[a-f0-9]{20}$/.test(value) ? value : "");

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, { city }] = await Promise.all([params, searchParams]);
  const page = await load(slug, cityOf(city)).catch(() => null);
  if (!page) return { title: "List your place", robots: { index: false } };
  const region = page.event.places.find((p) => p.slug === page.city)?.region ?? "Tanzania";
  const title = `List your place in ${region} for ${page.event.name}`;
  const description = shareText(`Own a hotel, lodge, guest house or home in ${region}? Guests will need a place to sleep for ${page.event.name}, ${eventDays(page.event)}. See how near yours is and list it on NoLSAF.`);
  const url = `${SITE_URL}/public/events/${page.event.slug}/owners?city=${page.city}`;
  return {
    title, description, alternates: { canonical: url },
    openGraph: { type: "website", siteName: "NoLSAF", title: `NoLSAF | ${title}`, description, url, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title: `NoLSAF | ${title}`, description, images: [OG_IMAGE.url] },
  };
}

export default async function EventOwnersPage({ params, searchParams }: Props) {
  const [{ slug }, { city, by }] = await Promise.all([params, searchParams]), code = codeOf(by);
  const page = await load(slug, cityOf(city), code);
  if (!page) notFound();
  return <OwnerCircle key={page.city} page={page} code={page.partner ? code : ""} />;
}
