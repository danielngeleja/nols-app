"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { CANCELLATION_POLICY_LAST_UPDATED, CANCELLATION_POLICY_SECTIONS } from "@/components/cancellationPolicyContent";

export default function CancellationPolicyPage() {
  return <PublicPolicyPage title="Cancellation Policy" lastUpdated={CANCELLATION_POLICY_LAST_UPDATED} sections={CANCELLATION_POLICY_SECTIONS} />;
}
