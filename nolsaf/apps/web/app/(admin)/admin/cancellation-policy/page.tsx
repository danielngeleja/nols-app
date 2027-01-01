"use client";

import Terms from "@/components/Terms";
import { CANCELLATION_POLICY_LAST_UPDATED, CANCELLATION_POLICY_SECTIONS } from "@/components/cancellationPolicyContent";

export default function AdminCancellationPolicyPage() {
  return <Terms headline="Cancellation Policy" lastUpdated={CANCELLATION_POLICY_LAST_UPDATED} sections={CANCELLATION_POLICY_SECTIONS} />;
}
