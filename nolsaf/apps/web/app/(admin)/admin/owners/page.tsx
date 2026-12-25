"use client";

// Owners: one picture of them all, then each owner with the road they have
// walked, from account to payments. Every mark in the picture filters the list.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Building2, CalendarDays, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Download, IdCard, Loader2, Phone, Radar, Search, UserCheck, UsersRound, Wallet, X, type LucideIcon } from "lucide-react";
import Picture, { type Month } from "@/components/admin/Picture";
import DatePicker from "@/components/ui/DatePicker";
import PageProblem from "@/components/ui/PageProblem";
import { useSocket } from "@/hooks/useSocket";
import { useAdminHref } from "@/lib/adminRecordRefs";
import apiClient from "@/lib/apiClient";
import { dayWords } from "@/lib/bookingDoor";
import { ownerName, phoneCell, roadOf, type OwnerRow } from "@/lib/ownersSheet";
import css from "./owners.module.css";

const SIZE = 10, TILE_COLOURS = 6;
type Filters = { properties: string; nrms: string; payments: string; kyc: string; account: string };
const NONE: Filters = { properties: "", nrms: "", payments: "", kyc: "", account: "" };
/** The five stops of the road, each also a filter. */
const STOPS: Array<{ key: keyof Filters; name: string; Icon: LucideIcon; options: Array<[string, string]> }> = [
  { key: "account", name: "Account", Icon: UserCheck, options: [["ACTIVE", "Active"], ["SUSPENDED", "Suspended"], ["DELETED", "Deleted"]] },
  { key: "kyc", name: "Identity", Icon: IdCard, options: [["PENDING_KYC", "To check"], ["APPROVED_KYC", "Approved"], ["REJECTED_KYC", "Rejected"], ["NONE", "Not sent"]] },
  { key: "properties", name: "Places", Icon: Building2, options: [["yes", "Has some"], ["no", "None yet"]] },
  { key: "nrms", name: "NRMS", Icon: Radar, options: [["yes", "On"], ["no", "Off"]] },
  { key: "payments", name: "Payments", Icon: Wallet, options: [["yes", "Ready"], ["no", "None"]] },
];
/** How far owners have come, over the list. */
const STEPS: Array<[string, string, LucideIcon, Partial<Filters>]> = [["", "Joined", UsersRound, {}], ["APPROVED_KYC", "Identity approved", IdCard, { kyc: "APPROVED_KYC" }], ["HAS_PLACES", "Has a place", Building2, { properties: "yes" }], ["NRMS_ACTIVE", "On NRMS", Radar, { nrms: "yes" }], ["PAYMENTS_ACTIVE", "Payments ready", Wallet, { payments: "yes" }]];
const ACCOUNTS = [["ACTIVE", "Active", "deep"], ["SUSPENDED", "Suspended", "orange"], ["DELETED", "Deleted", "grey"]] as const;
const SORTS: Array<[string, string]> = [["", "Newest first"], ["createdAt asc", "Oldest first"], ["name asc", "By name"], ["properties desc", "Most places"]];
/** What waits for an admin. Shown only when there is some. */
const WAITING: Array<[string, (count: number) => string, Partial<Filters>]> = [["PENDING_KYC", (n) => `${n} ${n === 1 ? "identity" : "identities"} to check`, { kyc: "PENDING_KYC" }], ["NRMS_NO_PAYMENTS", (n) => `${n} on NRMS without payments`, { nrms: "yes", payments: "no" }]];
const joined = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
const letters = (row: OwnerRow) => (row.deleted ? "" : row.name || row.email || "").trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("");

