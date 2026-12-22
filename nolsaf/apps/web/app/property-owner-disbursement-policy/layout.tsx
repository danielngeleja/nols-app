import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Property Owner Disbursement Policy",
  description:
    "NoLSAF's disbursement policy for Property Owners: payout schedules, commission rates, refund deductions, and earnings management.",
  alternates: { canonical: `${SITE_URL}/property-owner-disbursement-policy` },
  openGraph: {
    title: "NoLSAF | Property Owner Disbursement Policy",
    description: "How NoLSAF pays Property Owners: payout schedules, commission structure, and dispute resolution.",
  },
};

export default function Layout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
