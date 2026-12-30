"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { PRIVACY_LAST_UPDATED, PRIVACY_SECTIONS } from "@/components/privacyContent";

export default function PrivacyPage() {
  return <PublicPolicyPage title="Privacy Policy" lastUpdated={PRIVACY_LAST_UPDATED} sections={PRIVACY_SECTIONS} />;
}
