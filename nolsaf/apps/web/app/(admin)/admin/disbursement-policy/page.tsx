"use client";

import Terms from "@/components/Terms";
import { DISBURSEMENT_POLICY_LAST_UPDATED, DISBURSEMENT_POLICY_SECTIONS } from "@/components/disbursementPolicyContent";

export default function AdminDisbursementPolicyPage() {
  return <Terms headline="Disbursement Policy" lastUpdated={DISBURSEMENT_POLICY_LAST_UPDATED} sections={DISBURSEMENT_POLICY_SECTIONS} />;
}
