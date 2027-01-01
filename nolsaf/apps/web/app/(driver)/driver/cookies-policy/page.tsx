"use client";

import Terms from "@/components/Terms";
import { COOKIES_LAST_UPDATED, COOKIES_SECTIONS } from "@/components/cookiesContent";

export default function DriverCookiesPolicyPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Cookies Policy" lastUpdated={COOKIES_LAST_UPDATED} sections={COOKIES_SECTIONS} /></div>;
}
