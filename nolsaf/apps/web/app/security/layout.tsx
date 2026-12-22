import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Security Policy",
  description: "How NoLSAF protects accounts, payments and personal data.",
  alternates: { canonical: `${SITE_URL}/security` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
