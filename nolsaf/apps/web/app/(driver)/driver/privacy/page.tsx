"use client";

import Terms from "@/components/Terms";
import { PRIVACY_LAST_UPDATED, PRIVACY_SECTIONS } from "@/components/privacyContent";

export default function DriverPrivacyPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Privacy Policy" lastUpdated={PRIVACY_LAST_UPDATED} sections={PRIVACY_SECTIONS} /></div>;
}
