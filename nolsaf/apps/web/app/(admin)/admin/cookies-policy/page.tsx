"use client";

import Terms from "@/components/Terms";
import { COOKIES_LAST_UPDATED, COOKIES_SECTIONS } from "@/components/cookiesContent";

export default function AdminCookiesPolicyPage() {
  return <Terms headline="Cookies Policy" lastUpdated={COOKIES_LAST_UPDATED} sections={COOKIES_SECTIONS} />;
}
