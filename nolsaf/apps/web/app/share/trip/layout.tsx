import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Shared trip",
  description: "Trip details shared by a NoLSAF traveller.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  openGraph: null,
  twitter: null,
  alternates: null
};

export default function SharedTripLayout({ children }: { children: ReactNode }) {
  return children;
}
