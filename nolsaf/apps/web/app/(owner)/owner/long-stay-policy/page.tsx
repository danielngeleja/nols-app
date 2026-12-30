"use client";

import Terms from "@/components/Terms";
import { LONG_STAY_POLICY_LAST_UPDATED, LONG_STAY_POLICY_SECTIONS } from "@/components/longStayPolicyContent";

export default function OwnerLongStayPolicyPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Long-Stay Policy" lastUpdated={LONG_STAY_POLICY_LAST_UPDATED} sections={LONG_STAY_POLICY_SECTIONS} /></div>;
}
