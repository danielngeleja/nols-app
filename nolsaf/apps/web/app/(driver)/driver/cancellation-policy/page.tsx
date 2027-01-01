"use client";

import Terms from "@/components/Terms";
import { CANCELLATION_POLICY_LAST_UPDATED, CANCELLATION_POLICY_SECTIONS } from "@/components/cancellationPolicyContent";

export default function DriverCancellationPolicyPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Cancellation Policy" lastUpdated={CANCELLATION_POLICY_LAST_UPDATED} sections={CANCELLATION_POLICY_SECTIONS} /></div>;
}
