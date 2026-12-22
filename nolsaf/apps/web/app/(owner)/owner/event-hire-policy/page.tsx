"use client";

import Terms from "@/components/Terms";
import { EVENT_HIRE_POLICY_LAST_UPDATED, EVENT_HIRE_POLICY_SECTIONS } from "@/components/eventHirePolicyContent";

export default function OwnerEventHirePolicyPage() {
  return (
    <div className="max-w-5xl mx-auto py-8 px-4">
      <div className="bg-white rounded-lg shadow p-0 overflow-hidden">
        <div className="p-6">
          <Terms headline="Event Hire Policy" lastUpdated={EVENT_HIRE_POLICY_LAST_UPDATED} sections={EVENT_HIRE_POLICY_SECTIONS} />
        </div>
      </div>
    </div>
  );
}
