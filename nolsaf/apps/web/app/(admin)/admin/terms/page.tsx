"use client";

import Terms from "@/components/Terms";
import { TERMS_LAST_UPDATED, TERMS_SECTIONS } from "@/components/termsContent";

export default function AdminTermsPage() {
  return <Terms headline="Terms of Service" lastUpdated={TERMS_LAST_UPDATED} sections={TERMS_SECTIONS} />;
}
