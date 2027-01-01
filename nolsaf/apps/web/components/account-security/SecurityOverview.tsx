"use client"

import React, { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Fingerprint, KeyRound, MonitorSmartphone, ShieldAlert, Smartphone } from "lucide-react"
import apiClient from "@/lib/apiClient"
import PageProblem from "@/components/ui/PageProblem"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import { Frame, Lead, Part, StepLine, Wait, Way, Ways, type Step } from "./parts"
import css from "./security.module.css"
import { eatDateTime, parseLogin, relativeTime, unwrapMe, type LoginRecord, type SecurityScope } from "./securityData"

type State = { password: boolean; twoStep: "TOTP" | "SMS" | null; passkeys: number; /** null: the history did not load. */ logins: LoginRecord[] | null }

export default function SecurityOverview({ scope, bare }: { scope: SecurityScope; bare?: boolean }) {
  const [state, setState] = useState<State | null>(null)
  const [failed, setFailed] = useState<unknown>(null)

  const load = useCallback(async () => {
    setFailed(null)
    try {
      const [me, keys, logins] = await Promise.all([
        apiClient.get("/api/account/me"),
        apiClient.get("/api/account/security/passkeys"),
        apiClient.get("/api/account/security/logins").catch(() => null),
      ])
      const user = unwrapMe(me.data)
      setState({
        password: user?.hasPassword !== false,
        twoStep: user?.twoFactorEnabled ? (user.twoFactorMethod === "SMS" ? "SMS" : "TOTP") : null,
        passkeys: Array.isArray(keys.data?.items) ? keys.data.items.length : 0,
        logins: logins ? logins.data?.records || logins.data?.items || [] : null,
      })
    } catch (error) {
      // Never say a protection is missing because it could not be read.
      setFailed(error)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  if (failed) return <Frame bare={bare}><PageProblem what="page" title="Your security did not open" cause={failed} onRetry={load} compact /></Frame>
  if (!state) return <Frame bare={bare}><Wait label="Reading your security" /></Frame>

  const { password, twoStep, passkeys, logins } = state
  const score = [password, twoStep, passkeys].filter(Boolean).length
  const steps: Step[] = [
    { Icon: KeyRound, name: "Password", text: password ? "Set" : "Not set", href: `${scope.base}/password`, done: password, held: !password },
    { Icon: Smartphone, name: "Two-step", text: twoStep === "SMS" ? "By text" : twoStep ? "By app" : "Off", href: `${scope.base}/2fa`, done: Boolean(twoStep), held: !twoStep },
    { Icon: Fingerprint, name: "Passkey", text: passkeys ? `${passkeys} saved` : "None yet", href: `${scope.base}/passkeys`, done: passkeys > 0, held: !passkeys },
  ]
  const signIns = (logins ?? []).filter((r) => !parseLogin(r).isLogout), last = signIns.find((r) => r.success !== false)
  const monthAgo = Date.now() - 30 * 86_400_000, wrong = signIns.filter((r) => r.success === false && new Date(r.at).getTime() > monthAgo).length
  const history = <Link href={`${scope.base}/login-history`} className={pay.ghost}>See all</Link>

  return (
    <Frame bare={bare}>
      <Lead label="Your protection" big={score === 3 ? "Strong" : score === 2 ? "Good" : "Basic"} warm={score < 2}
        says={score === 3 ? "Every protection we offer is on." : score === 2 ? "One more step makes it strong." : `Only one thing protects ${scope.protects}.`}>
        {!twoStep ? <Link href={`${scope.base}/2fa`} className={pay.go}>Turn on two-step</Link> : !passkeys ? <Link href={`${scope.base}/passkeys`} className={pay.go}><Fingerprint aria-hidden />Add a passkey</Link> : null}
      </Lead>
      <StepLine label="What protects your account" steps={steps} upToDone />
      <Part title="Lately">
        <Ways>
          <Way Icon={MonitorSmartphone} name={last ? parseLogin(last).device : "Last sign-in"} text={last ? `Signed in ${relativeTime(last.at)}, ${eatDateTime(last.at).time}` : logins ? "No sign-in is recorded yet." : "Your sign-in history did not load."} side={history} />
          {wrong ? <Way Icon={ShieldAlert} warm name={`${wrong} wrong ${wrong === 1 ? "try" : "tries"} in 30 days`} text="Not you? Change your password." side={<Link href={`${scope.base}/password`} className={pay.ghost}>Change it</Link>} /> : null}
        </Ways>
      </Part>
      <p className={css.tip}>Never share a sign-in code, even with someone who says they are from NoLSAF.</p>
    </Frame>
  )
}
