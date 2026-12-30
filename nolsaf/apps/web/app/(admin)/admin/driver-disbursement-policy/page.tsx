"use client";

import Terms from "@/components/Terms";
import { DRIVER_DISBURSEMENT_POLICY_LAST_UPDATED, DRIVER_DISBURSEMENT_POLICY_SECTIONS } from "@/components/driverDisbursementPolicyContent";

export default function AdminDriverDisbursementPolicyPage() {
  return <Terms headline="Driver Disbursement Policy" lastUpdated={DRIVER_DISBURSEMENT_POLICY_LAST_UPDATED} sections={DRIVER_DISBURSEMENT_POLICY_SECTIONS} />;
}
