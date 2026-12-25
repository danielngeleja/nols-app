// apps/web/app/layout.tsx

import "@/styles/globals.css";
import "@/styles/property-visualization.css";
import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import ToastContainer from "../components/ToastContainer";
import SuspendedAccessOverlay from "../components/SuspendedAccessOverlay";
import MobilePublicNav from "../components/MobilePublicNav";
import GlobalAlertGuard from "../components/GlobalAlertGuard";
import SiteOptionalChrome from "../components/SiteOptionalChrome";
import PerformanceMeasureGuard from "../components/PerformanceMeasureGuard";
import RouteChromeShell from "../components/RouteChromeShell";
import RouteProgress from "../components/RouteProgress";
import { OG_IMAGE, SITE_URL, buildRootJsonLd, seoKeywords } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/safeJsonLd";
import { SPLASH_GLIDE } from "@/lib/splashGlide";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: "NoLSAF",
  creator: "NoLSAF",
  publisher: "NoLSAF",
  category: "travel",
  classification: "Tourism, accommodation, transport, group stays, tour packages and travel planning",
  title: {
    default: "NoLSAF | Quality Stays, Tours & Transport",
    template: "NoLSAF | %s",
  },
  description:
    "Quality stays, tours and transport across Tanzania, in one place. Pay by M-Pesa, Airtel Money, card or bank. We hold your payment until you check in.",
  keywords: seoKeywords,
  openGraph: {
    type: "website",
    siteName: "NoLSAF",
    // No title, text or address here: a shared page without its own would show the home page's.
    locale: "en_US",
    images: [
      {
        url: OG_IMAGE.url,
        width: 1200,
        height: 630,
        alt: "NoLSAF, stays, tours and transport in Tanzania",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
  },
  icons: {
    icon: [{ url: "/icon", type: "image/png", sizes: "64x64" }],
    apple: [{ url: "/apple-icon", type: "image/png", sizes: "180x180" }],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large" },
  },
  // No canonical here: pages without their own would tell Google they are copies of the home page.
  other: {
    "geo.region": "TZ",
    "geo.placename": "Tanzania",
    ICBM: "-6.7924, 39.2083",
  },
};

/**
 * Root shell: keep it neutral (no role header, no sidebars).
 * Child segment layouts (/admin, /owner) will render their own header/sidebar.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const jsonLd = buildRootJsonLd();
  const nonce = (await headers()).get("x-nonce") || undefined;

  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      {/* suppressHydrationWarning on <body> prevents browser-extension text/attribute
           injection (Grammarly, LastPass, etc.) from throwing React error #418. */}
      <body suppressHydrationWarning>
        <script
          type="application/ld+json"
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: SPLASH_GLIDE }} />
        <GlobalAlertGuard />
        <PerformanceMeasureGuard />
        <Suspense fallback={null}>
          <RouteProgress />
        </Suspense>
        <RouteChromeShell>
          <Suspense fallback={null}>{children}</Suspense>
        </RouteChromeShell>
        <Suspense fallback={null}>
          <SuspendedAccessOverlay />
        </Suspense>
        <ToastContainer />
        <Suspense fallback={null}>
          <MobilePublicNav />
        </Suspense>
        <SiteOptionalChrome />
      </body>
    </html>
  );
}
