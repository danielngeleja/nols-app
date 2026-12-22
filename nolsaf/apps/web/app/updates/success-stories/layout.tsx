import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Success Stories",
  description: "Stories from the NoLSAF community.",
  alternates: { canonical: `${SITE_URL}/updates/success-stories` },
  robots: { index: false, follow: true },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
