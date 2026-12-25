"use client";

// All customers in three groups: paid for a stay, booked without paying, never
// booked. Each group shows only what applies to it. A row opens the customer.
// Suspending is done on the customer's own page, where a reason is asked for.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BadgeCheck, BedDouble, CalendarClock, CalendarDays, Car, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, CircleDashed, Compass, KeyRound, Loader2, Search, ShieldCheck, UserRound, UsersRound, Wallet, X, type LucideIcon } from "lucide-react";
import SignInResetDialog, { resetOutcome } from "@/components/admin/SignInReset";
import DatePicker from "@/components/ui/DatePicker";
import PageProblem from "@/components/ui/PageProblem";
import { useSocket } from "@/hooks/useSocket";
import { useAdminHref } from "@/lib/adminRecordRefs";
import apiClient from "@/lib/apiClient";
import { customerMark, customerName, givenName, joinedVia, servicesOf, type CustomerFigures, type CustomerRow, type Stage } from "@/lib/customersSheet";
import { phoneCell } from "@/lib/ownersSheet";
import { money } from "@/lib/paymentDesk";
import css from "./customers.module.css";

const SIZE = 12, TILES = 6;
type Filters = { stage: string; status: string; registrationStatus: string; verified: string; booked: string; holdsRole: string; from: string; to: string };
const NONE: Filters = { stage: "", status: "", registrationStatus: "", verified: "", booked: "", holdsRole: "", from: "", to: "" }, KEYS = Object.keys(NONE) as Array<keyof Filters>;
/** Roles held beside being a customer. The server names and counts them; -1 means it could not count. */
type Role = { value: string; label: string; groupLabel: string; count: number };
const FIGURES: Array<[string, Partial<Filters>, (f: CustomerFigures) => number, boolean?]> = [
  ["Everyone", {}, (f) => f.totalCustomers], ["Paid a stay", { stage: "PAID" }, (f) => f.paid], ["Booked, no paid stay", { stage: "TRIED" }, (f) => f.booked - f.paid], ["Never booked", { stage: "NEVER" }, (f) => f.totalCustomers - f.booked],
  ["Not verified", { verified: "no" }, (f) => f.totalCustomers - f.verified, true], ["Details missing", { registrationStatus: "INCOMPLETE" }, (f) => f.incomplete, true], ["Suspended", { status: "SUSPENDED" }, (f) => f.suspended, true],
];
const SORTS: Array<[string, string]> = [["", "In groups"], ["createdAt desc", "Newest first"], ["createdAt asc", "Oldest first"], ["name asc", "By name"], ["bookings desc", "Most stays"]];
const GROUPS: Array<[Stage, string, LucideIcon]> = [["PAID", "Paid for a stay", Wallet], ["TRIED", "Booked, no paid stay", CalendarClock], ["NEVER", "Never booked", UserRound]];
const SERVICE = { stays: [BedDouble, "stay", "stays"], tours: [Compass, "tour", "tours"], groups: [UsersRound, "group stay", "group stays"], rides: [Car, "ride", "rides"] } as const;
const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00+03:00` : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
const letters = (name: string) => name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("") || "?";

export default function CustomersListPage() {
  const hrefOf = useAdminHref();
  const [filters, setFilters] = useState<Filters | null>(null);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: CustomerRow[]; total: number; roles: Role[]; stages: Record<Stage, number> | null } | null>(null);
  const [figures, setFigures] = useState<CustomerFigures | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const [picking, setPicking] = useState(false);
  const [resetFor, setResetFor] = useState<{ id: number; name: string } | null>(null);
  const [told, setTold] = useState("");
  const asked = useRef(0);
  const { socket } = useSocket("admin-customers", { enabled: true, joinDriverRoom: false });

  // The dashboard links here with a filter in the address.
  useEffect(() => { const query = new URLSearchParams(window.location.search); setFilters(Object.fromEntries(KEYS.map((key) => [key, query.get(key) ?? ""])) as Filters); }, []);
  const load = useCallback(async () => {
    if (!filters) return;
    const mine = ++asked.current;
    setBusy(true);
    try {
      const chosen = Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), [sortBy, sortDir] = sort.split(" ");
      const { data: got } = await apiClient.get("/api/admin/users", { params: { ...chosen, role: "CUSTOMER", q: q || undefined, sortBy: sortBy || "stage", sortDir, page, perPage: SIZE } });
      if (mine !== asked.current) return;
      setData({ items: got.data ?? [], total: got.meta?.total ?? 0, roles: got.meta?.holdsRoleFilters ?? [], stages: got.meta?.stages ?? null }); setFailed(null);
      if (page > 1 && !got.data?.length) setPage(page - 1);
    } catch (cause) { if (mine === asked.current) setFailed(cause); }
    finally { if (mine === asked.current) setBusy(false); }
  }, [filters, q, sort, page]);
  const count = useCallback(() => { apiClient.get<CustomerFigures>("/api/admin/users/summary").then(({ data: got }) => setFigures(got)).catch(() => setFigures(null)); }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { count(); }, [count]);
  useEffect(() => { const next = typed.trim(); if (next === q) return; const wait = setTimeout(() => { setQ(next); setPage(1); }, 300); return () => clearTimeout(wait); }, [typed, q]);
  useEffect(() => {
    if (!socket) return;
    const refresh = () => { void load(); count(); };
    socket.on("admin:user:updated", refresh);
    return () => { socket.off("admin:user:updated", refresh); };
  }, [socket, load, count]);

  const now = filters ?? NONE, choose = (next: Partial<Filters>) => { setFilters({ ...now, ...next }); setPage(1); };
  const clear = () => { setTyped(""); setQ(""); setFilters(NONE); setPage(1); };
  const same = (want: Partial<Filters>) => !q && KEYS.every((key) => now[key] === (want[key] ?? ""));
  const only = (want: Partial<Filters>) => { const on = same(want); clear(); if (!on) setFilters({ ...NONE, ...want }); };
  const narrowed = Boolean(q) || KEYS.some((key) => now[key]), pages = Math.max(1, Math.ceil((data?.total ?? 0) / SIZE));
  const roles = (data?.roles ?? []).filter((role) => role.count !== 0 || role.value === now.holdsRole), groups = [...new Set(roles.map((role) => role.groupLabel))];

  const line = (row: CustomerRow) => {
    const given = row.deleted ? "Deleted customer" : givenName(row), name = customerName(row), mark = customerMark(row), phone = row.deleted ? null : phoneCell(row.phone), email = row.deleted ? null : row.email, used = servicesOf(row), roles = row.extraRoles ?? [], booked = used.length > 0;
    return (
      <li key={row.id} data-off={row.deleted || undefined} data-booked={booked || undefined}>
        <Link href={hrefOf("user", row.id)} className={css.row}>
          <span className={css.who}>
            <i data-colour={row.id % TILES} aria-hidden>{given && !row.deleted ? letters(given) : <UserRound />}</i>
            <span>
              <b data-none={!given || undefined}>{given ?? "Name not given"}{mark && (given || mark === "Suspended") ? <em>{mark}</em> : null}{row.twoFactorEnabled ? <ShieldCheck aria-label="Two-step sign-in is on" /> : null}</b>
              {email || phone ? <small>
                {email ? <span title={row.emailVerifiedAt ? "Email confirmed" : "Email not confirmed"} data-ok={row.emailVerifiedAt ? "" : undefined}>{row.emailVerifiedAt ? <BadgeCheck aria-label="Confirmed" /> : <CircleDashed aria-label="Not confirmed" />}{email}</span> : null}
                {phone ? <span title={phone.wrong ? "This number has the wrong length" : row.phoneVerifiedAt ? "Phone confirmed" : "Phone not confirmed"} data-ok={row.phoneVerifiedAt ? "" : undefined} data-wrong={phone.wrong || undefined}>{row.phoneVerifiedAt ? <BadgeCheck aria-label="Confirmed" /> : <CircleDashed aria-label="Not confirmed" />}{phone.text}</span> : null}
              </small> : null}
              {roles.length ? <small className={css.also}>Also {roles.map((role) => (role.active ? role.label : `${role.label} (not active)`)).join(", ")}</small> : null}
            </span>
          </span>
          {booked ? (
            <span className={css.road}>
              <span><b>{day(row.createdAt)}</b><small>joined {joinedVia(row.registrationSource)}</small></span>
              <span><b>{used.map(([key, count]) => { const [Icon, one, many] = SERVICE[key]; return <em key={key} data-service={key} title={`${count} ${count === 1 ? one : many}`}><Icon aria-label={many} />{count}</em>; })}</b><small>{row.lastBookingDate ? `last ${day(row.lastBookingDate)}` : "booked"}</small></span>
              {row.totalSpent ? <span><b>{money(row.totalSpent)}</b><small>paid, {row.paidStays} {row.paidStays === 1 ? "stay" : "stays"}</small></span> : <span data-open><b>No paid stay</b></span>}
            </span>
          ) : <span className={css.since}>{day(row.createdAt)}<small>{joinedVia(row.registrationSource)}</small></span>}
        </Link>
        {row.deleted ? null : <button type="button" className={css.key} aria-label={`Reset two-step sign-in for ${given ?? name}`} title="Reset two-step sign-in" onClick={() => { setTold(""); setResetFor({ id: row.id, name }); }}><KeyRound aria-hidden /></button>}
      </li>
    );
  };

  if (failed && !data) return <PageProblem what="customers" title="The customers did not open" cause={failed} onRetry={load} />;
  return (
    <div className={css.page}>
      <header className={css.head}>
        <h1>Customers</h1>
        <div role="group" aria-label="Show">{figures ? FIGURES.map(([name, want, read, need]) => { const n = read(figures); return need && !n ? null : <button key={name} type="button" aria-pressed={same(want)} data-need={need || undefined} onClick={() => only(want)}><b>{n.toLocaleString("en-US")}</b>{name}</button>; }) : null}</div>
      </header>
      {told ? <p className={css.told} role="status"><CircleCheck aria-hidden />{told}<button type="button" aria-label="Dismiss" onClick={() => setTold("")}><X aria-hidden /></button></p> : null}
      {failed && data ? <p className={css.told} data-bad role="alert"><CircleAlert aria-hidden />The list did not refresh. These are the last customers read.</p> : null}

      <div className={css.tools}>
        <label className={css.search}><Search aria-hidden /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, email or phone" aria-label="Search customers" />{typed ? <button type="button" aria-label="Clear search" onClick={() => setTyped("")}><X aria-hidden /></button> : null}</label>
        {roles.length ? <select value={now.holdsRole} data-on={now.holdsRole || undefined} aria-label="Other roles they hold" onChange={(e) => choose({ holdsRole: e.target.value })}><option value="">Any other role</option>{groups.map((group) => <optgroup key={group} label={group}>{roles.filter((role) => role.groupLabel === group).map((role) => <option key={role.value} value={role.value}>{role.label}{role.count > 0 ? ` (${role.count})` : ""}</option>)}</optgroup>)}</select> : null}
        <button type="button" data-on={now.from || undefined} onClick={() => setPicking(true)}><CalendarDays aria-hidden />{now.from ? (now.from === now.to ? day(now.from) : `${day(now.from)} to ${day(now.to || now.from)}`) : "Joined any day"}</button>
        <select value={sort} aria-label="Order" onChange={(e) => { setSort(e.target.value); setPage(1); }}>{SORTS.map(([value, words]) => <option key={value} value={value}>{words}</option>)}</select>
        {busy && data ? <Loader2 className={css.spin} aria-label="Reading" /> : null}
        {narrowed ? <button type="button" className={css.everyone} onClick={clear}>Show everyone</button> : null}
      </div>

      <section className={css.list} aria-label="Customers">
        {!data ? <ul aria-busy="true" aria-label="Loading customers">{[0, 1, 2, 3, 4, 5].map((n) => <li key={n} className={css.wait} />)}</ul>
          : !data.items.length ? <div className={css.empty}><UsersRound aria-hidden /><b>{narrowed ? "No customer matches" : "No customers yet"}</b>{narrowed ? <button type="button" onClick={clear}>Show everyone</button> : null}</div>
          : data.stages ? GROUPS.map(([stage, title, Icon]) => {
              const rows = data.items.filter((row) => row.stage === stage);
              return rows.length ? <section key={stage} className={css.group} data-stage={stage} data-busy={busy || undefined}><h2><i aria-hidden><Icon /></i>{title}<b>{data.stages![stage].toLocaleString("en-US")}</b></h2><ul>{rows.map(line)}</ul></section> : null;
            })
          : <div className={css.group} data-busy={busy || undefined}><ul>{data.items.map(line)}</ul></div>}
        {data?.items.length ? (
          <nav className={css.pager} aria-label="Pages">
            <span>{(page - 1) * SIZE + 1} to {Math.min(page * SIZE, data.total)} of {data.total.toLocaleString("en-US")}</span>
            <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden /></button><b>{page} / {pages}</b><button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden /></button>
          </nav>
        ) : null}
      </section>

      {picking ? (
        <div className={css.picker} role="dialog" aria-modal="true" aria-label="Choose when they joined" onKeyDown={(e) => { if (e.key === "Escape") setPicking(false); }}>
          <button type="button" aria-label="Close" onClick={() => setPicking(false)} />
          <div><DatePicker selected={now.to && now.to !== now.from ? [now.from, now.to] : now.from || undefined} onSelectAction={(picked) => { const days = (Array.isArray(picked) ? [...picked].sort() : [picked]).filter(Boolean); choose({ from: days[0] ?? "", to: days[days.length - 1] ?? "" }); }} onCloseAction={() => setPicking(false)} allowPast />{now.from ? <button type="button" onClick={() => { choose({ from: "", to: "" }); setPicking(false); }}>Any day</button> : null}</div>
        </div>
      ) : null}
      <SignInResetDialog user={resetFor} onClose={() => setResetFor(null)} onDone={(result) => { setTold(`Two-step sign-in reset for ${resetFor?.name}. ${resetOutcome(result)}`); setResetFor(null); void load(); }} />
    </div>
  );
}
