"use client";

import PublicPolicyPage from "@/components/policy/PublicPolicyPage";
import { TOUR_OPERATOR_DISBURSEMENT_POLICY_LAST_UPDATED, TOUR_OPERATOR_DISBURSEMENT_POLICY_SECTIONS } from "@/components/tourOperatorDisbursementPolicyContent";

export default function TourOperatorDisbursementPolicyPage() {
  return <PublicPolicyPage title="Tour Operator Disbursement Policy" lastUpdated={TOUR_OPERATOR_DISBURSEMENT_POLICY_LAST_UPDATED} sections={TOUR_OPERATOR_DISBURSEMENT_POLICY_SECTIONS} alwaysPublic />;
}
