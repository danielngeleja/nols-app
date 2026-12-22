import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";
import PublicHeader from "@/components/PublicHeader";
import PublicFooter from "@/components/PublicFooter";

export const metadata: Metadata = {
  title: "News and Updates",
  description: "News, launches and announcements from NoLSAF in Tanzania.",
  alternates: { canonical: `${SITE_URL}/updates` },
};

export default function UpdatesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <PublicHeader />
      {children}
      <PublicFooter withRail={false} />
    </div>
  );
}
