"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { captureAgencyRefFromUrl } from "@/lib/agencyRef";
import { captureSalesPortfolioTokenFromUrl, readSalesPortfolioToken } from "@/lib/salesPortfolioToken";
import { AnimatePresence, motion } from "framer-motion";
import PublicHeader from "@/components/PublicHeader";
import PublicFooter from "@/components/PublicFooter";
import FloatingChatWidget from "@/components/FloatingChatWidget";
import { CurrencyProvider } from "@/contexts/CurrencyContext";

export default function PublicLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isPartnerCollection = pathname.startsWith("/public/sales-partner/");
  const lastPropertyOpen = useRef("");

  // Agency Desk booking links land on public pages with ?ag=...
  useEffect(() => {
    captureAgencyRefFromUrl();
    captureSalesPortfolioTokenFromUrl();
    const match = /^\/public\/properties\/([^/]+)$/.exec(pathname);
    const token = readSalesPortfolioToken();
    if (match && token && lastPropertyOpen.current !== `${pathname}:${token}`) {
      lastPropertyOpen.current = `${pathname}:${token}`;
      void fetch("/api/public/sales-portfolios/property-open", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, slug: decodeURIComponent(match[1]) }),
      }).catch(() => undefined);
    }
    if (!match) lastPropertyOpen.current = "";
  }, [pathname]);

  return (
    <CurrencyProvider>
    <div className="min-h-screen bg-slate-50">
      {isPartnerCollection ? null : <PublicHeader />}
      <div className="relative min-h-screen" style={{ ['--footer-height' as any]: '0px' }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={pathname}
            className="relative z-10"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {children}
            {isPartnerCollection ? null : <PublicFooter withRail={false} />}
          </motion.div>
        </AnimatePresence>
      </div>

      {isPartnerCollection ? null : <FloatingChatWidget position="bottom-right" mobileBottomOffset={56} />}
    </div>
    </CurrencyProvider>
  );
}
