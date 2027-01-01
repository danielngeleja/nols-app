"use client";

import Terms from "@/components/Terms";
import { VERIFICATION_LAST_UPDATED, VERIFICATION_SECTIONS } from "@/components/verificationContent";

export default function AdminVerificationPolicyPage() {
  return <Terms headline="Verification Policy" lastUpdated={VERIFICATION_LAST_UPDATED} sections={VERIFICATION_SECTIONS} />;
}
