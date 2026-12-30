"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { PROPERTY_OWNER_DISBURSEMENT_POLICY_LAST_UPDATED, PROPERTY_OWNER_DISBURSEMENT_POLICY_SECTIONS } from "@/components/propertyOwnerDisbursementPolicyContent";

export default function PropertyOwnerDisbursementPolicyPage() {
  return <PublicPolicyPage title="Property Owner Disbursement Policy" lastUpdated={PROPERTY_OWNER_DISBURSEMENT_POLICY_LAST_UPDATED} sections={PROPERTY_OWNER_DISBURSEMENT_POLICY_SECTIONS} />;
}
