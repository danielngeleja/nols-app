"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { ArrowRight, Check, DoorOpen, KeyRound, Loader2, MessageSquare, ShieldCheck, Smartphone, type LucideIcon } from "lucide-react"
import apiClient from "@/lib/apiClient"
import BackupCodesPanel from "@/components/security/BackupCodesPanel"
import RegenerateBackupCodes from "@/components/security/RegenerateBackupCodes"
import PageProblem from "@/components/ui/PageProblem"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import { unwrapMe, type SecurityScope } from "./securityData"
import { Frame, Lead, Part, Said, StepLine, Wait, Way, Ways, type Step } from "./parts"
import css from "./security.module.css"

/** The server keeps one method at a time: the one that is on has to be turned off before the other. */
type Method = "TOTP" | "SMS"
type Me = { on: Method | null; phone: string | null }
type Setup = { qrDataUrl?: string; secretMasked?: string }

const read = async (): Promise<Me> => {
  const user = unwrapMe((await apiClient.get("/api/account/me")).data)
  if (!user) throw new Error("No account")
  return { on: user.twoFactorEnabled ? (user.twoFactorMethod === "SMS" ? "SMS" : "TOTP") : null, phone: user.phone ?? null }
}
const problem = (error: any, otherwise: string): string => error?.response?.data?.error || otherwise
const hide = (phone: string) => `${phone.slice(0, Math.max(0, Math.min(5, phone.length - 3)))}${"•".repeat(Math.max(0, phone.length - 8))}${phone.slice(-3)}`

