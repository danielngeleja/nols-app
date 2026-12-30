"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { COOKIES_LAST_UPDATED, COOKIES_SECTIONS } from "@/components/cookiesContent";

export default function CookiesPolicyPage() {
  return <PublicPolicyPage title="Cookies Policy" lastUpdated={COOKIES_LAST_UPDATED} sections={COOKIES_SECTIONS} />;
}
