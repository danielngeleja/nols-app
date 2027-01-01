"use client"

import type { SecurityScope } from "./securityData"
import React, { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Check, Eye, EyeOff } from "lucide-react"
import { validatePasswordAgainstPolicy } from "@/lib/passwordPolicy"
import { useServerPasswordPolicy } from "@/hooks/useServerPasswordPolicy"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import { Frame, Lead, Said } from "./parts"
import css from "./security.module.css"

const LOCKOUT_MS = 5 * 60 * 1000
const COOLDOWN_MS = 30 * 60 * 1000

export default function SecurityPassword({ scope, bare }: { scope: SecurityScope; bare?: boolean }) {
  const router = useRouter()
  const { policy, policyReady, policyStatus, retryPolicy } = useServerPasswordPolicy()
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [confirm, setConfirm] = useState("")
  const [show, setShow] = useState({ current: false, next: false, confirm: false })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [failures, setFailures] = useState(0)
  const [lockedUntil, setLockedUntil] = useState<number | null>(null)
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null)
  const [tick, setTick] = useState(() => Date.now())

  useEffect(() => {
    if (!lockedUntil && !cooldownUntil) return
    const t = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(t)
  }, [lockedUntil, cooldownUntil])

  useEffect(() => {
    if (lockedUntil && tick >= lockedUntil) { setLockedUntil(null); setFailures(0) }
    if (cooldownUntil && tick >= cooldownUntil) setCooldownUntil(null)
  }, [tick, lockedUntil, cooldownUntil])

  const check = useMemo(() => validatePasswordAgainstPolicy(next, policy), [next, policy])
  const sameAsCurrent = Boolean(current && next && current === next)
  const matches = confirm.length > 0 && next === confirm
  const lockSeconds = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - tick) / 1000)) : 0
  const ready = policyReady && current.length > 0 && check.valid && matches && !sameAsCurrent && !lockedUntil && !cooldownUntil && !saving

  const fail = (message: string) => {
    const count = failures + 1
    setFailures(count)
    if (count >= 3) {
      setLockedUntil(Date.now() + LOCKOUT_MS)
      setTick(Date.now())
      setError(null)
    } else {
      setError(message)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!ready) return
    setSaving(true)
    try {
      const res = await fetch("/api/account/password/change", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        const reasons = body?.reasons || body?.details?.reasons || []
        fail(Array.isArray(reasons) && reasons.length ? reasons.join(" ") : body?.error || `The password could not be changed (status ${res.status}).`)
        return
      }
      setFailures(0)
      setCooldownUntil(Date.now() + COOLDOWN_MS)
      setDone(true)
      setCurrent("")
      setNext("")
      setConfirm("")
      window.dispatchEvent(new CustomEvent("nols:toast", { detail: { type: "success", title: "Password updated", message: "Your password was changed. You cannot change it again for 30 minutes.", duration: 5000 } }))
      setTimeout(() => router.push(scope.base), 1200)
    } catch (err: any) {
      fail(err?.message || "The password could not be changed.")
    } finally {
      setSaving(false)
    }
  }

  const fields = [
    { id: "current" as const, label: "Password you use now", value: current, set: setCurrent, auto: "current-password", wrong: "" },
    { id: "next" as const, label: "New password", value: next, set: setNext, auto: "new-password", wrong: sameAsCurrent ? "Choose a different one from the one you use now." : "" },
    { id: "confirm" as const, label: "New password again", value: confirm, set: setConfirm, auto: "new-password", wrong: confirm && !matches ? "Not the same yet." : "" },
  ]
  const needs = [...check.requirements.map(({ id, label, pass }) => ({ id, label, pass: Boolean(next) && pass })), { id: "different", label: "Different from now", pass: Boolean(next) && !sameAsCurrent }]
  const clock = `${Math.floor(lockSeconds / 60)}:${String(lockSeconds % 60).padStart(2, "0")}`

  return (
    <Frame bare={bare}>
      <Lead label={lockedUntil ? "Too many wrong tries. Try again in" : "Password"} big={lockedUntil ? clock : done ? "Changed" : "Choose a new one"} warm={Boolean(lockedUntil)}
        says={lockedUntil ? "Nothing was changed. Your password still works." : done ? "Taking you back to Security." : "A long phrase you can remember beats a short, complex word."} />
      {policyStatus === "error" ? <p className={pay.stale}>The password rules did not load, so changes are paused.<button type="button" onClick={retryPolicy}>Try again</button></p> : null}
      <form onSubmit={submit} className={pay.part} noValidate>
        <div className={css.fields}>
          {fields.map(({ id, label, value, set, auto, wrong }) => (
            <div key={id}>
              <label htmlFor={`pw-${id}`}>{label}</label>
              <div className={css.secret} data-bad={wrong ? true : undefined}>
                <input id={`pw-${id}`} data-field-focus type={show[id] ? "text" : "password"} value={value} onChange={(e) => set(e.target.value)} autoComplete={auto} maxLength={policy.maxLength} disabled={Boolean(lockedUntil)} />
                <button type="button" aria-label={show[id] ? "Hide password" : "Show password"} onClick={() => setShow((s) => ({ ...s, [id]: !s[id] }))}>{show[id] ? <EyeOff aria-hidden /> : <Eye aria-hidden />}</button>
              </div>
              {wrong ? <p>{wrong}</p> : null}
            </div>
          ))}
        </div>
        {policyReady ? <ul className={css.needs} aria-label="Your new password needs">{needs.map(({ id, label, pass }) => <li key={id} data-done={pass || undefined}><i><Check aria-label={pass ? "Done" : "Not yet"} /></i>{label}</li>)}</ul> : null}
        <div className={css.foot}>
          <button type="submit" className={pay.go} disabled={!ready}>{saving ? "Saving" : cooldownUntil ? "Changed just now" : "Change my password"}</button>
          <p>You can change it once every 30 minutes. Three wrong tries pause it for 5 minutes.</p>
        </div>
        {error ? <Said bad text={error} /> : null}
      </form>
    </Frame>
  )
}
