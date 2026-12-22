"use client";

import Terms from "@/components/Terms";
import { LONG_STAY_POLICY_LAST_UPDATED, LONG_STAY_POLICY_SECTIONS } from "@/components/longStayPolicyContent";

export default function OwnerLongStayPolicyPage() {
  return (
    <div className="max-w-5xl mx-auto py-8 px-4">
      <div className="bg-white rounded-lg shadow p-0 overflow-hidden">
        <div className="p-6">
          <Terms headline="Long-Stay Policy" lastUpdated={LONG_STAY_POLICY_LAST_UPDATED} sections={LONG_STAY_POLICY_SECTIONS} />
        </div>
      </div>
    </div>
  );
}
