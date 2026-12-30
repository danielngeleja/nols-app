"use client"

import { useEffect, useRef } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell, Fingerprint, History, KeyRound, LayoutGrid, LockKeyhole, Smartphone } from "lucide-react"
import pay from "@/components/owner-payouts/owner-payouts.module.css"
import css from "./security.module.css"
import type { SecurityScope } from "./securityData"

const EXTRA_ICONS = { notifications: Bell, privacy: LockKeyhole } as const

export const sectionsFor = (scope: SecurityScope) => [
  { href: scope.base, label: "Overview", Icon: LayoutGrid, title: "Account security", blurb: scope.overviewBlurb },
  { href: `${scope.base}/password`, label: "Password", Icon: KeyRound, title: "Password", blurb: "Change the password you use to sign in." },
  { href: `${scope.base}/2fa`, label: "Two-step verification", Icon: Smartphone, title: "Two-step verification", blurb: "Ask for a code after your password, so a stolen password alone cannot get in." },
  { href: `${scope.base}/passkeys`, label: "Passkeys", Icon: Fingerprint, title: "Passkeys", blurb: "Sign in with your fingerprint, face or device PIN instead of a password." },
  { href: `${scope.base}/login-history`, label: "Sign-in history", Icon: History, title: "Sign-in history", blurb: "Every recent sign-in to your account. Anything you do not recognise, act on it." },
  ...(scope.extraSections ?? []).map((s) => ({ href: `${scope.base}/${s.slug}`, label: s.label, Icon: EXTRA_ICONS[s.icon], title: s.title, blurb: s.blurb })),
]

/** One card: the name of the area, its pages as tabs, and the open page (drawn `bare`) under them. */
export default function SecurityShell({ scope, className, children }: { scope: SecurityScope; className?: string; children: React.ReactNode }) {
  const pathname = usePathname() || scope.base
  const sections = sectionsFor(scope)
  const current = [...sections].sort((a, b) => b.href.length - a.href.length).find((s) => pathname === s.href || pathname.startsWith(`${s.href}/`)) ?? sections[0]
  const tabs = useRef<HTMLElement>(null)
  // On a phone the row is wider than the screen, so the open page is brought into view.
  useEffect(() => {
    const row = tabs.current, open = row?.querySelector<HTMLElement>("[aria-current]")
    if (row && open) row.scrollLeft = open.offsetLeft - row.offsetLeft - (row.clientWidth - open.offsetWidth) / 2
  }, [current.href])

  return (
    <div className={className ?? "box-border w-full min-w-0 px-3 pb-12 sm:px-5 lg:px-6"}>
      <div className={pay.card}>
        <header className={pay.top}>
          <h1>Account security</h1>
          <p>{current.blurb}</p>
          <nav ref={tabs} className={`${pay.tabs} ${css.rooms}`} aria-label="Security pages">
            {sections.map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={href === current.href ? "page" : undefined}><Icon aria-hidden />{label}</Link>)}
          </nav>
        </header>
        {children}
      </div>
    </div>
  )
}
