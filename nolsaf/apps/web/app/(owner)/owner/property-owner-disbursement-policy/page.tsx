"use client";

import Terms from "@/components/Terms";
import { PROPERTY_OWNER_DISBURSEMENT_POLICY_LAST_UPDATED, PROPERTY_OWNER_DISBURSEMENT_POLICY_SECTIONS } from "@/components/propertyOwnerDisbursementPolicyContent";

export default function OwnerPropertyOwnerDisbursementPolicyPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Property Owner Disbursement Policy" lastUpdated={PROPERTY_OWNER_DISBURSEMENT_POLICY_LAST_UPDATED} sections={PROPERTY_OWNER_DISBURSEMENT_POLICY_SECTIONS} /></div>;
}
