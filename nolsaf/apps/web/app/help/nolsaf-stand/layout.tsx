import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Stand: Meet Tour Operators",
  description: "How the NoLSAF Stand connects visitors with approved tour operators.",
  alternates: { canonical: `${SITE_URL}/help/nolsaf-stand` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
