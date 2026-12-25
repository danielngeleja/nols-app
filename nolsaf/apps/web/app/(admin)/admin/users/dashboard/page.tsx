"use client";

// Customers in one picture: how far they came, what they book, when they
// joined, where their stays stand and how they proved who they are.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BadgeCheck, CalendarCheck, Mail, Phone, Repeat, ShieldCheck, Sparkles, UserX, UsersRound, Wallet } from "lucide-react";
import DeskHeader from "@/components/admin/DeskHeader";
import Picture from "@/components/admin/Picture";
import PageProblem from "@/components/ui/PageProblem";
import { useAdminHref } from "@/lib/adminRecordRefs";
import apiClient from "@/lib/apiClient";
import { clock, dayWords } from "@/lib/bookingDoor";
import { customerName, stayStates, type CustomerFigures } from "@/lib/customersSheet";
import { money } from "@/lib/paymentDesk";
import css from "./dashboard.module.css";

const LIST = "/admin/users/list", n = (count: number) => count.toLocaleString("en-US");
const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

export default function CustomersDashboardPage() {
  const hrefOf = useAdminHref();
  const [data, setData] = useState<CustomerFigures | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const [readAt, setReadAt] = useState("");
  const load = useCallback(async () => {
    setBusy(true);
    try { const { data: got } = await apiClient.get<CustomerFigures>("/api/admin/users/summary"); setData(got); setFailed(null); setReadAt(new Date().toISOString()); }
    catch (cause) { setFailed(cause); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (failed && !data) return <PageProblem what="customer figures" title="The customer figures did not open" cause={failed} onRetry={load} />;
  if (!data) return <div className={css.wait} aria-busy="true" aria-label="Loading customer figures"><i /><i /><i /></div>;

  const states = stayStates(data.stays), proved = [
    { name: "Email", Icon: Mail, count: data.email }, { name: "Phone", Icon: Phone, count: data.phone }, { name: "Two-step sign-in", Icon: ShieldCheck, count: data.twoStep }, { name: "Nothing yet", Icon: UserX, count: Math.max(0, data.totalCustomers - data.verified), need: true, href: `${LIST}?verified=no` },
  ];
  return (
    <div className={css.page}>
      <DeskHeader title="Customers" busy={busy} onRefresh={() => void load()} updated={failed ? "Not refreshed. These are the last figures read." : readAt ? `Read ${clock(readAt)} EAT` : ""}>
        <p className={css.lead}><span><Sparkles aria-hidden /><b>{n(data.newCustomersLast7Days)}</b> new this week</span><span><Wallet aria-hidden /><b>{money(data.paidForStays)}</b> paid for stays</span></p>
      </DeskHeader>

      <Picture label="All customers in one picture" unit={["booking", "bookings"]} months={data.months} hrefOfMonth={(m) => `${LIST}?from=${m.from}&to=${m.to}`}
        steps={[
          { name: "Joined", Icon: UsersRound, count: data.totalCustomers, href: LIST }, { name: "Verified", Icon: BadgeCheck, count: data.verified, href: `${LIST}?verified=yes` }, { name: "Booked", Icon: CalendarCheck, count: data.booked, href: `${LIST}?booked=yes` },
          { name: "Paid a stay", Icon: Wallet, count: data.paid, href: "/admin/users/bookings" }, { name: "Came back", Icon: Repeat, count: data.repeat, href: "/admin/users/bookings" },
        ]}
        slices={[{ name: "Stays", count: data.services.stays, tone: "deep" }, { name: "Tours", count: data.services.tours, tone: "orange" }, { name: "Group stays", count: data.services.groups, tone: "blue" }, { name: "Rides", count: data.services.rides, tone: "olive" }]} />

      <div className={css.more}>
        <section>
          <h2>Where their stays stand</h2>
          <div className={css.bar} role="img" aria-label={states.map((s) => `${s.count} ${s.name.toLowerCase()}`).join(", ")}>{states.map((s) => s.count ? <i key={s.name} data-tone={s.tone} style={{ flexGrow: s.count }} title={`${s.name}: ${s.count}`} /> : null)}</div>
          <ul className={css.states}>{states.map((s) => <li key={s.name} data-zero={!s.count || undefined}><i data-tone={s.tone} aria-hidden /><b>{n(s.count)}</b>{s.name}</li>)}</ul>

          <h2>What they have confirmed</h2>
          <ul className={css.proved}>{proved.map(({ name, Icon, count, need, href }) => { const line = <><Icon aria-hidden /><span>{name}</span><i aria-hidden><i style={{ width: `${share(count, data.totalCustomers)}%` }} /></i><b>{n(count)}</b></>; return <li key={name} data-need={(need && count > 0) || undefined}>{href ? <Link href={href}>{line}</Link> : <div>{line}</div>}</li>; })}</ul>
        </section>

        <section>
          <h2><Sparkles aria-hidden />Newest customers<Link href={LIST}>See all<ArrowRight aria-hidden /></Link></h2>
          {data.recent.length ? <ul className={css.recent}>{data.recent.map((row) => (
            <li key={row.id}><Link href={hrefOf("user", row.id)}>
              <span><b>{customerName(row)}</b><small>{row.name && (row.email || row.phone) ? row.email || row.phone : "Name not given yet"}</small></span>
              <em><Mail data-on={row.emailVerifiedAt ? "" : undefined} aria-label={row.emailVerifiedAt ? "Email confirmed" : "Email not confirmed"} /><Phone data-on={row.phoneVerifiedAt ? "" : undefined} aria-label={row.phoneVerifiedAt ? "Phone confirmed" : "Phone not confirmed"} /></em>
              <time dateTime={row.createdAt}>{dayWords(row.createdAt)}, {clock(row.createdAt)}</time><ArrowRight aria-hidden />
            </Link></li>))}</ul> : <p>No customer has joined yet.</p>}
        </section>
      </div>
    </div>
  );
}
