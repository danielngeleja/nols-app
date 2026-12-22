import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Prices and Fees Explained",
  description: "What you pay on NoLSAF and what each price includes.",
  alternates: { canonical: `${SITE_URL}/help/pricing` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
