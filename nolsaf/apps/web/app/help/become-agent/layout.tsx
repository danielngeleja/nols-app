import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Become a Tour Operator",
  description: "List your tours on NoLSAF. What you need, how approval works and how to start selling.",
  alternates: { canonical: `${SITE_URL}/help/become-agent` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
