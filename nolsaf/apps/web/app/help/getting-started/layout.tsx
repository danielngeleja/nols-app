import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "How to Book Your First Stay",
  description: "Book a stay in Tanzania step by step: find a place, pay and get your booking code.",
  alternates: { canonical: `${SITE_URL}/help/getting-started` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
