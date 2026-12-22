import type { MetadataRoute } from "next";
import { FOUNDERS, founderId, founderUrl } from "@/lib/founders";

export const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || "https://nolsaf.com";

/** Shown when a page is shared and has no photo of its own. */
export const OG_IMAGE = { url: `${SITE_URL}/og-default.jpg`, width: 1200, height: 630, alt: "NoLSAF, stays, tours and transport in Tanzania" };

export const seoKeywords = [
  "NoLSAF",
  "NoLSAF Tanzania",
  "tourism in Tanzania",
  "tourism in Africa",
  "tourism in East Africa",
  "Tanzania travel",
  "East Africa travel",
  "Africa travel platform",
  "hotels in Tanzania",
  "apartments in Dar es Salaam",
  "houses for rent in Tanzania",
  "nyumba za kupanga",
  "wedding venues Tanzania",
  "ukumbi wa harusi",
  "hotel booking Tanzania",
  "Dar es Salaam hotels",
  "Zanzibar accommodation",
  "Arusha accommodation",
  "Serengeti safari",
  "Ngorongoro safari",
  "Mount Kilimanjaro travel",
  "Tanzania safari packages",
  "East Africa tour packages",
  "Africa tour operators",
  "airport transfer Tanzania",
  "driver transport Tanzania",
  "group stays Tanzania",
  "travel cost estimator Tanzania",
  "NoLScope trip estimator",
  "custom trip planning Tanzania",
  "safe travel Tanzania",
  "local tourism Tanzania",
  "cultural tours Tanzania",
  "beach holidays Zanzibar",
  "business travel Tanzania",
  "family accommodation Tanzania",
  "M-Pesa travel payments",
  "Airtel Money booking",
  "Mixx by Yas travel payments",
  "bank transfer Tanzania travel",
  "card payments Tanzania",
  "mobile money tourism Tanzania",
];

export const publicSeoRoutes: MetadataRoute.Sitemap = [
  { url: `${SITE_URL}/public`, changeFrequency: "daily", priority: 1.0 },
  { url: `${SITE_URL}/app`, changeFrequency: "monthly", priority: 0.78 },
  { url: `${SITE_URL}/public/properties`, changeFrequency: "hourly", priority: 0.95 },
  { url: `${SITE_URL}/public/tour-packages`, changeFrequency: "daily", priority: 0.92 },
  { url: `${SITE_URL}/public/tour-packages/operators`, changeFrequency: "weekly", priority: 0.75 },
  { url: `${SITE_URL}/public/nolscope`, changeFrequency: "weekly", priority: 0.9 },
  { url: `${SITE_URL}/public/group-stays`, changeFrequency: "weekly", priority: 0.86 },
  { url: `${SITE_URL}/public/countries`, changeFrequency: "weekly", priority: 0.84 },
  { url: `${SITE_URL}/public/countries/tanzania`, changeFrequency: "weekly", priority: 0.9 },
  { url: `${SITE_URL}/tourism/tanzania`, changeFrequency: "weekly", priority: 0.98 },
  { url: `${SITE_URL}/tourism/east-africa`, changeFrequency: "weekly", priority: 0.72 },
  { url: `${SITE_URL}/services/verified-accommodation-tanzania`, changeFrequency: "weekly", priority: 0.92 },
  { url: `${SITE_URL}/services/tanzania-tour-packages`, changeFrequency: "weekly", priority: 0.9 },
  { url: `${SITE_URL}/services/airport-transfer-tanzania`, changeFrequency: "weekly", priority: 0.86 },
  { url: `${SITE_URL}/services/group-stays-tanzania`, changeFrequency: "weekly", priority: 0.84 },
  { url: `${SITE_URL}/services/tanzania-trip-cost-estimator`, changeFrequency: "weekly", priority: 0.88 },
  { url: `${SITE_URL}/services/payments-tanzania-east-africa`, changeFrequency: "weekly", priority: 0.82 },
  { url: `${SITE_URL}/nrms`, changeFrequency: "weekly", priority: 0.88 },
  { url: `${SITE_URL}/help/nrms-guide`, changeFrequency: "monthly", priority: 0.7 },
  { url: `${SITE_URL}/help`, changeFrequency: "weekly", priority: 0.62 },
  { url: `${SITE_URL}/updates`, changeFrequency: "weekly", priority: 0.58 },
  { url: `${SITE_URL}/careers`, changeFrequency: "monthly", priority: 0.45 },
  // About NoLSAF and the people behind it: trust pages, and where a founder name search should land
  { url: `${SITE_URL}/about/who`, changeFrequency: "monthly", priority: 0.55 },
  { url: `${SITE_URL}/about/what`, changeFrequency: "monthly", priority: 0.5 },
  { url: `${SITE_URL}/about/story`, changeFrequency: "monthly", priority: 0.6 },
  { url: `${SITE_URL}/founders/daniel-ngeleja`, changeFrequency: "monthly", priority: 0.6 },
  { url: `${SITE_URL}/founders/rashidi-sued-rashidi`, changeFrequency: "monthly", priority: 0.55 },
  { url: `${SITE_URL}/terms`, lastModified: new Date("2026-01-01"), changeFrequency: "yearly", priority: 0.4 },
  { url: `${SITE_URL}/privacy`, lastModified: new Date("2026-01-01"), changeFrequency: "yearly", priority: 0.4 },
  { url: `${SITE_URL}/account-deletion`, lastModified: new Date("2026-08-13"), changeFrequency: "yearly", priority: 0.4 },
  { url: `${SITE_URL}/cookies-policy`, lastModified: new Date("2026-01-01"), changeFrequency: "yearly", priority: 0.35 },
  { url: `${SITE_URL}/cancellation-policy`, lastModified: new Date("2026-01-01"), changeFrequency: "yearly", priority: 0.4 },
  { url: `${SITE_URL}/disbursement-policy`, lastModified: new Date("2026-01-01"), changeFrequency: "yearly", priority: 0.35 },
  { url: `${SITE_URL}/verification-policy`, lastModified: new Date("2026-01-01"), changeFrequency: "yearly", priority: 0.35 },
  { url: `${SITE_URL}/property-owner-disbursement-policy`, lastModified: new Date("2026-12-02"), changeFrequency: "yearly", priority: 0.35 },
  { url: `${SITE_URL}/driver-disbursement-policy`, lastModified: new Date("2026-01-01"), changeFrequency: "yearly", priority: 0.35 },
];

