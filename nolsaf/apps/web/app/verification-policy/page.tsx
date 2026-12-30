"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { VERIFICATION_LAST_UPDATED, VERIFICATION_SECTIONS } from "@/components/verificationContent";

export default function VerificationPolicyPage() {
  return <PublicPolicyPage title="Verification Policy" lastUpdated={VERIFICATION_LAST_UPDATED} sections={VERIFICATION_SECTIONS} />;
}
