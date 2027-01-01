"use client";

// Notes which page was opened, only with a yes to analytics (lib/visitSteps.ts). Renders nothing.

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { CONSENT_EVENT } from "@/lib/acquisitionSource";
import { consentChanged, noteAct, pageOpened, stepOf } from "@/lib/visitSteps";

export default function VisitSteps() {
  const pathname = usePathname(), query = useSearchParams(), page = JSON.stringify(stepOf(pathname ?? "/", query));
  useEffect(() => {
    const changed = () => consentChanged(JSON.parse(page)), broke = () => noteAct("TROUBLE", "BROKE"), stop = pageOpened(JSON.parse(page));
    window.addEventListener(CONSENT_EVENT, changed);
    window.addEventListener("nols:client-error", broke);
    return () => { stop(); window.removeEventListener(CONSENT_EVENT, changed); window.removeEventListener("nols:client-error", broke); };
  }, [page]);
  return null;
}
