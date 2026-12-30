"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Popover } from "@headlessui/react";
import { BookOpen, ChevronUp, FileText, Headphones } from "lucide-react";
import SystemHealthPopover from "@/components/SystemHealthPopover";
import apiClient from "@/lib/apiClient";
import css from "./WorkspaceFooter.module.css";

const OWNER_POLICIES = [
  { href: "/owner/terms", label: "Terms" },
  { href: "/owner/privacy", label: "Privacy" },
  { href: "/owner/cookies-policy", label: "Cookies" },
  { href: "/owner/verification-policy", label: "Verification" },
  { href: "/owner/cancellation-policy", label: "Cancellation" },
  { href: "/owner/property-owner-disbursement-policy", label: "Payouts to owners" },
] as const;

/** Policies for services only some owners have. Same rule as the sidebar: switched on for long stay, or a live event space or booking. */
function useServicePolicies() {
  const [longStay, setLongStay] = useState(false);
  const [events, setEvents] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, timeout: 10000 };
    // If a check fails the policy stays hidden.
    apiClient.get("/api/owner/long-stay/eligibility", options)
      .then(({ data }) => { if (!controller.signal.aborted) setLongStay(data?.granted === true); })
      .catch(() => undefined);
    apiClient.get("/api/owner/event-hire/approved", options)
      .then(({ data }) => { if (!controller.signal.aborted) setEvents(Boolean(data?.items?.length) || data?.hasBookings === true); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return [
    ...(longStay ? [{ href: "/owner/long-stay-policy", label: "Long stays" }] : []),
    ...(events ? [{ href: "/owner/event-hire-policy", label: "Event hire" }] : []),
  ];
}

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  return parts.length === 2 ? parts.pop()?.split(";").shift() || null : null;
}

/** The bottom bar: how NoLSAF is doing, the policies, and where to get help. */
export default function OwnerFooter() {
  const pathname = usePathname();
  const policies = [...OWNER_POLICIES, ...useServicePolicies()];
  const current = (href: string) => (pathname === href ? "page" as const : undefined);
  useEffect(() => {
    const role = getCookie("role");
    sessionStorage.setItem("navigationContext", role?.toLowerCase() || "owner");
  }, []);

  return (
    <div className={css.wrap}>
      <footer aria-label="Owner workspace resources" className={css.bar}>
        <SystemHealthPopover wide />

        <nav aria-label="Policies" className={css.policies}>
          {policies.map(({ href, label }) => <Link key={href} href={href} aria-current={current(href)}>{label}</Link>)}
        </nav>
        {/* The same links behind one button where they do not fit on the line */}
        <Popover className={css.folded}>
          <Popover.Button className={css.link}><FileText aria-hidden />Policies<ChevronUp aria-hidden /></Popover.Button>
          <Popover.Panel className={css.list}>
            {policies.map(({ href, label }) => <Popover.Button key={href} as={Link} href={href} aria-current={current(href)}>{label}</Popover.Button>)}
          </Popover.Panel>
        </Popover>

        <div className={css.help}>
          <Link href="/owner/docs" className={css.link} aria-current={current("/owner/docs")}><BookOpen aria-hidden />Docs</Link>
          <Link href="/owner/support" className={css.link} aria-current={current("/owner/support")}><Headphones aria-hidden />Help</Link>
        </div>
      </footer>
    </div>
  );
}
