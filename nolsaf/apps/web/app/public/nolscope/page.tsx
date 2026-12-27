import NolScopeEstimator from "@/components/NolScopeEstimator";
import type { Metadata } from "next";
import { SITE_URL, seoKeywords } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Tanzania Trip Cost Estimator | NoLScope",
  description:
    "Estimate Tanzania safari, beach, cultural and local tourism trip costs. NoLScope covers visa fees, park fees, transport, activities and accommodation.",
  keywords: [
    "Tanzania trip cost estimator",
    "Tanzania safari cost",
    "Zanzibar trip cost",
    "Tanzania park fees",
    "East Africa travel budget",
    "NoLScope",
    ...seoKeywords,
  ],
  alternates: { canonical: `${SITE_URL}/public/nolscope` },
  openGraph: {
    title: "Tanzania Trip Cost Estimator | NoLScope",
    description: "Estimate visa, park, transport, activity and accommodation costs before travelling in Tanzania.",
    url: `${SITE_URL}/public/nolscope`,
  },
};

export default function NolScopePage() {
  return (
    <main className="min-h-screen bg-[#f3f7f6]">
      <div className="public-container pb-24 pt-4" id="estimator">
        <NolScopeEstimator />
      </div>
    </main>
  );
}
