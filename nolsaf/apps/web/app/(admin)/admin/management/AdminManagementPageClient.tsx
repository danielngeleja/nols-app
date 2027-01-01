"use client";

// Management home: who is on NoLSAF right now, and every admin tool hanging on
// one line by what it is for. Typing lights up the tools that match and Enter
// opens the first one.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity, BadgeCheck, Briefcase, Building2, Calendar, Car, ChevronRight, Coins, CornerDownLeft, Eye, FileBarChart, Globe, Handshake, HeartPulse, KeyRound, LayoutGrid, Mail, MapPin,
  Megaphone, MessageCircle, Mic, Network, Newspaper, Plug, Receipt, ScrollText, Search, Settings, Shield, ShieldCheck, Smartphone, Telescope, Users, Workflow, type LucideIcon,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import { whileVisible } from "@/lib/whileVisible";
import shared from "./broadcasts/broadcasts.module.css";
import css from "./management.module.css";

type Role = "visitors" | "users" | "drivers" | "owners" | "admins";
type Now = { online: Record<Role, number> | null; bookings: number | null; properties: number | null; toApprove: number };
const ROLES: Array<{ key: Role; name: string; Icon: LucideIcon }> = [{ key: "visitors", name: "Visitors", Icon: Eye }, { key: "users", name: "Customers", Icon: Users }, { key: "drivers", name: "Drivers", Icon: Car }, { key: "owners", name: "Owners", Icon: Building2 }, { key: "admins", name: "Admins", Icon: Shield }];

type Tool = { name: string; does: string; href: string; Icon: LucideIcon };
const M = "/admin/management";
const GROUPS: Array<{ name: string; Icon: LucideIcon; tools: Tool[] }> = [
  { name: "Platform", Icon: LayoutGrid, tools: [
    { name: "System settings", does: "Settings and switches", href: `${M}/settings`, Icon: Settings },
    { name: "Service availability", does: "Transport areas, payment methods", href: `${M}/service-availability`, Icon: Globe },
    { name: "Users", does: "Accounts and roles", href: `${M}/users`, Icon: Users },
    { name: "Currency", does: "Exchange rates", href: `${M}/currency`, Icon: Coins },
    { name: "Integrations", does: "Connected services", href: `${M}/integrations`, Icon: Plug },
    { name: "App distribution", does: "Phone app versions", href: `${M}/app-distribution`, Icon: Smartphone },
  ] },
  { name: "Safety", Icon: ShieldCheck, tools: [
    { name: "Audit log", does: "Who changed what, and when", href: `${M}/audit-log`, Icon: ScrollText },
    { name: "No4P OTP", does: "One-time codes", href: `${M}/no4p-otp`, Icon: KeyRound },
    { name: "IP allowlist", does: "Where admins can sign in from", href: `${M}/ip-allowlist`, Icon: Network },
    { name: "Trust verification", does: "Verified badges and checks", href: `${M}/trust-verification`, Icon: BadgeCheck },
    { name: "Lifecycle health", does: "Bookings and trips that got stuck", href: "/admin/lifecycle-health", Icon: HeartPulse },
    { name: "Observability", does: "How the servers are doing", href: "/admin/observability", Icon: Activity },
  ] },
  { name: "Daily work", Icon: Workflow, tools: [
    { name: "Bookings", does: "Every stay booked", href: `${M}/bookings`, Icon: Calendar },
    { name: "Properties", does: "Listings and approval", href: `${M}/properties`, Icon: Building2 },
    { name: "Owners", does: "People who list with us", href: `${M}/owners`, Icon: Users },
    { name: "Invoices", does: "Owner invoices", href: `${M}/invoices`, Icon: Receipt },
    { name: "Pickup points", does: "Where drivers meet guests", href: `${M}/pickup-points`, Icon: MapPin },
    { name: "Meta messaging", does: "WhatsApp and Instagram", href: "/admin/nrms/messaging", Icon: MessageCircle },
    { name: "Reports", does: "Exports and summaries", href: `${M}/reports`, Icon: FileBarChart },
  ] },
  { name: "What people see", Icon: Megaphone, tools: [
    { name: "Updates", does: "News on the website", href: `${M}/updates`, Icon: Newspaper },
    { name: "Messages to users", does: "Greetings, notices and offers", href: `${M}/broadcasts`, Icon: Megaphone },
    { name: "Newsletter", does: "Travel updates by email", href: `${M}/newsletter`, Icon: Mail },
    { name: "Careers", does: "Jobs and applications", href: `${M}/careers`, Icon: Briefcase },
    { name: "Podcasts", does: "Episodes", href: `${M}/podcasts`, Icon: Mic },
    { name: "Trust partners", does: "Partner logos and links", href: `${M}/trust-partners`, Icon: Handshake },
    { name: "NoLScope", does: "Travellers and rates", href: `${M}/nolscope`, Icon: Telescope },
  ] },
];
const TOOLS = GROUPS.flatMap((group) => group.tools.map((tool) => ({ ...tool, words: `${tool.name} ${tool.does} ${group.name}`.toLowerCase() })));
const number = (n: number) => n.toLocaleString("en-US");

