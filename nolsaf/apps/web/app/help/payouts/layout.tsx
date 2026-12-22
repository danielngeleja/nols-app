import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "How Payouts Work",
  description: "When and how owners, drivers and operators are paid on NoLSAF.",
  alternates: { canonical: `${SITE_URL}/help/payouts` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
