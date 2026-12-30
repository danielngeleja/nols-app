"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { DISBURSEMENT_POLICY_LAST_UPDATED, DISBURSEMENT_POLICY_SECTIONS } from "@/components/disbursementPolicyContent";

export default function DisbursementPolicyPage() {
  return <PublicPolicyPage title="Disbursement Policy" lastUpdated={DISBURSEMENT_POLICY_LAST_UPDATED} sections={DISBURSEMENT_POLICY_SECTIONS} />;
}
