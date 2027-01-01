"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { BedDouble, Car, Check, Compass, Download, SlidersHorizontal, Trash2, UserRound, Users, X } from "lucide-react"
import apiClient from "@/lib/apiClient"
import { Lead, Part, Said, StepLine, Switch, Wait, Way, Ways, type Step } from "@/components/account-security/parts"
import css from "@/components/account-security/security.module.css"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import PageProblem from "@/components/ui/PageProblem"
import { renderAndPrintAdminReport, updateAdminReportPrintWindowStatus } from "@/lib/adminReportPrint"
import DataRequestDialog, { type DataFormat } from "./DataRequestDialog"
import { buildCustomerDataReportHtml, customerDataReportReference, type AccountExport } from "@/lib/customerDataReport"

type Summary = {
  memberSince: string
  profile: { hasName: boolean; hasEmail: boolean; hasPhone: boolean }
  counts: { stays: number; completedStays: number; upcomingStays: number; rides: number; welcomes: number; tours?: number; groupStays?: number; reviews?: number; saved?: number }
  welcomePreferences: { saved: boolean; shareWithProperty: boolean; celebrateOptIn: boolean; drinkLikes: string[]; dietaryTags: string[] }
  lastExportAt: string | null
  /** Three wrong codes lock data downloads until NoLSAF support unlocks them. */
  exportLocked?: boolean
}

