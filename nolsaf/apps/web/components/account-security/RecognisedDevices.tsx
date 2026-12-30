"use client"

import React, { useEffect, useState } from "react"
import { MonitorSmartphone } from "lucide-react"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import { Frame, Part, Said, Wait, Way, Ways } from "./parts"
import { eatDateTime, relativeTime } from "./securityData"

type Device = {
  id: string
  name: string
  firstSignInAt: string
  lastSignInAt: string
  signIns: number
  current: boolean
}

/**
 * Devices that sign in without a "new sign-in" alert. Removing one only means
 * its next sign-in alerts again; signing a device out is the sessions list.
 */
export default function RecognisedDevices({ bare }: { bare?: boolean }) {
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = async () => {
    setError(null)
    try {
      const res = await fetch("/api/account/security/recognised-devices", { credentials: "include" })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setError(body?.error || body?.message || "Your devices could not be loaded.")
        setDevices([])
        return
      }
      setDevices(body?.data?.devices || body?.devices || [])
    } catch {
      setError("Your devices could not be loaded.")
      setDevices([])
    }
  }

  useEffect(() => { void load() }, [])

  const forget = async (id: string) => {
    setBusy(id)
    setError(null)
    try {
      const res = await fetch("/api/account/security/recognised-devices/forget", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        setError(body?.error || body?.message || "The device could not be removed.")
        return
      }
      setDevices((prev) => (prev ?? []).filter((d) => d.id !== id))
    } catch {
      setError("The device could not be removed.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Frame bare={bare}>
      <Part title="Devices we know" side="They sign in without an alert">
        {error ? <Said bad text={error} /> : null}
        {devices === null ? <Wait label="Loading your devices" /> : devices.length ? (
          <Ways>
            {devices.map((device) => (
              <Way key={device.id} Icon={MonitorSmartphone} on={device.current} name={device.name} tag={device.current ? "This device" : undefined}
                text={`Last used ${relativeTime(device.lastSignInAt)}, ${eatDateTime(device.lastSignInAt).time} · ${device.signIns} sign-in${device.signIns === 1 ? "" : "s"}`}
                side={<button type="button" className={pay.ghost} disabled={busy === device.id} onClick={() => void forget(device.id)}>{busy === device.id ? "Removing" : "Remove"}</button>} />
            ))}
          </Ways>
        ) : error ? null : <p className={pay.none}>Each browser you sign in from shows here.</p>}
      </Part>
    </Frame>
  )
}
