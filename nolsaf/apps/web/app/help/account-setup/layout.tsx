import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "How to Set Up Your Account",
  description: "Create your NoLSAF account, confirm your phone and email, and get ready to book.",
  alternates: { canonical: `${SITE_URL}/help/account-setup` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