export default function SecurityTwoStep({ scope, bare = false }: { scope: SecurityScope; /** The page around it is already the card. */ bare?: boolean }) {
  const [me, setMe] = useState<Me | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [open, setOpen] = useState<Method | null>(null)
  const [setup, setSetup] = useState<Setup | null>(null)
  /** A text was sent, or the person says they already have one. */
  const [texted, setTexted] = useState(false)
  const [turningOff, setTurningOff] = useState(false)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState("")
  /** Plain backup codes, returned once when the authenticator is turned on. Never logged; the API keeps only hashes. */
  const [backupCodes, setBackupCodes] = useState<string[]>([])
  const working = useRef(false)

  const load = useCallback(() => { setFailed(null); return read().then(setMe).catch(setFailed) }, [])
  useEffect(() => { void load() }, [load])

  const reset = () => { setOpen(null); setSetup(null); setTexted(false); setTurningOff(false); setCode(""); setError("") }
  /** One request at a time, however often the button is pressed. */
  const run = async (otherwise: string, work: () => Promise<void>) => {
    if (working.current) return
    working.current = true
    setBusy(true); setError(""); setDone("")
    try { await work() } catch (cause) { setError(problem(cause, otherwise)) } finally { working.current = false; setBusy(false) }
  }
  const settled = (on: Method | null, words: string) => {
    setMe((now) => (now ? { ...now, on } : now))
    reset()
    setDone(words)
    // What the server holds is the truth. A failed re-read leaves what it just answered.
    read().then(setMe).catch(() => undefined)
  }

  const startApp = () => { reset(); setOpen("TOTP"); void run("The code to scan did not load. Try again.", async () => {
    const { data } = await apiClient.post("/api/account/2fa/totp/setup")
    setSetup(data?.data || data)
  }) }
  const confirmApp = () => run("That code did not work. Try the next one from your app.", async () => {
    const { data } = await apiClient.post("/api/account/2fa/totp/verify", { code })
    const codes = (data?.data || data)?.backupCodes
    setBackupCodes(Array.isArray(codes) ? codes : [])
    settled("TOTP", "Your authenticator app is on.")
  })
  const stopApp = () => run("That code did not work.", async () => {
    await apiClient.post("/api/account/2fa/disable", { code: code.trim() })
    setBackupCodes([])
    settled(null, "Two-step verification is off.")
  })
  const text = () => run("The text was not sent. Try again.", async () => { await apiClient.post("/api/account/2fa/sms/send", {}); setCode(""); setTexted(true) })
  const confirmText = () => run("That code did not work.", async () => { await apiClient.post("/api/account/2fa/sms/verify", { code }); settled("SMS", "Text codes are on.") })
  const stopText = () => run("That code did not work.", async () => { await apiClient.post("/api/account/2fa/sms/disable", { code }); settled(null, "Two-step verification is off.") })

  const frame = (inside: React.ReactNode) => <Frame bare={bare}>{inside}</Frame>
  if (failed) return frame(<PageProblem what="page" title="Two-step verification did not open" cause={failed} onRetry={load} compact />)
  if (!me) return frame(<Wait label="Loading two-step verification" />)

  const { on, phone } = me, masked = phone ? hide(phone) : null
  const steps: Step[] = [
    { Icon: KeyRound, name: "Password", text: "Something you know" },
    { Icon: on === "SMS" ? MessageSquare : Smartphone, name: "Code", text: on === "TOTP" ? "From your app" : on === "SMS" ? "By text" : "Not asked yet", held: !on, strong: Boolean(on) },
    { Icon: DoorOpen, name: "Your account", text: "Opens" },
  ]
  const boxes = (go: () => void, label: string) => <Boxes value={code} onChange={(value) => { setError(""); setCode(value) }} onDone={go} label={label} />
  const wrong = error ? <p className={css.bad} role="alert">{error}</p> : null
  const cancel = (words = "Cancel") => <button type="button" className={pay.plain} disabled={busy} onClick={reset}>{words}</button>

  const app = open !== "TOTP" ? null : on === "TOTP" ? (
    turningOff ? (
      <form className={css.step} onSubmit={(event) => { event.preventDefault(); void stopApp() }}>
        <label htmlFor="totp-off">A code from your app, or a backup code</label>
        <input id="totp-off" data-field-focus className={css.field} value={code} onChange={(event) => { setError(""); setCode(event.target.value) }} autoComplete="one-time-code" autoFocus />
        {wrong}
        <div className={pay.acts}><button type="submit" className={css.off} disabled={busy || !code.trim()}>{busy ? "Turning off" : "Turn off"}</button>{cancel("Keep it on")}</div>
      </form>
    ) : (
      <div className={css.step}>
        <RegenerateBackupCodes url="/api/account/2fa/codes/regenerate" />
        <button type="button" className={css.off} onClick={() => setTurningOff(true)}>Turn off the app</button>
      </div>
    )
  ) : (
    <div className={css.scan}>
      <div className={css.qr}>{setup?.qrDataUrl ? <Image src={setup.qrDataUrl} alt="QR code for your authenticator app" width={176} height={176} unoptimized /> : error ? null : <Loader2 className={pay.spin} aria-label="Loading the code to scan" />}</div>
      <div className={css.step}>
        <ol><li>Install an authenticator app on your phone.</li><li>Scan this code with it.{setup?.secretMasked ? <small> Key {setup.secretMasked}</small> : null}</li><li>Type the 6 digits it shows.</li></ol>
        {setup ? boxes(confirmApp, "6-digit code from your app") : null}
        {wrong}
        <div className={pay.acts}>
          {setup ? <button type="button" className={pay.go} disabled={busy || code.length !== 6} onClick={() => void confirmApp()}>{busy ? "Checking" : "Turn it on"}</button> : error ? <button type="button" className={pay.go} onClick={startApp}>Try again</button> : null}
          {cancel()}
        </div>
      </div>
    </div>
  )

  const sms = open !== "SMS" ? null : !phone && !on ? (
    <div className={css.step}><p>Text codes go to the phone number on your profile, and there is none yet.</p><Link href={scope.profileHref} className={pay.go}>Add my number <ArrowRight aria-hidden /></Link></div>
  ) : texted ? (
    <div className={css.step}>
      <p>{on ? "To turn text codes off, type" : "Type"} the 6 digits we texted to <b>{masked}</b>.</p>
      {boxes(on ? stopText : confirmText, "6-digit code from the text")}
      {wrong}
      <div className={pay.acts}>
        <button type="button" className={on ? css.off : pay.go} disabled={busy || code.length !== 6} onClick={() => void (on ? stopText() : confirmText())}>{busy ? "Checking" : on ? "Turn off" : "Turn it on"}</button>
        <button type="button" className={pay.plain} disabled={busy} onClick={() => void text()}>Send a new code</button>
        {cancel(on ? "Keep it on" : "Cancel")}
      </div>
    </div>
  ) : (
    <div className={css.step}>
      <p>{on ? "To turn text codes off, we first text a code to" : "We text a code to"} <b>{masked}</b> to be sure it is you.</p>
      {wrong}
      <div className={pay.acts}><button type="button" className={pay.go} disabled={busy} onClick={() => void text()}><MessageSquare aria-hidden />{busy ? "Sending" : "Text me a code"}</button><button type="button" className={pay.plain} disabled={busy} onClick={() => { setError(""); setTexted(true) }}>I already have a code</button>{cancel(on ? "Keep it on" : "Cancel")}</div>
    </div>
  )

  const toggle = (method: Method) => { if (open === method) return reset(); if (method === "TOTP" && on !== "TOTP") return startApp(); reset(); setDone(""); setOpen(method) }
  const methods: Array<{ key: Method; Icon: LucideIcon; name: string; text: string; inside: React.ReactNode }> = [
    { key: "TOTP", Icon: Smartphone, name: "Authenticator app", text: "Google Authenticator, Microsoft Authenticator or Authy. Works without signal.", inside: app },
    { key: "SMS", Icon: MessageSquare, name: "Text message", text: `A code to ${masked ?? "your phone"} each time you sign in. Needs signal.`, inside: sms },
  ]

  return frame(
    <>
      <Lead label="Two-step verification" big={on ? "On" : "Off"} warm={!on} says={on ? `A stolen password alone cannot open ${scope.protects}.` : `Only your password protects ${scope.protects}.`}>
        {!on && !open ? <button type="button" className={pay.go} onClick={startApp}><ShieldCheck aria-hidden />Set up the app</button> : null}
      </Lead>
      <StepLine label={on ? "To sign in: your password, then a code" : "To sign in: only your password. No code is asked."} steps={steps} />
      {done ? <Said text={done} /> : null}
      {backupCodes.length ? <div className={css.codes}><BackupCodesPanel codes={backupCodes} onDone={() => setBackupCodes([])} /></div> : null}
      <Part title="How you get the code" side="One at a time">
        <Ways>
          {methods.map(({ key, Icon, name, text: about, inside }) => {
            const active = on === key, blocked = Boolean(on) && !active
            return (
              <Way key={key} Icon={active ? Check : Icon} on={active} name={name} tag={active ? "On" : key === "TOTP" && !on ? "Safest" : undefined} text={blocked ? `To use this instead, turn off ${on === "TOTP" ? "the app" : "text codes"} first.` : about}
                side={blocked ? null : <button type="button" className={pay.ghost} aria-expanded={open === key} disabled={busy} onClick={() => toggle(key)}>{open === key ? "Close" : active ? "Manage" : "Set up"}</button>}>
                {inside ? <div className={css.inside}>{inside}</div> : null}
              </Way>
            )
          })}
        </Ways>
      </Part>
    </>
  )
}

/** Six boxes for a code: one real field lies over them, so pasting and the phone's own suggestion both work. */
function Boxes({ value, onChange, onDone, label }: { value: string; onChange: (value: string) => void; onDone: () => void; label: string }) {
  return (
    <div className={`${pay.code} ${css.boxes}`}>
      <div aria-hidden>{[0, 1, 2, 3, 4, 5].map((at) => <span key={at} data-now={at === value.length || undefined}>{value[at] ?? ""}</span>)}</div>
      <input data-field-focus inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label={label} value={value} autoFocus onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))} onKeyDown={(event) => { if (event.key === "Enter" && value.length === 6) { event.preventDefault(); onDone() } }} />
    </div>
  )
}
