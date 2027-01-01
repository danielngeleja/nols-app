"use client";

import Terms from "@/components/Terms";
import { VERIFICATION_LAST_UPDATED, VERIFICATION_SECTIONS } from "@/components/verificationContent";

export default function DriverVerificationPolicyPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Verification Policy" lastUpdated={VERIFICATION_LAST_UPDATED} sections={VERIFICATION_SECTIONS} /></div>;
}
