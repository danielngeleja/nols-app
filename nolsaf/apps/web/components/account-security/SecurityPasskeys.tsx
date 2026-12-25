"use client"

import React, { useEffect, useState } from "react"
import { Check, CircleAlert, Fingerprint, KeyRound, Loader2, Plus, ScanFace, Smartphone, Trash2 } from "lucide-react"
import { PASSKEYS_API, addPasskey, passkeyBlocked } from "@/lib/addPasskey"
import { eatDateTime, type Passkey, type SecurityScope } from "./securityData"

export default function SecurityPasskeys(_props: { scope: SecurityScope }) {
  const [keys, setKeys] = useState<Passkey[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [blocked, setBlocked] = useState("")

  useEffect(() => {
    setBlocked(passkeyBlocked())
    let mounted = true
    ;(async () => {
      try {
        const res = await fetch(PASSKEYS_API, { credentials: "include" })
        const body = res.ok ? await res.json().catch(() => null) : null
        if (mounted) setKeys(Array.isArray(body?.items) ? body.items : [])
      } catch {
        if (mounted) setKeys([])
      }
    })()
    return () => { mounted = false }
  }, [])

  const flash = (message: string) => {
    setNotice(message)
    setTimeout(() => setNotice(null), 4000)
  }

  const register = async () => {
    setError(null)
    setBusy(true)
    try {
      const { item } = await addPasskey()
      setKeys((prev) => [item, ...(prev ?? [])])
      flash("Passkey added. You can use it next time you sign in.")
    } catch (e: any) {
      setError(String(e?.message || "The passkey could not be added. Please try again."))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    setError(null)
    setBusy(true)
    try {
      const res = await fetch(`${PASSKEYS_API}/${id}`, { method: "DELETE", credentials: "include" })
      if (!res.ok) {
        const b = await res.json().catch(() => null)
        setError(b?.error || `The passkey could not be removed (status ${res.status}).`)
        return
      }
      setKeys((prev) => (prev ?? []).filter((k) => k.id !== id))
      setConfirmId(null)
      flash("Passkey removed.")
    } catch (e: any) {
      setError(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <section className="overflow-hidden rounded-xl border border-solid border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 px-6 py-5">
          <div>
            <h2 className="m-0 text-base font-bold text-slate-900">Your passkeys</h2>
            <p className="m-0 mt-0.5 text-xs text-slate-500">Each device you added can sign you in without a password.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold tabular-nums text-slate-600">{keys === null ? "…" : keys.length}</span>
        </div>

        {(error || notice) && (
          <div className="px-6 pb-4">
            {error ? (
              <p className="m-0 flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-200"><CircleAlert className="mt-px h-4 w-4 shrink-0" aria-hidden />{error}</p>
            ) : (
              <p className="m-0 flex items-start gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200"><Check className="mt-px h-4 w-4 shrink-0" aria-hidden />{notice}</p>
            )}
          </div>
        )}

        {keys === null ? (
          <div className="space-y-2 px-6 pb-6">{[0, 1].map((i) => <div key={i} className="h-16 rounded-xl bg-slate-50" />)}</div>
        ) : keys.length === 0 ? (
          <div className="flex flex-col items-center border-0 border-t border-solid border-slate-100 px-6 py-12 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-xl bg-emerald-50 text-[#02665e]"><Fingerprint className="h-7 w-7" aria-hidden /></span>
            <p className="m-0 mt-4 text-sm font-bold text-slate-900">No passkeys yet</p>
            <p className="m-0 mt-1 max-w-sm text-xs leading-5 text-slate-500">Add one on the phone or computer you use most. Next time, sign in with your fingerprint or face.</p>
            <button type="button" onClick={() => void register()} disabled={busy || Boolean(blocked)} className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-xl border-0 bg-[#02665e] px-4 text-sm font-bold text-white hover:bg-[#014d47] disabled:cursor-not-allowed disabled:opacity-50">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />} Add a passkey
            </button>
          </div>
        ) : (
          <ul className="m-0 list-none p-0">
            {keys.map((key) => {
              const added = key.createdAt ? eatDateTime(key.createdAt) : null
              const confirming = confirmId === key.id
              return (
                <li key={key.id} className="flex flex-wrap items-center gap-3 border-0 border-t border-solid border-slate-100 px-6 py-4">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#012a26] text-[#5eead4]"><KeyRound className="h-5 w-5" aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-900">{key.name || "Passkey"}</span>
                    <span className="block text-xs text-slate-500">{added ? `Added ${added.day}` : "Added earlier"}</span>
                  </span>
                  {confirming ? (
                    <span className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-rose-700">Remove this passkey?</span>
                      <button type="button" onClick={() => void remove(key.id)} disabled={busy} className="inline-flex h-8 items-center rounded-lg border-0 bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60">{busy ? "Removing..." : "Remove"}</button>
                      <button type="button" onClick={() => setConfirmId(null)} disabled={busy} className="inline-flex h-8 items-center rounded-lg border border-solid border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600">Keep</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirmId(key.id)} aria-label={`Remove ${key.name || "passkey"}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-solid border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700">
                      <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <aside className="space-y-5 lg:sticky lg:top-24">
        <section className="overflow-hidden rounded-xl bg-[#012a26] p-5 text-white">
          <p className="m-0 text-sm font-bold">Add a passkey on this device</p>
          <ol className="m-0 mt-3 list-none space-y-2.5 p-0 text-xs leading-5 text-white/75">
            {[
              { Icon: Plus, text: "Press Add a passkey." },
              { Icon: Smartphone, text: "Your device asks you to confirm. Choose this device or a security key." },
              { Icon: ScanFace, text: "Use your fingerprint, face or screen lock PIN. That is it." },
            ].map((step, index) => (
              <li key={index} className="flex gap-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-[#5eead4]"><step.Icon className="h-3.5 w-3.5" aria-hidden /></span><span className="pt-0.5">{step.text}</span></li>
            ))}
          </ol>
          {blocked ? (
            <p className="m-0 mt-4 rounded-xl bg-white/10 px-3 py-2.5 text-xs leading-5 text-amber-200">{blocked}</p>
          ) : (
            <button type="button" onClick={() => void register()} disabled={busy} className="mt-4 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border-0 bg-[#5eead4] text-sm font-bold text-[#012a26] hover:bg-[#8ff3e1] disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Fingerprint className="h-4 w-4" aria-hidden />}
              {busy ? "Waiting for your device..." : "Add a passkey"}
            </button>
          )}
        </section>
        <section className="rounded-xl border border-solid border-slate-200 bg-white p-5">
          <p className="m-0 text-sm font-bold text-slate-900">Why use a passkey</p>
          <ul className="m-0 mt-3 list-none space-y-2.5 p-0 text-xs leading-5 text-slate-600">
            <li className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />Nothing to remember or type.</li>
            <li className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />It only works on the real NoLSAF site, so fake login pages cannot steal it.</li>
            <li className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />Your fingerprint or face never leaves your device.</li>
          </ul>
        </section>
      </aside>
    </div>
  )
}
