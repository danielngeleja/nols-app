import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Refunds and Cancellations",
  description: "How to cancel a booking on NoLSAF, what you get back and how long a refund takes.",
  alternates: { canonical: `${SITE_URL}/help/refunds` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