export default function AdminOwnersPage() {
  const hrefOf = useAdminHref();
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState<Filters>(NONE);
  const [dates, setDates] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [sort, setSort] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: OwnerRow[]; total: number } | null>(null);
  const [counts, setCounts] = useState<{ figures: Record<string, number>; months: Month[] } | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bad, setBad] = useState("");
  const asked = useRef(0);
  const { socket } = useSocket("admin-owners", { enabled: true, joinDriverRoom: false });
  const [from, to] = [dates[0], dates[dates.length - 1]];

  const askFor = useCallback(() => ({ ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), q: q || undefined, from, to, sortBy: sort.split(" ")[0] || undefined, sortDir: sort.split(" ")[1] }), [filters, q, from, to, sort]);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    setBusy(true);
    try {
      const { data: got } = await apiClient.get("/api/admin/owners", { params: { ...askFor(), page, pageSize: SIZE } });
      if (mine !== asked.current) return;
      setData(got); setFailed(null);
      if (page > 1 && !got.items.length) setPage(page - 1);
    } catch (cause) { if (mine === asked.current) setFailed(cause); }
    finally { if (mine === asked.current) setBusy(false); }
  }, [askFor, page]);
  const loadCounts = useCallback(() => { apiClient.get("/api/admin/owners/counts").then(({ data: { months, ...figures } }) => setCounts({ figures, months: months ?? [] })).catch(() => setCounts(null)); }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => { const next = typed.trim(); if (next === q) return; const wait = setTimeout(() => { setQ(next); setPage(1); }, 300); return () => clearTimeout(wait); }, [typed, q]);
  useEffect(() => {
    if (!socket) return;
    const refresh = () => { void load(); loadCounts(); }, events = ["admin:owner:updated", "admin:kyc:updated"];
    events.forEach((name) => socket.on(name, refresh));
    return () => events.forEach((name) => socket.off(name, refresh));
  }, [socket, load, loadCounts]);

  const choose = (next: Partial<Filters>) => { setFilters({ ...filters, ...next }); setPage(1); };
  const clear = () => { setTyped(""); setQ(""); setFilters(NONE); setDates([]); setPage(1); };
  const narrowed = Boolean(q || from || Object.values(filters).some(Boolean)), pages = Math.max(1, Math.ceil((data?.total ?? 0) / SIZE));
  const same = (want: Partial<Filters>) => !q && !from && (Object.keys(NONE) as Array<keyof Filters>).every((key) => filters[key] === (want[key] ?? ""));
  const only = (want: Partial<Filters>) => { const on = same(want); clear(); if (!on) setFilters({ ...NONE, ...want }); };
  const download = async () => {
    setSaving(true); setBad("");
    try {
      const { data: file } = await apiClient.get("/api/admin/owners/export.csv", { params: askFor(), responseType: "blob" });
      const url = URL.createObjectURL(new Blob([file], { type: "text/csv" })), link = document.createElement("a");
      link.href = url; link.download = `owners-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
    } catch { setBad("The file was not made. Try again."); } finally { setSaving(false); }
  };

  if (failed && !data) return <PageProblem what="owners" title="The owners did not open" cause={failed} onRetry={load} />;

  return (
    <div className={css.page}>
      <header className={css.head}>
        <h1>Owners</h1>
        {counts ? WAITING.map(([key, words, want]) => counts.figures[key] ? <button key={key} type="button" className={css.waiting} aria-pressed={same(want)} onClick={() => only(want)}><CircleAlert aria-hidden />{words(counts.figures[key])}</button> : null) : null}
        <button type="button" className={css.save} onClick={() => void download()} disabled={saving} aria-label="Download these owners" title="Download these owners">{saving ? <Loader2 className={css.spin} aria-hidden /> : <Download aria-hidden />}</button>
      </header>
      {bad || (failed && data) ? <p className={css.bad} role="alert">{bad || "The list did not refresh. These are the last owners read."}</p> : null}

      {counts ? <Picture label="All owners in one picture" unit={["owner", "owners"]} months={counts.months} from={from} to={to} onMonth={(m) => { const on = m.from === from && m.to === to; clear(); if (!on) setDates([m.from, m.to]); }}
        steps={STEPS.map(([key, name, Icon, want]) => ({ name, Icon, count: counts.figures[key] ?? 0, on: Boolean(key) && same(want), onPick: () => only(want) }))}
        slices={ACCOUNTS.map(([key, name, tone]) => ({ name, tone, count: counts.figures[key] ?? 0, on: same({ account: key }), onPick: () => only({ account: key }) }))} /> : null}

      <section className={css.list} aria-label="Owners">
        <div className={css.top}>
          <label className={css.search}><Search aria-hidden /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, email or phone" aria-label="Search owners" />{typed ? <button type="button" aria-label="Clear search" onClick={() => setTyped("")}><X aria-hidden /></button> : null}</label>
          <div className={css.stops}>{STOPS.map(({ key, name, options }) => <select key={key} value={filters[key]} data-on={filters[key] || undefined} aria-label={`Filter by ${name.toLowerCase()}`} onChange={(e) => choose({ [key]: e.target.value })}><option value="">{name}</option>{options.map(([value, words]) => <option key={value} value={value}>{name === "NRMS" || name === "Payments" ? `${name}: ${words.toLowerCase()}` : words}</option>)}</select>)}</div>
          <div className={css.when}>
            <button type="button" data-on={from || undefined} onClick={() => setPicking(true)}><CalendarDays aria-hidden />{from ? (from === to ? dayWords(from) : `${dayWords(from)} to ${dayWords(to)}`) : "Joined"}</button>
            <select value={sort} aria-label="Order" onChange={(e) => { setSort(e.target.value); setPage(1); }}>{SORTS.map(([value, words]) => <option key={value} value={value}>{words}</option>)}</select>
          </div>
        </div>

        {!data ? <ul className={css.rows} aria-busy="true" aria-label="Loading owners">{[0, 1, 2, 3, 4, 5].map((n) => <li key={n} className={css.wait} />)}</ul>
          : !data.items.length ? <div className={css.empty}><CircleCheck aria-hidden /><b>{narrowed ? "No owner matches" : "No owners yet"}</b>{narrowed ? <button type="button" onClick={clear}>Show everyone</button> : null}</div>
          : (
            <ul className={css.rows} data-busy={busy || undefined}>
              {data.items.map((row) => {
                const phone = row.deleted ? null : phoneCell(row.phone), road = roadOf(row);
                return (
                  <li key={row.id} data-off={row.deleted || undefined}>
                    <Link href={hrefOf("owner", row.id)} className={css.row}>
                      <span className={css.owner}>
                        <i data-colour={row.id % TILE_COLOURS} aria-hidden>{letters(row) || "?"}</i>
                        <span><b>{ownerName(row)}</b>{row.email && !row.deleted ? <small>{row.email}</small> : null}{phone ? <small data-wrong={phone.wrong || undefined} title={phone.wrong ? "This number has the wrong length" : undefined}><Phone aria-hidden />{phone.text}{phone.wrong ? <CircleAlert aria-label="Wrong length" /> : null}</small> : null}</span>
                      </span>
                      <span className={css.road}>
                        {road.map((stop, n) => { const { Icon, name } = STOPS[n]; return <span key={stop.key} data-tone={stop.tone} data-joined={(n && road[n - 1].tone === "yes" && stop.tone === "yes") || undefined}><i title={name}><Icon aria-hidden /></i><small><em>{name} </em>{stop.text}</small></span>; })}
                      </span>
                      <span className={css.joined}>{joined(row.createdAt)}<ChevronRight aria-hidden /></span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        {data?.items.length ? (
          <nav className={css.pager} aria-label="Pages">
            {narrowed ? <button type="button" className={css.everyone} onClick={clear}>Show everyone</button> : null}
            <span>{(page - 1) * SIZE + 1} to {Math.min(page * SIZE, data.total)} of {data.total.toLocaleString("en-US")}</span>
            <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden /></button><b>{page} / {pages}</b><button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden /></button>
          </nav>
        ) : null}
      </section>

      {picking ? (
        <div className={css.picker} role="dialog" aria-modal="true" aria-label="Choose when they joined" onKeyDown={(e) => { if (e.key === "Escape") setPicking(false); }}>
          <button type="button" aria-label="Close" onClick={() => setPicking(false)} />
          <div><DatePicker selected={dates.length > 1 ? dates : dates[0]} onSelectAction={(picked) => { setDates((Array.isArray(picked) ? [...picked].sort() : [picked]).filter(Boolean)); setPage(1); }} onCloseAction={() => setPicking(false)} allowPast />{from ? <button type="button" onClick={() => { setDates([]); setPage(1); setPicking(false); }}>Any date</button> : null}</div>
        </div>
      ) : null}
    </div>
  );
}
