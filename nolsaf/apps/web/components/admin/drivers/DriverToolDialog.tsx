"use client";

/**
 * The driver file's tools (trips, activities, stats, level, bonuses,
 * referrals, reminders, assignment audit) in one popup over the file.
 * Tabs switch tools without closing; each tool links to its full page.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentType, ReactNode, SVGProps } from "react";
import Link from "next/link";
import {
  Activity, AlertTriangle, Award, BarChart3, Bell, Check, Copy, ExternalLink, History, Route, Trophy, UserPlus, X,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import { titleCase } from "./DriversHeader";
import AssignmentHistory from "./AssignmentHistory";

export type DriverToolKey = "trips" | "activities" | "stats" | "level" | "bonuses" | "referrals" | "reminders" | "audit";
type Icon = ComponentType<SVGProps<SVGSVGElement>>;

export const DRIVER_TOOLS: Array<{ key: DriverToolKey; label: string; hint: string; Icon: Icon; page: (ref: string) => string }> = [
  { key: "trips", label: "Trips", hint: "Every trip and its route", Icon: Route, page: (r) => `/admin/drivers/trips?driverId=${r}` },
  { key: "activities", label: "Activities", hint: "Counts across the account", Icon: Activity, page: (r) => `/admin/drivers/activities?driverId=${r}` },
  { key: "stats", label: "Stats", hint: "Earnings and payouts", Icon: BarChart3, page: (r) => `/admin/drivers/stats?driverId=${r}` },
  { key: "level", label: "Level", hint: "Progress to the next level", Icon: Trophy, page: (r) => `/admin/drivers/levels?driverId=${r}` },
  { key: "bonuses", label: "Bonuses", hint: "Bonuses granted", Icon: Award, page: (r) => `/admin/drivers/bonuses?driverId=${r}` },
  { key: "referrals", label: "Referrals", hint: "People they brought in", Icon: UserPlus, page: (r) => `/admin/drivers/referrals?driverId=${r}` },
  { key: "reminders", label: "Reminders", hint: "Notices sent to them", Icon: Bell, page: (r) => `/admin/drivers/reminders?driverId=${r}` },
  { key: "audit", label: "Assignments", hint: "Trips taken, given, lost or cancelled", Icon: History, page: (r) => `/admin/drivers/audit/${r}` },
];

const EAT = "Africa/Dar_es_Salaam";
const date = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT }) : "";
const dateTime = (iso: string | null | undefined) =>
  iso ? `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT })}` : "";
const tzs = (n: unknown) => `TZS ${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
const pretty = (s: unknown) => titleCase(String(s ?? "").replace(/_/g, " "));

function urlFor(tool: DriverToolKey, id: number) {
  switch (tool) {
    case "trips": return `/api/admin/drivers/trips?driverId=${id}&page=1&pageSize=25`;
    case "activities": return `/api/admin/drivers/${id}/activities`;
    case "stats": return `/api/admin/drivers/${id}/stats?date=${new Date().toLocaleDateString("en-CA", { timeZone: EAT })}`;
    case "level": return `/api/admin/drivers/${id}/level`;
    case "bonuses": return `/api/admin/drivers/${id}/bonuses?page=1&pageSize=25`;
    case "referrals": return `/api/admin/drivers/${id}/referrals`;
    case "reminders": return `/api/admin/drivers/${id}/reminders?page=1&pageSize=25`;
    case "audit": return `/api/admin/drivers/insights/${id}/assignments`;
  }
}

export default function DriverToolDialog({ tool, driverId, driverRef, driverName, onTool, onClose }: {
  tool: DriverToolKey;
  driverId: number;
  driverRef: string;
  driverName: string;
  onTool: (t: DriverToolKey) => void;
  onClose: () => void;
}) {
  const cache = useRef(new Map<DriverToolKey, any>());
  const [data, setData] = useState<any>(cache.current.get(tool) ?? null);
  const [loading, setLoading] = useState(!cache.current.has(tool));
  const [failed, setFailed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const current = DRIVER_TOOLS.find((t) => t.key === tool) ?? DRIVER_TOOLS[0];

  const load = useCallback(async (force = false) => {
    if (!force && cache.current.has(tool)) {
      setData(cache.current.get(tool));
      setLoading(false);
      setFailed(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    setData(null);
    try {
      const r = await apiClient.get(urlFor(tool, driverId));
      cache.current.set(tool, r.data);
      setData(r.data);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [tool, driverId]);
  useEffect(() => { void load(); }, [load]);

  // Escape closes, arrows move between tools, the page behind does not scroll.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && (e.target as HTMLElement)?.getAttribute?.("role") === "tab") {
        const i = DRIVER_TOOLS.findIndex((t) => t.key === tool);
        const next = DRIVER_TOOLS[(i + (e.key === "ArrowRight" ? 1 : DRIVER_TOOLS.length - 1)) % DRIVER_TOOLS.length];
        onTool(next.key);
      }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [tool, onTool, onClose]);
  // Focus the dialog once on open; tab switches keep focus on the tabs.
  useEffect(() => { closeRef.current?.focus(); }, []);
  // Keyboard switching moves focus to the newly selected tab.
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('.dtd [role="tab"][aria-selected="true"]');
    if (el && document.activeElement?.getAttribute("role") === "tab") el.focus();
  }, [tool]);

  return (
    <div className="dtd fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={`${current.label} for ${driverName}`}>
      <style>{`
        .dtd, .dtd * { box-sizing: border-box; }
        @keyframes dtdFade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes dtdUp { from { opacity: 0; transform: translateY(16px) scale(.985) } to { opacity: 1; transform: none } }
        @keyframes dtdIn { from { opacity: 0; transform: translateY(4px) } to { opacity: 1; transform: none } }
        .dtd-back { animation: dtdFade .18s ease-out both }
        .dtd-card { animation: dtdUp .26s cubic-bezier(.2,.8,.2,1) both }
        .dtd-body > * { animation: dtdIn .22s ease-out both }
        @media (prefers-reduced-motion: reduce) { .dtd-back, .dtd-card, .dtd-body > * { animation: none !important } }
      `}</style>
      <div className="dtd-back absolute inset-0 bg-neutral-900/45 backdrop-blur-[2px]" onClick={onClose} aria-hidden />

      <div className="dtd-card relative flex max-h-[88vh] w-full max-w-[760px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl sm:rounded-xl">
        {/* Header */}
        <header className="flex-shrink-0 bg-[#0b2420] text-white">
          <div className="flex items-center gap-3 px-5 pb-3 pt-4">
            <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md bg-white/10 text-emerald-300" aria-hidden><current.Icon className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-[12px] font-semibold text-emerald-300/90">{driverName}</p>
              <h2 className="m-0 truncate text-[17px] font-bold tracking-tight">{current.label}</h2>
            </div>
            <Link href={current.page(driverRef)} className="hidden h-8 items-center gap-1.5 rounded-md border border-solid border-white/15 px-2.5 text-[12px] font-semibold text-white/80 no-underline transition-colors hover:bg-white/10 hover:text-white sm:inline-flex">
              Full page <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </Link>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-white/60 transition-colors hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <nav className="flex gap-4 overflow-x-auto border-0 border-t border-solid border-white/10 px-5" role="tablist" aria-label="Driver tools">
            {DRIVER_TOOLS.map((t) => {
              const on = t.key === tool;
              return (
                <button key={t.key} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => onTool(t.key)}
                  className={`-mb-px inline-flex flex-shrink-0 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent py-2.5 text-[12.5px] font-medium [font-family:inherit] transition-colors ${on ? "border-emerald-400 text-white" : "border-transparent text-white/50 hover:text-white"}`}>
                  <t.Icon className="h-3.5 w-3.5" aria-hidden />{t.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Body */}
        <div className="dtd-body min-h-[240px] flex-1 overflow-y-auto bg-neutral-50/60" key={tool}>
          {loading ? (
            <Skeleton />
          ) : failed ? (
            <div className="m-5 flex items-center gap-3 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
              <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden />
              <span className="flex-1">{current.label} did not load.</span>
              <button type="button" onClick={() => void load(true)} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-rose-800 underline [font-family:inherit]">Retry</button>
            </div>
          ) : (
            <div className="p-5">
              <ToolBody tool={tool} data={data} />
            </div>
          )}
        </div>

        <footer className="flex flex-shrink-0 items-center justify-between gap-3 border-0 border-t border-solid border-neutral-200 bg-white px-5 py-2.5 text-[12px] text-neutral-500">
          <span className="truncate">{current.hint}. Use the arrow keys on the tabs to move between tools.</span>
          <Link href={current.page(driverRef)} className="inline-flex flex-shrink-0 items-center gap-1 font-semibold text-[#02665e] no-underline hover:underline sm:hidden">
            Full page <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </footer>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Skeleton() {
  return (
    <div className="space-y-3 p-5" aria-label="Loading">
      <div className="grid grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-neutral-100" />)}
      </div>
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-neutral-100" />)}
    </div>
  );
}

function Tiles({ items }: { items: Array<{ label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "warn" }> }) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-solid border-neutral-200 bg-neutral-200 sm:grid-cols-3">
      {items.map((t) => (
        <div key={t.label} className="min-w-0 bg-white px-3.5 py-3">
          <dt className="truncate text-[11.5px] text-neutral-500">{t.label}</dt>
          <dd className={`m-0 mt-0.5 truncate text-[18px] font-semibold tabular-nums leading-tight ${t.tone === "good" ? "text-emerald-700" : t.tone === "warn" ? "text-amber-700" : "text-neutral-900"}`}>{t.value}</dd>
          {t.sub ? <dd className="m-0 mt-0.5 truncate text-[11px] text-neutral-500">{t.sub}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

function List({ title, count, children, empty }: { title: string; count?: number; children: ReactNode; empty?: string }) {
  const has = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
      <p className="m-0 flex items-center justify-between border-0 border-b border-solid border-neutral-100 bg-neutral-50 px-4 py-2 text-[11.5px] font-semibold text-neutral-500">
        {title}{typeof count === "number" ? <span className="tabular-nums">{count}</span> : null}
      </p>
      {has ? <ul className="m-0 list-none divide-y divide-neutral-100 p-0">{children}</ul> : <p className="m-0 px-4 py-6 text-center text-[13px] text-neutral-500">{empty || "Nothing here yet."}</p>}
    </section>
  );
}

function Chip({ children, tone = "neutral" }: { children: ReactNode; tone?: "good" | "warn" | "bad" | "info" | "neutral" }) {
  const c = { good: "bg-emerald-50 text-emerald-700", warn: "bg-amber-50 text-amber-800", bad: "bg-rose-50 text-rose-700", info: "bg-sky-50 text-sky-700", neutral: "bg-neutral-100 text-neutral-600" }[tone];
  return <span className={`inline-flex items-center rounded px-1.5 py-px text-[11px] font-semibold ${c}`}>{children}</span>;
}

const statusTone = (s: string): "good" | "warn" | "bad" | "info" | "neutral" => {
  const u = s.toUpperCase();
  if (["COMPLETED", "PAID", "ACTIVE", "APPROVED", "CREDITED"].includes(u)) return "good";
  if (["CANCELED", "CANCELLED", "FAILED", "REJECTED", "EXPIRED"].includes(u)) return "bad";
  if (["IN_PROGRESS", "CONFIRMED"].includes(u)) return "info";
  if (["PENDING", "WAITING"].includes(u)) return "warn";
  return "neutral";
};

function ToolBody({ tool, data }: { tool: DriverToolKey; data: any }) {
  switch (tool) {
    case "trips": {
      const items: any[] = data?.items ?? [];
      const count = (s: string) => items.filter((t) => String(t.status).toUpperCase() === s).length;
      return (
        <>
          <Tiles items={[
            { label: "Trips", value: data?.total ?? items.length, sub: items.length < (data?.total ?? 0) ? `showing latest ${items.length}` : undefined },
            { label: "Completed", value: count("COMPLETED"), tone: "good" },
            { label: "Cancelled", value: count("CANCELED"), tone: count("CANCELED") ? "warn" : undefined },
          ]} />
          <List title="Latest trips" count={items.length} empty="No trips yet.">
            {items.map((t, i) => (
              <li key={`${t.tripCode}-${i}`} className="flex gap-3 px-4 py-2.5">
                <span className="w-16 flex-shrink-0 text-[11.5px] leading-tight text-neutral-500">{date(t.scheduledAt)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-neutral-900" title={t.pickup}>{t.pickup}</span>
                  <span className="block truncate text-[12px] text-neutral-500" title={t.dropoff}>to {t.dropoff}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Chip tone={statusTone(String(t.status))}>{String(t.status).toUpperCase() === "CANCELED" ? "Cancelled" : pretty(t.status)}</Chip>
                    {t.vehicleType ? <Chip>{pretty(t.vehicleType)}</Chip> : null}
                    <span className="font-mono text-[11px] text-neutral-400">{t.tripCode}</span>
                  </span>
                </span>
                <span className="flex-shrink-0 text-right">
                  <span className="block text-[13px] font-semibold tabular-nums text-neutral-900">{tzs(t.amount)}</span>
                  <span className={`block text-[11px] ${String(t.paymentStatus).toUpperCase() === "PAID" ? "text-emerald-700" : "text-neutral-400"}`}>{t.paymentStatus ? pretty(t.paymentStatus) : "Not paid"}</span>
                </span>
              </li>
            ))}
          </List>
        </>
      );
    }

    case "activities": {
      const a = data?.activities ?? {};
      return (
        <>
          <Tiles items={[
            { label: "Trips, all time", value: a.totalTrips ?? 0 },
            { label: "Trips today", value: a.todayTrips ?? 0 },
            { label: "Invoices", value: a.totalInvoices ?? 0 },
            { label: "Referrals", value: a.referrals ?? 0 },
            { label: "Bonuses", value: a.bonuses ?? 0 },
            { label: "Unread reminders", value: a.unreadReminders ?? 0, tone: a.unreadReminders ? "warn" : undefined },
          ]} />
          <p className="m-0 mt-3 text-[12px] text-neutral-500">Driver since {date(data?.driver?.createdAt)}. Counted {dateTime(data?.lastUpdated)} EAT.</p>
        </>
      );
    }

    case "stats": {
      const s = data ?? {};
      return (
        <>
          <Tiles items={[
            { label: "Driver earnings", value: tzs(s.earnings), tone: "good" },
            { label: "Paid to driver", value: tzs(s.paidEarnings) },
            { label: "Gross fares", value: tzs(s.grossRevenue) },
            { label: "NoLSAF share", value: tzs(s.nolsafRevenue) },
            { label: "Rating", value: s.rating ? Number(s.rating).toFixed(1) : "None", sub: `${s.totalReviews ?? 0} reviews` },
            { label: "Rides today", value: s.todaysRides ?? 0 },
          ]} />
          <List title="Payouts" empty="No payouts yet.">
            {[
              { k: "Paid", v: s.paidPayouts, tone: "good" as const },
              { k: "Approved", v: s.approvedPayouts, tone: "info" as const },
              { k: "Verified", v: s.verifiedPayouts, tone: "info" as const },
              { k: "Waiting", v: s.pendingPayouts, tone: "warn" as const },
              { k: "Invoices", v: s.invoiceCount, tone: "neutral" as const },
            ].map((r) => (
              <li key={r.k} className="flex items-center gap-3 px-4 py-2.5">
                <Chip tone={r.tone}>{r.k}</Chip>
                <span className="flex-1" />
                <span className="text-[14px] font-semibold tabular-nums text-neutral-900">{Number(r.v ?? 0)}</span>
              </li>
            ))}
          </List>
        </>
      );
    }

    case "level": {
      const l = data ?? {};
      const rows = [
        { k: "Trips", have: l.totalTrips, need: l.tripsForNextLevel, p: l.progress?.trips },
        { k: "Distance (miles)", have: l.totalMiles, need: l.milesForNextLevel, p: l.progress?.miles },
        { k: "Rating", have: l.averageRating, need: l.ratingForNextLevel, p: l.progress?.rating },
        { k: "Reviews", have: l.totalReviews, need: l.reviewsForNextLevel, p: l.progress?.reviews },
        { k: "Goals", have: l.goalsCompleted, need: l.goalsForNextLevel, p: l.progress?.goals },
      ];
      const benefits: any[] = Array.isArray(l.nextLevelBenefits) ? l.nextLevelBenefits : [];
      return (
        <>
          <div className="flex items-center gap-4 rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3.5">
            <span className="inline-flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700" aria-hidden><Trophy className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[11.5px] text-neutral-500">Current level</p>
              <p className="m-0 text-[18px] font-bold text-neutral-900">{l.levelName || `Level ${l.currentLevel ?? 1}`}</p>
            </div>
            {l.nextLevelName ? <div className="text-right"><p className="m-0 text-[11.5px] text-neutral-500">Next</p><p className="m-0 text-[14px] font-semibold text-[#02665e]">{l.nextLevelName}</p></div> : null}
          </div>
          <List title="Progress to the next level">
            {rows.map((r) => {
              const p = Math.max(0, Math.min(100, Number(r.p ?? 0)));
              return (
                <li key={r.k} className="px-4 py-2.5">
                  <div className="flex items-baseline gap-2 text-[13px]">
                    <span className="flex-1 font-medium text-neutral-900">{r.k}</span>
                    <span className="tabular-nums text-neutral-600">{r.have ?? 0}{r.need != null ? <span className="text-neutral-400"> / {r.need}</span> : null}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-neutral-100"><span className={`block h-full rounded-full ${p >= 100 ? "bg-emerald-500" : "bg-[#02665e]"}`} style={{ width: `${p}%` }} /></div>
                </li>
              );
            })}
          </List>
          {benefits.length ? (
            <List title={`Unlocks at ${l.nextLevelName || "the next level"}`}>
              {benefits.map((b, i) => (
                <li key={i} className="flex items-center gap-2.5 px-4 py-2 text-[13px] text-neutral-700"><Check className="h-3.5 w-3.5 flex-shrink-0 text-emerald-600" aria-hidden />{typeof b === "string" ? b : b?.label ?? b?.name ?? JSON.stringify(b)}</li>
              ))}
            </List>
          ) : null}
        </>
      );
    }

    case "bonuses": {
      const items: any[] = data?.items ?? [];
      const sum = items.reduce((a, b) => a + Number(b.amount || 0), 0);
      return (
        <>
          <Tiles items={[
            { label: "Bonuses", value: data?.total ?? items.length },
            { label: "Value shown", value: tzs(sum), tone: "good" },
            { label: "Latest", value: items[0] ? date(items[0].date) : "None" },
          ]} />
          <List title="Bonus history" count={items.length} empty="No bonus has been granted.">
            {items.map((b, i) => (
              <li key={b.id ?? i} className="flex items-center gap-3 px-4 py-2.5">
                <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700" aria-hidden><Award className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-neutral-900">{b.reason || b.period || "Bonus"}</span>
                  <span className="block text-[11.5px] text-neutral-500">{date(b.date)}</span>
                </span>
                {b.status ? <Chip tone={statusTone(String(b.status))}>{pretty(b.status)}</Chip> : null}
                <span className="text-[13px] font-semibold tabular-nums text-neutral-900">{tzs(b.amount)}</span>
              </li>
            ))}
          </List>
        </>
      );
    }

    case "referrals": {
      const items: any[] = data?.referrals ?? [];
      return (
        <>
          {data?.referralCode ? <CopyRow code={data.referralCode} link={data.referralLink} /> : null}
          <div className="mt-4">
            <Tiles items={[
              { label: "Referred", value: data?.totalReferrals ?? 0 },
              { label: "Active", value: data?.activeReferrals ?? 0, tone: "good" },
              { label: "Credits earned", value: tzs(data?.totalCredits), sub: `${tzs(data?.pendingCredits)} pending` },
            ]} />
          </div>
          <List title="People referred" count={items.length} empty="Nobody has joined with this driver's code yet.">
            {items.map((r, i) => (
              <li key={r.id ?? i} className="flex items-center gap-3 px-4 py-2.5">
                <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>
                  {String(r.name || "?").split(/\s+/).slice(0, 2).map((w: string) => w[0]?.toUpperCase()).join("")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-neutral-900">{titleCase(r.name || "Unnamed")}</span>
                  <span className="block text-[11.5px] text-neutral-500">{r.joinedAt ? `Joined ${date(r.joinedAt)}` : "Not joined yet"}</span>
                </span>
                <Chip tone={statusTone(String(r.status))}>{pretty(r.status)}</Chip>
                <span className="w-24 text-right text-[12.5px] font-semibold tabular-nums text-neutral-900">{tzs(r.creditsEarned)}</span>
              </li>
            ))}
          </List>
        </>
      );
    }

    case "reminders": {
      const items: any[] = data?.items ?? [];
      const unread = items.filter((r) => !r.isRead).length;
      const tone = (t: string) => (["POLICY_VIOLATION", "SAFETY", "ALERT"].includes(t) ? "bad" : ["WARNING", "LICENSE_EXPIRY", "INSURANCE_EXPIRY"].includes(t) ? "warn" : t === "PROMOTION" ? "good" : "info");
      return (
        <>
          <Tiles items={[
            { label: "Sent", value: data?.total ?? items.length },
            { label: "Not read yet", value: unread, tone: unread ? "warn" : undefined },
            { label: "Warnings and notices", value: items.filter((r) => tone(String(r.type).toUpperCase()) !== "info" && tone(String(r.type).toUpperCase()) !== "good").length },
          ]} />
          <List title="Reminders sent" count={items.length} empty="No reminder has been sent to this driver.">
            {items.map((r, i) => (
              <li key={r.id ?? i} className="flex gap-3 px-4 py-2.5">
                <span className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${r.isRead ? "bg-neutral-200" : "bg-[#02665e]"}`} title={r.isRead ? "Read" : "Not read yet"} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Chip tone={tone(String(r.type).toUpperCase()) as any}>{pretty(r.type)}</Chip>
                    <span className="text-[11.5px] text-neutral-400">{dateTime(r.createdAt)} EAT</span>
                  </span>
                  <span className="mt-1 block text-[13px] leading-snug text-neutral-800">{r.message}</span>
                </span>
              </li>
            ))}
          </List>
        </>
      );
    }

    case "audit":
      return <AssignmentHistory data={data} loading={false} failed={false} onRetry={() => undefined} compact />;
  }
}

function CopyRow({ code, link }: { code: string; link?: string | null }) {
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const copy = async (what: "code" | "link", text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1200); } catch { /* blocked */ }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[11.5px] text-neutral-500">Referral code</p>
        <p className="m-0 font-mono text-[16px] font-bold tracking-[0.12em] text-neutral-900">{code}</p>
      </div>
      <button type="button" onClick={() => void copy("code", code)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-2.5 text-[12px] font-semibold text-neutral-700 [font-family:inherit] hover:bg-neutral-50">
        {copied === "code" ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />} Code
      </button>
      {link ? (
        <button type="button" onClick={() => void copy("link", link)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-2.5 text-[12px] font-semibold text-neutral-700 [font-family:inherit] hover:bg-neutral-50">
          {copied === "link" ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />} Link
        </button>
      ) : null}
    </div>
  );
}
