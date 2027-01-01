"use client"

import { useCallback, useEffect, useState } from "react"
import { BadgePercent, CalendarCheck, Gift, PartyPopper, ShieldCheck } from "lucide-react"
import apiClient from "@/lib/apiClient"
import { Lead, Part, Said, Switch, Wait, Way, Ways } from "@/components/account-security/parts"
import PageProblem from "@/components/ui/PageProblem"

type Prefs = { bookings: boolean; promotions: boolean; referrals: boolean; greetings: boolean }
type Key = "promotions" | "referrals" | "greetings"

const unwrap = (payload: any): Prefs | null => payload?.data?.preferences ?? payload?.preferences ?? null

/** Guest notification choices. Booking and security messages are not optional; marketing is opt-in. */
export default function AccountNotificationsPage() {
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [saving, setSaving] = useState<Key | null>(null)
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const [failed, setFailed] = useState<unknown>(null)

  const load = useCallback(async () => {
    setFailed(null)
    try {
      const { data } = await apiClient.get("/api/account/notification-preferences")
      const found = unwrap(data)
      if (!found) throw new Error("No notification choices in the answer")
      setPrefs(found)
    } catch (error) {
      setFailed(error)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  // Each switch saves on its own, so there is no Save button to forget.
  async function change(key: Key, value: boolean) {
    if (!prefs) return
    const previous = prefs
    setPrefs({ ...prefs, [key]: value })
    setSaving(key)
    setNote(null)
    try {
      const r = await apiClient.put("/api/account/notification-preferences", { [key]: value })
      setPrefs(unwrap(r.data) ?? { ...previous, [key]: value })
      setNote({ text: "Saved" })
    } catch {
      setPrefs(previous)
      setNote({ bad: true, text: "That change was not saved. Try again." })
    } finally {
      setSaving(null)
    }
  }

  if (failed && !prefs) return <PageProblem what="page" title="Your messages did not open" cause={failed} onRetry={load} compact />
  if (!prefs) return <Wait label="Loading your messages" />

  const extra: Array<{ key: Key; Icon: typeof Gift; name: string; text: string }> = [
    { key: "promotions", Icon: BadgePercent, name: "Offers and news", text: "Seasonal prices, new places and travel ideas." },
    { key: "referrals", Icon: Gift, name: "Invites", text: "When someone joins or books with your link." },
    { key: "greetings", Icon: PartyPopper, name: "Greetings", text: "Wishes by text on days such as New Year." },
  ]
  const on = extra.filter(({ key }) => prefs[key]).length

  return (
    <>
      <Lead label="By email and text" big={on === extra.length ? "Everything" : on ? `Needed, plus ${on === 1 ? "one extra" : "two extras"}` : "Only what you need"} says="We never give your contacts to advertisers." />
      {note ? <Said {...note} /> : null}
      <Part title="Your choice" side="Saves at once">
        <Ways>
          {extra.map(({ key, Icon, name, text }) => <Way key={key} Icon={Icon} name={name} text={text} on={prefs[key]} side={<Switch on={prefs[key]} busy={saving !== null} label={name} onChange={(next) => void change(key, next)} />} />)}
        </Ways>
      </Part>
      <Part title="Always sent" side="You need these">
        <Ways>
          <Way Icon={CalendarCheck} on name="Bookings and payments" text="Check-in codes, receipts, changes and cancellations." />
          <Way Icon={ShieldCheck} on name="Account security" text="Sign-in codes, new sign-ins and password changes." />
        </Ways>
      </Part>
    </>
  )
}