const EAT = "Africa/Dar_es_Salaam"
const DRINK: Record<string, string> = { TEA_COFFEE: "Tea or coffee", FRESH_JUICE: "Fresh juice", SOFT_DRINK: "Soft drink", WATER: "Water", MOCKTAIL: "Mocktail" }
const DIET: Record<string, string> = { NO_SUGAR: "No sugar", LACTOSE_FREE: "Lactose-free", NUT_ALLERGY: "Nut allergy", VEGETARIAN: "Vegetarian" }
const when = (iso: string) => {
  const d = new Date(iso)
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: EAT })} EAT`
}
const unwrap = (payload: any): Summary | null => payload?.data?.counts ? payload.data : payload?.counts ? payload : null

/** Who can see each kind of data. Kept in one place so the page and the policy say the same thing. */
const ACCESS: Array<{ what: string; you: string; nolsaf: string; property: string; advertisers: string }> = [
  { what: "Name and phone", you: "yes", nolsaf: "yes", property: "Your stay", advertisers: "no" },
  { what: "Stays and rides", you: "yes", nolsaf: "yes", property: "Their own", advertisers: "no" },
  { what: "Welcome preferences", you: "yes", nolsaf: "yes", property: "If shared", advertisers: "no" },
]
const cell = (value: string) => value === "yes" ? <Check aria-label="Yes" /> : value === "no" ? <X aria-label="Never" /> : value

/** Guest privacy: what the account holds, who sees it, a copy on demand, and the way out. */
export default function AccountPrivacyPage() {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [exporting, setExporting] = useState<"" | "pdf" | "json">("")
  // Both formats go through the request window: questions, then a code to a verified contact.
  const [requesting, setRequesting] = useState<DataFormat | null>(null)
  const [sharing, setSharing] = useState(false)
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await apiClient.get("/api/account/data-summary")
      const found = unwrap(r.data)
      if (!found) throw new Error("No data summary in the answer")
      setSummary(found)
      setFailed(null)
    } catch (error) {
      setFailed(error)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const exportFailed = (cause: any) => setStatus({ tone: "error", text: cause?.response?.status === 429 ? "Too many requests. Wait a few minutes and try again." : "Your data could not be prepared. Try again." })

  const grantHeader = (grant: string) => ({ headers: { "X-Data-Export-Grant": grant } })

  // The readable copy: our report template, saved as PDF from the print dialog (phones included).
  // The print window was opened by the confirming click in the request window.
  async function downloadPdf(grant: string, printWindow: Window) {
    setExporting("pdf")
    setStatus(null)
    try {
      const { data } = await apiClient.get<AccountExport>("/api/account/export", grantHeader(grant))
      updateAdminReportPrintWindowStatus(printWindow, "preview")
      const generated = new Date(data.exportedAt || Date.now())
      const reportRef = customerDataReportReference(generated)
      let barcodeDataUrl: string | null = null
      try {
        const mod: any = await import("jsbarcode")
        const JsBarcode: any = mod?.default ?? mod
        const svgNode = document.createElementNS("http://www.w3.org/2000/svg", "svg")
        JsBarcode(svgNode, reportRef, { format: "CODE128", displayValue: false, margin: 0, width: 1.1, height: 30, background: "#ffffff", lineColor: "#0b1220" })
        barcodeDataUrl = `data:image/svg+xml;base64,${window.btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(svgNode))))}`
      } catch { barcodeDataUrl = null }
      const html = buildCustomerDataReportHtml(data, { logoUrl: new URL("/assets/NoLS2025-04.png", window.location.origin).toString(), reportRef, barcodeDataUrl })
      await renderAndPrintAdminReport(printWindow, html)
      setStatus({ tone: "ok", text: "Choose Save as PDF in the print window" })
      void load()
    } catch (cause: any) {
      if (!printWindow.closed) printWindow.close()
      exportFailed(cause)
    } finally {
      setExporting("")
    }
  }

  // The machine-readable copy, for moving data to another service.
  async function downloadJson(grant: string) {
    setExporting("json")
    setStatus(null)
    try {
      const r = await apiClient.get("/api/account/export", { responseType: "blob", ...grantHeader(grant) })
      const url = URL.createObjectURL(r.data as Blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `nolsaf-my-data-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setStatus({ tone: "ok", text: "Downloaded" })
      void load()
    } catch (cause: any) {
      exportFailed(cause)
    } finally {
      setExporting("")
    }
  }

  async function setShare(on: boolean) {
    if (!summary) return
    const previous = summary
    setSummary({ ...summary, welcomePreferences: { ...summary.welcomePreferences, shareWithProperty: on } })
    setSharing(true)
    setStatus(null)
    try {
      await apiClient.patch("/api/customer/karibu/preferences/sharing", { shareWithProperty: on })
      setStatus({ tone: "ok", text: on ? "Sharing turned on" : "Sharing turned off" })
    } catch {
      setSummary(previous)
      setStatus({ tone: "error", text: "That change was not saved. Try again." })
    } finally {
      setSharing(false)
    }
  }

  if (failed && !summary) return <PageProblem what="page" title="Your data page did not open" cause={failed} onRetry={load} compact />
  if (!summary) return <Wait label="Loading your data" />

  const { counts, profile, welcomePreferences: wp } = summary
  const missing = [!profile.hasName && "name", !profile.hasEmail && "email", !profile.hasPhone && "phone"].filter(Boolean) as string[]
  const likes = [...wp.drinkLikes.map((d) => DRINK[d] ?? d), ...wp.dietaryTags.map((t) => DIET[t] ?? t)]
  const locked = Boolean(summary.exportLocked)
  const steps: Step[] = [
    { Icon: UserRound, name: "Details", text: missing.length ? `Add ${missing.join(" and ")}` : "Complete", href: "/account/profile", held: missing.length > 0 },
    { Icon: BedDouble, name: "Stays", text: String(counts.stays), href: "/account/bookings" },
    { Icon: Car, name: "Rides", text: String(counts.rides), href: "/account/rides" },
    { Icon: Users, name: "Group stays", text: String(counts.groupStays ?? 0), href: "/account/group-stays" },
    { Icon: Compass, name: "Tours", text: String(counts.tours ?? 0), href: "/account/tour-packages" },
  ]

  return (
    <>
      <Lead label="Your data" big="Never sold" says={<>With NoLSAF since {new Date(summary.memberSince).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: EAT })}. {summary.lastExportAt ? `Last copy taken ${when(summary.lastExportAt)}.` : "You have not taken a copy yet."}</>}>
        <button type="button" className={pay.go} onClick={() => setRequesting("pdf")} disabled={!!exporting || locked}><Download aria-hidden />{exporting === "pdf" ? "Preparing" : "Download my data"}</button>
      </Lead>
      <StepLine label="What your account holds" steps={steps} />
      {status ? <Said text={status.text} bad={status.tone === "error"} /> : null}
      {locked ? <p className={css.wrong} role="alert">Downloads are locked after too many wrong codes. Write to <a href="mailto:support@nolsaf.com">support@nolsaf.com</a> and we unlock them once we know it is you.</p> : null}

      <Part title="Your choices">
        <Ways>
          <Way Icon={SlidersHorizontal} on={wp.shareWithProperty} name="Share my welcome preferences"
            text={<>{likes.length ? `${likes.join(", ")}. ` : "Nothing to share yet. "}Seen only by the place you stay, during your stay. <Link href="/account/karibu#preferences">{likes.length ? "Edit" : "Add them"}</Link></>}
            side={<Switch on={wp.shareWithProperty} busy={sharing} label="Share my welcome preferences" onChange={(next) => void setShare(next)} />} />
          <Way Icon={Download} name="Copy for another service" text={<>A JSON file. Each copy holds up to 1,000 recent records of each kind. For more, write to <a href="mailto:privacy@nolsaf.com">privacy@nolsaf.com</a>.</>}
            side={<button type="button" className={pay.ghost} disabled={!!exporting || locked} onClick={() => setRequesting("json")}>{exporting === "json" ? "Preparing" : "Get it"}</button>} />
          <Way Icon={Trash2} warm={counts.upcomingStays > 0} name="Delete my account"
            text={counts.upcomingStays ? `First finish or cancel your ${counts.upcomingStays === 1 ? "upcoming stay" : `${counts.upcomingStays} upcoming stays`}.` : "Removes your personal data. The law makes us keep receipts."}
            side={<Link href="/account-deletion" className={pay.ghost}>See how</Link>} />
        </Ways>
      </Part>

      <Part title="Who sees what">
        <div className={css.sees}>
          <table>
            <thead><tr><th scope="col" aria-label="Data" />{["You", "NoLSAF", "Property", "Adverts"].map((who) => <th key={who} scope="col">{who}</th>)}</tr></thead>
            <tbody>
              {ACCESS.map((row) => (
                <tr key={row.what}><th scope="row">{row.what}</th>{[row.you, row.nolsaf, row.property, row.advertisers].map((value, i) => <td key={i} data-no={value === "no" || undefined}>{cell(value)}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <p><Link href="/privacy">Read the privacy policy</Link></p>
        </div>
      </Part>

      {requesting && (
        <DataRequestDialog
          format={requesting}
          onClose={() => { setRequesting(null); void load() }}
          onVerified={async (grant, format, printWindow) => {
            if (format === "pdf" && printWindow) await downloadPdf(grant, printWindow)
            else await downloadJson(grant)
          }}
        />
      )}
    </>
  )
}
