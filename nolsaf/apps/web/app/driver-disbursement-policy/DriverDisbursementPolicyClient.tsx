"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { DRIVER_DISBURSEMENT_POLICY_LAST_UPDATED, DRIVER_DISBURSEMENT_POLICY_SECTIONS } from "@/components/driverDisbursementPolicyContent";

export default function DriverDisbursementPolicyPage() {
  return <PublicPolicyPage title="Driver Disbursement Policy" lastUpdated={DRIVER_DISBURSEMENT_POLICY_LAST_UPDATED} sections={DRIVER_DISBURSEMENT_POLICY_SECTIONS} />;
}
