import type { Metadata } from "next";
import { headers } from "next/headers";
import { cache, Suspense } from "react";
import { browseSeo, type BrowseSeo } from "@/lib/browseSeo";
import { serializeJsonLd } from "@/lib/safeJsonLd";
import { OG_IMAGE, SITE_URL } from "@/lib/seo";
import PropertiesClient from "./PropertiesClient";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };
type Item = { slug?: string; title?: string };

/** What the view holds, or null when it could not be read. */
const loadList = cache(async (api: string): Promise<{ total: number; items: Item[] } | null> => {
  const origin = process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  try {
    const response = await fetch(new URL(api, origin), { next: { revalidate: 600 }, signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    const { total, items } = await response.json() as { total?: number; items?: Item[] };
    return { total: Number(total) || 0, items: Array.isArray(items) ? items : [] };
  } catch {
    return null;
  }
});

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const params = await searchParams;
  const view = browseSeo(params);
  const list = view.search ? null : await loadList(view.api);
  const seo = browseSeo(params, list?.total);
  const url = `${SITE_URL}${seo.path}`;
  return {
    title: { absolute: seo.title },
    description: seo.description,
    alternates: { canonical: url },
    // An empty list helps nobody who finds it in Google. It is listed once it has something.
    ...(seo.search || list?.total === 0 ? { robots: { index: false, follow: true } } : {}),
    openGraph: { type: "website", siteName: "NoLSAF", title: seo.title, description: seo.description, url, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title: seo.title, description: seo.description, images: [OG_IMAGE.url] },
  };
}

/** The list as data for search engines. It never holds up the page. */
async function ListData({ seo }: { seo: BrowseSeo }) {
  const [list, nonce] = [await loadList(seo.api), (await headers()).get("x-nonce") || undefined];
  const items = (list?.items ?? []).filter((item) => item.slug).slice(0, 20);
  if (!items.length) return null;
  const folder = seo.api.includes("event-venues") ? "event-venues" : "properties";
  const data = [
    {
      "@context": "https://schema.org", "@type": "ItemList", name: seo.title, url: `${SITE_URL}${seo.path}`, numberOfItems: list?.total,
      itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.title, url: `${SITE_URL}/public/${folder}/${item.slug}` })),
    },
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [["NoLSAF", "/public"], [seo.title, seo.path]].map(([name, path], index) => ({ "@type": "ListItem", position: index + 1, name, item: `${SITE_URL}${path}` })),
    },
  ];
  return <script type="application/ld+json" nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}

export default async function PropertiesPage({ searchParams }: PageProps) {
  const seo = browseSeo(await searchParams);
  return (
    <>
      {!seo.search && <Suspense fallback={null}><ListData seo={seo} /></Suspense>}
      <PropertiesClient />
    </>
  );
}
