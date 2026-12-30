"use client";

import Terms from "@/components/Terms";
import { NRMS_POLICY_LAST_UPDATED, NRMS_POLICY_SECTIONS } from "@/components/nrmsPolicyContent";

export default function NrmsPolicyPage() {
  return <Terms headline="NRMS Policy" lastUpdated={NRMS_POLICY_LAST_UPDATED} sections={NRMS_POLICY_SECTIONS} />;
}
