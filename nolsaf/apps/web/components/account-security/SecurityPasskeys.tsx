"use client"

import React, { useCallback, useEffect, useState } from "react"
import { Fingerprint, KeyRound, Plus, ScanFace, Smartphone } from "lucide-react"
import apiClient from "@/lib/apiClient"
import { PASSKEYS_API, addPasskey, passkeyBlocked } from "@/lib/addPasskey"
import PageProblem from "@/components/ui/PageProblem"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import { Frame, Lead, Part, Said, StepLine, Wait, Way, Ways } from "./parts"
import { eatDateTime, type Passkey, type SecurityScope } from "./securityData"
import css from "./security.module.css"

export default function SecurityPasskeys({ bare }: { scope: SecurityScope; bare?: boolean }) {
  const [keys, setKeys] = useState<Passkey[] | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [blocked, setBlocked] = useState("")

  const load = useCallback(async () => {
    setFailed(null)
    try {
      const { data } = await apiClient.get(PASSKEYS_API)
      setKeys(Array.isArray(data?.items) ? data.items : [])
    } catch (error) {
      setFailed(error)
    }
  }, [])
  useEffect(() => { setBlocked(passkeyBlocked()); void load() }, [load])

  const register = async () => {
    setNote(null)
    setBusy(true)
    try {
      const { item } = await addPasskey()
      setKeys((prev) => [item, ...(prev ?? [])])
      setNote({ text: "Passkey added. Use it next time you sign in." })
    } catch (e: any) {
      setNote({ bad: true, text: String(e?.message || "The passkey was not added. Try again.") })
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    setNote(null)
    setBusy(true)
    try {
      const res = await fetch(`${PASSKEYS_API}/${id}`, { method: "DELETE", credentials: "include" })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        setNote({ bad: true, text: body?.error || "The passkey was not removed. Try again." })
        return
      }
      setKeys((prev) => (prev ?? []).filter((k) => k.id !== id))
      setRemoving(null)
      setNote({ text: "Passkey removed." })
    } catch {
      setNote({ bad: true, text: "The passkey was not removed. Try again." })
    } finally {
      setBusy(false)
    }
  }

  if (failed && !keys) return <Frame bare={bare}><PageProblem what="page" title="Your passkeys did not open" cause={failed} onRetry={load} compact /></Frame>
  if (!keys) return <Frame bare={bare}><Wait label="Loading your passkeys" /></Frame>

  return (
    <Frame bare={bare}>
      <Lead label="Passkeys" big={keys.length ? `${keys.length} saved` : "None yet"} warm={Boolean(blocked)} says={blocked || "Only the real NoLSAF can ask for it, and your fingerprint or face never leaves your device."}>
        {blocked ? null : <button type="button" className={pay.go} disabled={busy} onClick={() => void register()}><Fingerprint aria-hidden />{busy && !removing ? "Waiting for your device" : "Add a passkey"}</button>}
      </Lead>
      <StepLine label="How to add a passkey" steps={[
        { Icon: Plus, name: "Add", text: "Press the button" },
        { Icon: Smartphone, name: "Choose", text: "This device or a key" },
        { Icon: ScanFace, name: "Confirm", text: "Finger, face or PIN" },
      ]} />
      {note ? <Said {...note} /> : null}
      {keys.length ? (
        <Part title="Devices that open your account">
          <Ways>
            {keys.map((key) => (
              <Way key={key.id} Icon={KeyRound} name={key.name || "Passkey"} text={removing === key.id ? "It will no longer sign you in." : key.createdAt ? `Added ${eatDateTime(key.createdAt).day}` : "Added earlier"} warm={removing === key.id}
                side={removing === key.id
                  ? <span className={css.pair}><button type="button" className={css.off} disabled={busy} onClick={() => void remove(key.id)}>{busy ? "Removing" : "Remove"}</button><button type="button" className={pay.plain} disabled={busy} onClick={() => setRemoving(null)}>Keep</button></span>
                  : <button type="button" className={pay.ghost} aria-label={`Remove ${key.name || "passkey"}`} onClick={() => setRemoving(key.id)}>Remove</button>} />
            ))}
          </Ways>
        </Part>
      ) : null}
    </Frame>
  )
}
