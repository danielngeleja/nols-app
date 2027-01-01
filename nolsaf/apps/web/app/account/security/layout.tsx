"use client"

import { useEffect, useRef } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { sectionsFor } from "@/components/account-security/SecurityShell"
import { CUSTOMER_SECURITY } from "@/components/account-security/securityData"
import AccountCard from "@/components/account/AccountCard"
import css from "@/components/account-security/security.module.css"

const SECTIONS = sectionsFor(CUSTOMER_SECURITY)

export default function AccountSecurityLayout({ children }: { children: React.ReactNode }) {
  const path = (usePathname() || CUSTOMER_SECURITY.base).replace(/\/+$/, "")
  const current = SECTIONS.find((section) => section.href !== CUSTOMER_SECURITY.base && `${path}/`.startsWith(`${section.href}/`)) ?? SECTIONS[0]
  const pages = useRef<HTMLElement>(null)
  // On a phone the row is wider than the screen, so the open page is brought into view.
  useEffect(() => {
    const row = pages.current, open = row?.querySelector<HTMLElement>("[aria-current]")
    if (row && open) row.scrollLeft = open.offsetLeft - row.offsetLeft - (row.clientWidth - open.offsetWidth) / 2
  }, [current.href])
  return (
    // The account layout already provides the page container; nesting a second one doubled the gutters.
    <div className="w-full min-w-0 space-y-4 pb-6 [&_*]:box-border">
      <AccountCard title="Security" says={<p>{current.blurb}</p>}>
        <nav ref={pages} className={css.pages} aria-label="Security pages">
          {SECTIONS.map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={href === current.href ? "page" : undefined}><Icon aria-hidden />{label}</Link>)}
        </nav>
        {children}
      </AccountCard>
    </div>
  )
}
