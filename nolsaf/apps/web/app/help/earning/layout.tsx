import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "How Owner Earnings Work",
  description: "How property owners earn on NoLSAF, what commission covers and when money is paid.",
  alternates: { canonical: `${SITE_URL}/help/earning` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
