"use client";

import Terms from "@/components/Terms";
import { PRIVACY_LAST_UPDATED, PRIVACY_SECTIONS } from "@/components/privacyContent";

export default function AdminPrivacyPage() {
  return <Terms headline="Privacy Policy" lastUpdated={PRIVACY_LAST_UPDATED} sections={PRIVACY_SECTIONS} />;
}
