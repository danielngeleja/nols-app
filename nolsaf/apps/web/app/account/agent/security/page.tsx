"use client"

import { useState } from "react"
import AccountClosure from "@/components/security/AccountClosure"
import SecurityOverview from "@/components/account-security/SecurityOverview"
import { AGENT_SECURITY } from "@/components/account-security/securityData"

// Same security pages as owners and travellers, scoped to the operator workspace.
export default function AgentSecurityOverviewPage() {
  const [closing, setClosing] = useState(false)
  return <><SecurityOverview scope={AGENT_SECURITY} /><section className="mt-5 rounded-lg border border-solid border-slate-200 bg-white">{closing ? <AccountClosure onCancel={() => setClosing(false)} /> : <div className="p-5"><h2 className="m-0 text-sm font-bold text-slate-900">Account closure</h2><p className="text-xs text-slate-500">Review bookings, assigned work and unsettled payments before closing your account.</p><button type="button" onClick={() => setClosing(true)} className="rounded-lg border-0 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700">Review account closure</button></div>}</section></>
}
