"use client";

import Terms from "@/components/Terms";
import { EVENT_HIRE_POLICY_LAST_UPDATED, EVENT_HIRE_POLICY_SECTIONS } from "@/components/eventHirePolicyContent";

export default function OwnerEventHirePolicyPage() {
  return <div className="px-1 pb-6 pt-2 sm:px-3"><Terms headline="Event Hire Policy" lastUpdated={EVENT_HIRE_POLICY_LAST_UPDATED} sections={EVENT_HIRE_POLICY_SECTIONS} /></div>;
}
