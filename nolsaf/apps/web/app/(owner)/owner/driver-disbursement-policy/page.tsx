"use client";

import Terms from "@/components/Terms";
import { DRIVER_DISBURSEMENT_POLICY_LAST_UPDATED, DRIVER_DISBURSEMENT_POLICY_SECTIONS } from "@/components/driverDisbursementPolicyContent";

export default function OwnerDriverDisbursementPolicyPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Driver Disbursement Policy" lastUpdated={DRIVER_DISBURSEMENT_POLICY_LAST_UPDATED} sections={DRIVER_DISBURSEMENT_POLICY_SECTIONS} /></div>;
}
