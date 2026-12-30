"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Headphones, type LucideIcon } from "lucide-react";
import SystemHealthPopover from "@/components/SystemHealthPopover";
import css from "./WorkspaceFooter.module.css";

/** The bottom bar of a workspace with one policy or contract page. OwnerFooter is the same bar with several policies. */
export default function WorkspaceFooter({ label, page, helpHref }: { label: string; page: { href: string; label: string; Icon: LucideIcon }; helpHref: string }) {
  const pathname = usePathname();
  const current = (href: string) => (pathname === href ? "page" as const : undefined);
  return (
    <div className={`${css.wrap} ${css.spaced}`}>
      <footer aria-label={label} className={css.bar}>
        <SystemHealthPopover wide />
        <div className={css.help}>
          <Link href={page.href} className={css.link} aria-current={current(page.href)}><page.Icon aria-hidden />{page.label}</Link>
          <Link href={helpHref} className={css.link} aria-current={current(helpHref)}><Headphones aria-hidden />Help</Link>
        </div>
      </footer>
    </div>
  );
}
