"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { TERMS_LAST_UPDATED, TERMS_SECTIONS } from "@/components/termsContent";

export default function TermsPage() {
  return <PublicPolicyPage title="Terms and Conditions" lastUpdated={TERMS_LAST_UPDATED} sections={TERMS_SECTIONS} />;
}