export const destinationSeoRoutes: MetadataRoute.Sitemap = [
  "dar-es-salaam",
  "zanzibar",
  "arusha",
  "serengeti",
  "ngorongoro",
  "kilimanjaro",
  "ruaha",
].map((slug) => ({
  url: `${SITE_URL}/tourism/tanzania/${slug}`,
  lastModified: new Date(),
  changeFrequency: "weekly" as const,
  priority: slug === "zanzibar" || slug === "serengeti" ? 0.94 : 0.88,
}));

export function buildRootJsonLd() {
  const services = [
    "Hotel and accommodation booking",
    "Hotels, lodges, apartments, villas and guest houses",
    "Tanzania and East Africa tour packages",
    "Airport transfers and driver transport",
    "Group stays and multi-room accommodation",
    "Custom trip planning",
    "NoLScope travel cost estimation",
    "Secure local and international payments through mobile money/MNO, bank transfer and cards",
  ];

  return [
    {
      "@context": "https://schema.org",
      "@type": "TravelAgency",
      "@id": `${SITE_URL}/#organization`,
      name: "NoLSAF",
      legalName: "NoLS Africa Co Ltd",
      url: SITE_URL,
      slogan: "Quality Stay for Every Wallet",
      logo: `${SITE_URL}/assets/NoLS2025-04.png`,
      image: `${SITE_URL}/assets/NoLS2025-04.png`,
      foundingLocation: { "@type": "Place", name: "Dar es Salaam, Tanzania" },
      address: { "@type": "PostalAddress", addressLocality: "Dar es Salaam", addressCountry: "TZ" },
      // The founders, linked to their profile pages, so a search for their names connects to NoLSAF
      founder: FOUNDERS.map((f) => ({ "@type": "Person", "@id": founderId(f), name: f.name, jobTitle: f.role, url: founderUrl(f), sameAs: f.sameAs })),
      // Official NoLSAF profiles (same as the footer)
      sameAs: [
        "https://www.linkedin.com/company/nolsaf",
        "https://www.instagram.com/nolsaf",
        "https://www.youtube.com/@nolsaf",
        "https://x.com/nolsaf",
        "https://www.facebook.com/nolsaf",
      ],
      description:
        "NoLSAF helps travelers find accommodation, tour packages, transport, group stays and travel planning services across Tanzania and East Africa.",
      areaServed: [
        { "@type": "Country", name: "Tanzania" },
        { "@type": "Place", name: "East Africa" },
        { "@type": "Place", name: "Africa" },
      ],
      serviceType: services,
      knowsAbout: seoKeywords,
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: "NoLSAF",
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}/#organization` },
      potentialAction: {
        "@type": "SearchAction",
        target: `${SITE_URL}/public/properties?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      "@id": `${SITE_URL}/#services`,
      name: "NoLSAF travel and tourism services",
      itemListElement: services.map((name, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "Service",
          name,
          provider: { "@id": `${SITE_URL}/#organization` },
          areaServed: "Tanzania, East Africa, Africa",
        },
      })),
    },
  ];
}
