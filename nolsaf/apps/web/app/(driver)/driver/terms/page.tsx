"use client";

import Terms from "@/components/Terms";
import { TERMS_LAST_UPDATED, TERMS_SECTIONS } from "@/components/termsContent";

export default function DriverTermsPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Driver Terms and Conditions" lastUpdated={TERMS_LAST_UPDATED} sections={TERMS_SECTIONS} /></div>;
}
