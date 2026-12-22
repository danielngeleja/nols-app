import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Careers: Jobs in Tanzania",
  description: "Open jobs at NoLSAF in Tanzania. See the roles, what we look for and how to apply.",
  alternates: { canonical: `${SITE_URL}/careers` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