export default function AdminManagementPageClient() {
  const router = useRouter();
  const [now, setNow] = useState<Now | null>(null), [typed, setTyped] = useState("");

  const load = useCallback(async () => {
    const read = (url: string) => apiClient.get(url).then(({ data }) => data, () => null);
    const [summary, bookings, properties] = await Promise.all([read("/api/admin/summary"), read("/api/admin/bookings?page=1&pageSize=1"), read("/api/admin/properties?page=1&pageSize=1")]);
    const roles = summary?.activeSessionsByRole;
    // A figure that could not be read stays unknown. It is never shown as nought.
    setNow({
      online: roles ? { visitors: Number(summary.activeVisitors) || 0, users: Number(roles.users) || 0, drivers: Number(roles.drivers) || 0, owners: Number(roles.owners) || 0, admins: Number(roles.admins) || 0 } : null,
      bookings: typeof bookings?.total === "number" ? bookings.total : null, properties: typeof properties?.total === "number" ? properties.total : null, toApprove: Number(summary?.pendingApprovals) || 0,
    });
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => whileVisible(load, 30_000), [load]);

  const wanted = typed.trim().toLowerCase(), found = wanted ? TOOLS.filter(({ words }) => wanted.split(/\s+/).every((word) => words.includes(word))) : [], lit = new Set(found.map(({ href }) => href));
  const online = now?.online, total = online ? ROLES.reduce((sum, { key }) => sum + online[key], 0) : 0;
  const figures: Record<string, number | null | undefined> = { [`${M}/bookings`]: now?.bookings, [`${M}/properties`]: now?.properties };

  return (
    <div className={shared.page}>
      <section className={shared.desk}>
        <header className={shared.top}>
          <div><h1>Management</h1></div>
          <nav className={css.roles} aria-label="Who is on NoLSAF now">
            {ROLES.map(({ key, name, Icon }) => <div key={key} data-on={online?.[key] ? "" : undefined}><i><Icon aria-hidden /></i><span><small>{online ? number(online[key]) : "..."}</small><b>{name}</b></span></div>)}
          </nav>
          <p role="status" data-on={total ? "" : undefined}><Link className={css.open} href={`${M}/online`}><b>{online ? number(total) : "..."}</b>online now<ChevronRight aria-hidden /></Link></p>
        </header>
        {now && !online ? <p className={css.unknown} role="alert">Who is online could not be read.<button type="button" onClick={() => void load()}>Try again</button></p> : null}

        <form className={css.find} role="search" onSubmit={(event) => { event.preventDefault(); if (found[0]) router.push(found[0].href); }}>
          <Search aria-hidden /><input type="search" value={typed} placeholder="Find a tool" aria-label="Find a tool" autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
          {wanted ? <span role="status">{found.length ? <><CornerDownLeft aria-hidden />{found[0].name}</> : "Nothing matches"}</span> : null}
        </form>

        <div className={css.map} data-finding={wanted ? "" : undefined}>
          {GROUPS.map(({ name, Icon, tools }) => (
            <section key={name} aria-label={name} data-none={wanted && !tools.some(({ href }) => lit.has(href)) ? "" : undefined}>
              <h2><i><Icon aria-hidden /></i>{name}</h2>
              <ul>{tools.map((tool) => { const figure = figures[tool.href], wait = tool.name === "Properties" && now?.toApprove ? now.toApprove : 0; return (
                <li key={tool.href} data-lit={lit.has(tool.href) ? "" : undefined}><Link href={tool.href}>
                  <i><tool.Icon aria-hidden /></i>
                  <span><b>{tool.name}</b><small data-wait={wait ? "" : undefined}>{wait ? `${number(wait)} to approve` : tool.does}</small></span>
                  {typeof figure === "number" ? <em>{number(figure)}</em> : null}
                </Link></li>); })}</ul>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
