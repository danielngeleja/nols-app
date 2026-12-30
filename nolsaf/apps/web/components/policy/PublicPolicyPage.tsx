"use client";

import { useEffect, useState } from "react";
import Terms, { type TermsSection } from "@/components/Terms";
import PublicHeader from "@/components/PublicHeader";
import PublicFooter from "@/components/PublicFooter";
import SiteHeader from "@/components/SiteHeader";
import OwnerSiteHeader from "@/components/OwnerSiteHeader";
import DriverSiteHeader from "@/components/DriverSiteHeader";
import DriverFooter from "@/components/DriverFooter";
import SiteFooter from "@/components/SiteFooter";

type Reader = "public" | "owner" | "driver" | "admin";

/**
 * Whose header and footer to show: the place the reader came from (set by our
 * headers and footers), then a public referrer, then the signed-in role.
 */
function readerNow(): Reader {
  const from = sessionStorage.getItem("navigationContext");
  if (from) return from === "owner" || from === "driver" || from === "admin" ? from : "public";
  const referrer = document.referrer;
  const inside = ["/owner", "/driver", "/admin"].some((path) => referrer.includes(path));
  if (referrer && (referrer.includes("/public") || (!inside && referrer.startsWith(window.location.origin)))) return "public";
  const role = /(?:^|; )role=([^;]*)/.exec(document.cookie)?.[1];
  return role === "OWNER" ? "owner" : role === "DRIVER" ? "driver" : role ? "admin" : "public";
}

/** A policy on its public address. The text is there from the first moment; only the header may follow the reader. */
export default function PublicPolicyPage({ title, lastUpdated, sections, alwaysPublic = false }: {
  title: string;
  lastUpdated: string;
  sections: TermsSection[];
  alwaysPublic?: boolean;
}) {
  const [reader, setReader] = useState<Reader>("public");
  useEffect(() => { if (!alwaysPublic) setReader(readerNow()); }, [alwaysPublic]);

  return (
    <>
      {reader === "driver" ? <DriverSiteHeader /> : reader === "owner" ? <OwnerSiteHeader /> : reader === "admin" ? <SiteHeader role="ADMIN" /> : <PublicHeader />}
      <main className="min-h-screen bg-[#f5f8f7] pb-10 pt-6 sm:pt-8">
        <div className="public-container">
          <div className="mx-auto max-w-[1240px]"><Terms headline={title} lastUpdated={lastUpdated} sections={sections} /></div>
        </div>
      </main>
      {reader === "public" ? <PublicFooter withRail={false} /> : reader === "driver" ? <DriverFooter /> : <SiteFooter withRail={false} topSeparator />}
    </>
  );
}
