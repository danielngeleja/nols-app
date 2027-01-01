"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { isSharedTripPage } from "@/lib/publicMobileNavigation";
import AcquisitionTracker from "./AcquisitionTracker";
import ClientErrorReporter from "./ClientErrorReporter";
import CookieConsent from "./CookieConsent";
import VisitSteps from "./VisitSteps";

export default function SiteOptionalChrome() {
  const pathname = usePathname();
  if (isSharedTripPage(pathname)) return null;

  return (
    <>
      <ClientErrorReporter />
      <CookieConsent />
      <AcquisitionTracker />
      <Suspense fallback={null}><VisitSteps /></Suspense>
    </>
  );
}
