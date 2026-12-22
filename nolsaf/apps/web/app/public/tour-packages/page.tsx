import type { Metadata } from "next";
import TourPackagesFilterPanel from "./TourPackagesFilterPanel";
import { OG_IMAGE, SITE_URL, seoKeywords } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Tours, Safaris & Trips Across Tanzania",
  description:
    "Serengeti, Ngorongoro, Zanzibar, Kilimanjaro and more. See the price, the plan for each day and a trust score for every trip before you book.",
  keywords: [
    "Tanzania safari packages",
    "East Africa tour packages",
    "Africa tour operators",
    "Zanzibar beach holidays",
    "Serengeti safari",
    "Ngorongoro crater tours",
    "Kilimanjaro travel",
    ...seoKeywords,
  ],
  alternates: { canonical: `${SITE_URL}/public/tour-packages` },
  openGraph: {
    images: [OG_IMAGE],
    title: "NoLSAF | Tours, Safaris & Trips Across Tanzania",
    description: "Compare safari, beach, cultural and hiking packages with prices and itineraries from approved operators.",
    url: `${SITE_URL}/public/tour-packages`,
  },
};

/**
 * The hero, search and filters live in the panel with the listing data, so the
 * search sits in the hero and the counts come from the real listing.
 */
export default function PublicTourPackagesPage() {
  return (
    <main className="min-h-screen bg-white">
      <section className="public-container pb-12 pt-4">
        <TourPackagesFilterPanel />
      </section>
    </main>
  );
}
