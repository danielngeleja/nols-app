import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "How to List Your Property",
  description: "A guide for owners: list your hotel, lodge or home, add photos and prices, and receive guests.",
  alternates: { canonical: `${SITE_URL}/help/owner-guide` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
