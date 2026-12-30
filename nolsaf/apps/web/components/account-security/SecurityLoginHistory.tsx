"use client"

import React, { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ChevronDown, LogIn, LogOut, MonitorOff, XCircle } from "lucide-react"
import apiClient from "@/lib/apiClient"
import MoneyLine, { type Stop } from "@/components/owner-payouts/MoneyLine"
import PageProblem from "@/components/ui/PageProblem"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import RecognisedDevices from "./RecognisedDevices"
import { Frame, Lead, Part, Said, Wait, Way, Ways } from "./parts"
import { eatDateTime, parseLogin, relativeTime, type LoginRecord, type SecurityScope } from "./securityData"
import css from "./security.module.css"

type Kind = "in" | "out" | "wrong"
const STEP = 10
const HISTORY_LIMIT = 200
const TITLES: Record<Kind, string> = { in: "Signed in", out: "Signed out", wrong: "Wrong tries" }
const ICONS = { in: LogIn, out: LogOut, wrong: XCircle }
const kindOf = (r: LoginRecord): Kind => (r.success === false ? "wrong" : parseLogin(r).isLogout ? "out" : "in")
/** IPv4 addresses arrive in IPv6 form (::ffff:41.59.1.2); show the plain address. */
const cleanIp = (ip: string) => ip.replace(/^::ffff:/i, "")

export default function SecurityLoginHistory({ scope, bare }: { scope: SecurityScope; bare?: boolean }) {
  const [records, setRecords] = useState<LoginRecord[] | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [kind, setKind] = useState<Kind | null>(null)
  const [room, setRoom] = useState(STEP)

  const load = useCallback(async () => {
    setFailed(null)
    try {
      const { data } = await apiClient.get("/api/account/security/logins", { params: { limit: HISTORY_LIMIT } })
      setRecords(data?.records || data?.items || [])
    } catch (error) {
      setFailed(error)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const list = useMemo(() => records ?? [], [records])
  const shown = kind ? list.filter((r) => kindOf(r) === kind) : list
  const days = new Map<string, LoginRecord[]>()
  for (const r of shown.slice(0, room)) { const day = eatDateTime(r.at).day; days.set(day, [...(days.get(day) ?? []), r]) }

  if (failed && !records) return <Frame bare={bare}><PageProblem what="page" title="Your sign-in history did not open" cause={failed} onRetry={load} compact /></Frame>
  if (!records) return <Frame bare={bare}><Wait label="Loading your sign-in history" /></Frame>

  const count = (one: Kind) => list.filter((r) => kindOf(r) === one).length, monthAgo = Date.now() - 30 * 86_400_000, last = list.find((r) => kindOf(r) === "in")
  const wrong = list.filter((r) => kindOf(r) === "wrong" && new Date(r.at).getTime() > monthAgo).length
  const stop = (key: Kind, more: Partial<Stop<Kind>> = {}): Stop<Kind> => ({ key, label: TITLES[key], Icon: ICONS[key], amount: count(key), count: count(key), ...more })
  return (
    <Frame bare={bare}>
      <Lead label="Last sign-in" big={last ? relativeTime(last.at).replace(/^./, (c) => c.toUpperCase()) : "None recorded"} warm={wrong > 0}
        says={<>{last ? `${parseLogin(last).device}, ${eatDateTime(last.at).time}.` : "Your sign-ins show here."}{wrong ? ` ${wrong} wrong ${wrong === 1 ? "try" : "tries"} in 30 days. If that was not you, change your password.` : ""}</>}>
        {wrong ? <Link href={`${scope.base}/password`} className={pay.go}>Change password</Link> : null}
      </Lead>
      {list.length ? (
        <>
          <MoneyLine label="Your sign-ins" open={kind} onOpen={(key) => { setKind(key); setRoom(STEP) }} stops={[stop("in", { strong: true }), stop("out"), stop("wrong", { held: true })]} />
          <section className={pay.part} aria-label="What happened">
            <div className={pay.partTop}><h2>{kind ? TITLES[kind] : "Everything"}</h2>{list.length >= HISTORY_LIMIT ? <span>The latest {HISTORY_LIMIT}</span> : null}</div>
            <div className={css.log}>
              {[...days].map(([day, rows]) => (
                <div key={day}>
                  <h3>{day}</h3>
                  <ul>
                    {rows.map((r) => {
                      const info = parseLogin(r), what = kindOf(r), Icon = ICONS[what]
                      return <li key={r.id} data-bad={what === "wrong" || undefined} data-out={what === "out" || undefined}><Icon aria-hidden /><div><b>{what === "wrong" ? "Wrong try" : TITLES[what]}</b> <span>{[info.device, what === "out" ? "" : info.method, r.ip ? cleanIp(r.ip) : ""].filter(Boolean).join(" · ")}</span></div><span>{eatDateTime(r.at).time}</span></li>
                    })}
                  </ul>
                </div>
              ))}
            </div>
            {shown.length > room ? <button type="button" className={pay.more} onClick={() => setRoom(room + STEP)}>Show more <small>{shown.length - room} left</small><ChevronDown aria-hidden /></button> : null}
          </section>
        </>
      ) : null}
      <SignOutOthers />
      <RecognisedDevices bare />
    </Frame>
  )
}

/** Signs out every device except this one. The server knows which one is asking. */
function SignOutOthers() {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const go = async () => {
    setBusy(true)
    setNote(null)
    try {
      await apiClient.post("/api/account/sessions/revoke-others", {})
      setAsking(false)
      setNote({ text: "Done. Only this device is signed in." })
    } catch {
      setNote({ bad: true, text: "The other devices were not signed out. Try again." })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Part title="Left your account open somewhere?">
      {note ? <Said {...note} /> : null}
      <Ways>
        <Way Icon={MonitorOff} warm={asking} name="Sign out other devices" text={asking ? "Every phone and computer except this one must sign in again." : "This device stays signed in."}
          side={asking
            ? <span className={css.pair}><button type="button" className={css.off} disabled={busy} onClick={() => void go()}>{busy ? "Signing out" : "Yes, sign out"}</button><button type="button" className={pay.plain} disabled={busy} onClick={() => setAsking(false)}>Cancel</button></span>
            : <button type="button" className={pay.ghost} onClick={() => { setNote(null); setAsking(true) }}>Sign out</button>} />
      </Ways>
    </Part>
  )
}
