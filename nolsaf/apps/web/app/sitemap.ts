import type { MetadataRoute } from "next";
import { browsePath, regionName } from "@/lib/browseSeo";
import { inWords } from "@/lib/eventStays";
import { slugifyProfile } from "@/lib/profileSlug";
import { SITE_URL, destinationSeoRoutes, publicSeoRoutes } from "@/lib/seo";

type Row = { slug?: string; updatedAt?: string; regionName?: string | null; type?: string | null };

/** Every row of a public list, however many pages it has. What cannot be read is left out. */
async function readAll<T>(path: string): Promise<T[]> {
  const origin = process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  const rows: T[] = [];
  try {
    for (let page = 1; page <= 100; page++) {
      const url = new URL(path, origin);
      url.searchParams.set("page", String(page));
      url.searchParams.set("pageSize", "50");
      const response = await fetch(url, { next: { revalidate: 3600 } });
      if (!response.ok) break;
      const { items, total } = await response.json() as { items?: T[]; total?: number };
      if (!Array.isArray(items) || !items.length) break;
      rows.push(...items);
      if (items.length < 50 || rows.length >= Number(total ?? 0)) break;
    }
  } catch {
    // Static routes still serve when the API is not reachable during build.
  }
  return rows;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [stays, monthly, venues, operators, events, past] = await Promise.all([
    readAll<Row>("/api/public/properties"),
    readAll<Row>("/api/public/properties?rental=long-stay"),
    readAll<Row>("/api/public/properties/event-venues"),
    readAll<{ publicKey?: string; profile?: { companyName?: string } | null }>("/api/public/agents"),
    readAll<Row>("/api/public/event-stays"),
    readAll<Row & { story?: string | null }>("/api/public/event-stays?past=1"),
  ]);

  const pages = new Map<string, MetadataRoute.Sitemap[number]>();
  // Next writes addresses into the XML as they are, so "&" has to be escaped here.
  const add = (path: string, priority: number, updatedAt?: string) => {
    const url = `${SITE_URL}${path}`.replace(/&/g, "&amp;");
    if (!pages.has(url)) pages.set(url, { url, changeFrequency: "weekly", priority, ...(updatedAt ? { lastModified: new Date(updatedAt) } : {}) });
  };

  // One page for each region and kind of stay that has something to show.
  for (const [kind, rows] of [["stays", stays], ["monthly", monthly]] as const) {
    if (kind === "monthly" && rows.length) { add(browsePath({ kind }), 0.95); add("/public/long-stays", 0.9); }
    for (const row of rows) {
      const region = regionName(row.regionName), type = row.type?.toUpperCase() ?? null;
      if (region) add(browsePath({ kind, region }), 0.9);
      if (type && type !== "OTHER") add(browsePath({ kind, type }), 0.85);
      if (region && type && type !== "OTHER") add(browsePath({ kind, region, type }), 0.8);
    }
  }
  if (venues.length) add(browsePath({ kind: "events" }), 0.92);
  for (const row of [...stays, ...monthly]) if (row.slug) add(`/public/properties/${row.slug}`, 0.85, row.updatedAt);
  for (const row of venues) if (row.slug) add(`/public/event-venues/${row.slug}`, 0.85, row.updatedAt);
  if (events.length) add("/public/events", 0.88);
  for (const row of events) if (row.slug) add(`/public/events/${row.slug}`, 0.85, row.updatedAt);
  // Finished events stay found, under the same rule their own page follows.
  for (const row of past) if (row.slug && inWords(row.story)) add(`/public/events/${row.slug}`, 0.5, row.updatedAt);
  for (const { publicKey, profile } of operators) if (publicKey && profile?.companyName) add(`/public/tour-packages/operators/${publicKey}/${slugifyProfile(profile.companyName)}`, 0.8);

  return [...publicSeoRoutes, ...destinationSeoRoutes, ...pages.values()];
}
