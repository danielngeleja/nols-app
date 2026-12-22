import type { Metadata } from "next";
import type { ReactNode } from "react";
import { slugifyProfile } from "@/lib/profileSlug";
import { OG_IMAGE, SITE_URL } from "@/lib/seo";
import { shareText } from "@/lib/shareText";

/** The operator's own name in Google and the browser tab, and one address for every way in. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const origin = process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  const profile = await fetch(new URL(`/api/public/agents/${encodeURIComponent(id)}`, origin), { next: { revalidate: 600 }, signal: AbortSignal.timeout(3000) })
    .then(async (response) => (response.ok ? ((await response.json())?.profile ?? null) : null)).catch(() => null);
  const name = typeof profile?.companyName === "string" ? profile.companyName.trim() : "";
  if (!name) return { title: "Tour Operator in Tanzania" };
  const title = `${name}: Tours & Safaris in Tanzania`;
  const about = typeof profile.description === "string" ? profile.description.trim() : "";
  const description = shareText(about || `See tour packages, prices and itineraries from ${name}, an approved tour operator in Tanzania, and book on NoLSAF.`);
  const url = `${SITE_URL}/public/tour-packages/operators/${id}/${slugifyProfile(name)}`;
  return { title, description, alternates: { canonical: url }, openGraph: { type: "website", siteName: "NoLSAF", title: `NoLSAF | ${title}`, description, url, images: [OG_IMAGE] } };
}

export default function OperatorLayout({ children }: { children: ReactNode }) {
  return children;
}
