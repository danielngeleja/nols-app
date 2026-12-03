"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowRight, BadgeCheck, CalendarClock, ChevronRight, ClipboardCheck, IdCard,
  RefreshCw, Send, Star, Truck, UserPlus, XCircle,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import DriverWorkspaceTabs from "@/components/admin/drivers/DriverWorkspaceTabs";

type Pipeline = { notSubmitted: number; inReview: number; changesRequested: number; changesSent: number; approved: number; rejected: number; revoked: number };
type Summary = {
  totalDrivers?: number;
  tripsPendingReconciliation?: number;
  vipDrivers?: number;
  pipeline?: Pipeline;
  trips?: { completed7d: number; driverCancelled7d: number; inProgress: number; unassignedUpcoming: number; daily: Array<{ day: string; completed: number; cancelled: number }> };
  licences?: Array<{ name: string; daysLeft: number; expiresOn: string }>;
  leaders?: Array<{ name: string; trips: number; rating: number | null; vip: boolean }>;
  recentDrivers?: Array<{ name: string; createdAt: string; kycStatus: string | null; revoked: boolean; vehicleType: string | null; region: string | null }>;
};

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "D";
const ago = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 6e4));
  if (mins < 60) return `${mins || 1} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
};

// One vocabulary for review stages, shared with Driver vetting.
const STAGES: Array<{ key: keyof Pipeline; label: string; bar: string; dot: string }> = [
  { key: "approved", label: "Approved", bar: "bg-emerald-500", dot: "bg-emerald-500" },
  { key: "inReview", label: "Waiting for review", bar: "bg-sky-500", dot: "bg-sky-500" },
  { key: "changesSent", label: "Changes sent", bar: "bg-violet-500", dot: "bg-violet-500" },
  { key: "changesRequested", label: "Changes requested", bar: "bg-amber-400", dot: "bg-amber-400" },
  { key: "notSubmitted", label: "Not submitted yet", bar: "bg-neutral-300", dot: "bg-neutral-300" },
  { key: "rejected", label: "Rejected", bar: "bg-rose-400", dot: "bg-rose-400" },
  { key: "revoked", label: "Revoked", bar: "bg-rose-700", dot: "bg-rose-700" },
];

function stageOf(d: { kycStatus: string | null; revoked: boolean }) {
  if (d.revoked) return { label: "Revoked", text: "text-rose-700", dot: "bg-rose-700" };
  const s = String(d.kycStatus ?? "").toUpperCase();
  if (s === "APPROVED_KYC") return { label: "Approved", text: "text-emerald-700", dot: "bg-emerald-500" };
  if (s === "REJECTED_KYC") return { label: "Rejected", text: "text-rose-600", dot: "bg-rose-400" };
  if (s === "PENDING_KYC") return { label: "In review", text: "text-sky-700", dot: "bg-sky-500" };
  return { label: "Not submitted", text: "text-neutral-500", dot: "bg-neutral-300" };
}

const TABS = [
  { href: "/admin/drivers", label: "Overview" },
  { href: "/admin/drivers/vetting", label: "Vetting", count: "waiting" as const },
  { href: "/admin/drivers/all", label: "All drivers" },
  { href: "/admin/drivers/trips", label: "Trips" },
  { href: "/admin/drivers/levels", label: "Levels" },
  { href: "/admin/drivers/paid", label: "Payouts" },
  { href: "/admin/referrals", label: "Referrals" },
];

function Panel({ title, meta, action, children, className = "" }: { title: string; meta?: React.ReactNode; action?: { href: string; label: string }; children: React.ReactNode; className?: string }) {
  return (
    <section className={`drv-rise min-w-0 rounded-lg border border-solid border-neutral-200 bg-white ${className}`}>
      <header className="flex items-center gap-3 border-0 border-b border-solid border-neutral-100 px-4 py-3">
        <h2 className="m-0 flex-1 text-[14px] font-semibold text-neutral-900">{title}</h2>
        {meta ? <span className="text-[12px] tabular-nums text-neutral-500">{meta}</span> : null}
        {action ? (
          <Link href={action.href} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#02665e] no-underline hover:underline">
            {action.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        ) : null}
      </header>
      {children}
    </section>
  );
}

export default function AdminDriversPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const r = await apiClient.get<Summary>("/api/admin/drivers/summary");
      setData(r.data ?? {});
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const p: Pipeline = data?.pipeline ?? { notSubmitted: 0, inReview: 0, changesRequested: 0, changesSent: 0, approved: 0, rejected: 0, revoked: 0 };
  const t = data?.trips ?? { completed7d: 0, driverCancelled7d: 0, inProgress: 0, unassignedUpcoming: 0, daily: [] };
  const licences = data?.licences ?? [];
  const leaders = data?.leaders ?? [];
  const recent = data?.recentDrivers ?? [];
  const total = data?.totalDrivers ?? 0;
  const waiting = p.inReview + p.changesSent;
  const expiringSoon = licences.filter((l) => l.daysLeft <= 14).length;

  // What needs an admin now, most urgent first. Zero rows stay, quietly, so the list is stable.
  const todo = [
    { label: "Applications to review", detail: "New, never checked", n: p.inReview, href: "/admin/drivers/vetting", Icon: ClipboardCheck, tone: "bg-sky-50 text-sky-700" },
    { label: "Changes sent back", detail: "Drivers answered your request", n: p.changesSent, href: "/admin/drivers/vetting", Icon: Send, tone: "bg-violet-50 text-violet-700" },
    { label: "Upcoming trips with no driver", detail: "Paid or confirmed, still unassigned", n: t.unassignedUpcoming, href: "/admin/drivers/trips", Icon: CalendarClock, tone: "bg-rose-50 text-rose-600" },
    { label: "Licences expiring in 14 days", detail: "Drivers pause when it runs out", n: expiringSoon, href: "/admin/drivers/vetting", Icon: IdCard, tone: "bg-amber-50 text-amber-700" },
    { label: "Trips cancelled by drivers", detail: "Last 7 days", n: t.driverCancelled7d, href: "/admin/drivers/trips", Icon: XCircle, tone: "bg-orange-50 text-orange-700" },
    { label: "Trips to reconcile", detail: "Completed, payment not settled", n: data?.tripsPendingReconciliation ?? 0, href: "/admin/drivers/trips", Icon: AlertTriangle, tone: "bg-neutral-100 text-neutral-600" },
  ];
  const openTodo = todo.filter((x) => x.n > 0).length;
  const maxDay = Math.max(1, ...t.daily.map((d) => d.completed + d.cancelled));
  const cancelRate = t.completed7d + t.driverCancelled7d > 0 ? Math.round((t.driverCancelled7d / (t.completed7d + t.driverCancelled7d)) * 100) : 0;

  const figures = [
    { label: "Approved", value: p.approved, hint: total ? `of ${total}` : "" },
    { label: "Waiting", value: waiting, hint: "for review", warn: waiting > 0 },
    { label: "Trips, 7 days", value: t.completed7d, hint: `${t.inProgress} on the road` },
    { label: "VIP", value: data?.vipDrivers ?? 0, hint: "cars" },
  ];

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <DriverWorkspaceTabs group="overview" />
      <style>{`
        .drv, .drv * { box-sizing: border-box; }
        @keyframes drvRise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        @keyframes drvGrow { from { transform: scaleY(0); } }
        @keyframes drvWidth { from { transform: scaleX(0); } }
        .drv-rise { animation: drvRise .35s cubic-bezier(.2,.8,.2,1) both; }
        .drv-grid > .drv-rise:nth-child(2) { animation-delay: .05s; } .drv-grid > .drv-rise:nth-child(3) { animation-delay: .1s; }
        .drv-bar { transform-origin: bottom; animation: drvGrow .6s .15s cubic-bezier(.2,.8,.2,1) both; }
        .drv-seg { transform-origin: left; animation: drvWidth .7s .1s cubic-bezier(.2,.8,.2,1) both; }
        @media (prefers-reduced-motion: reduce) { .drv-rise, .drv-bar, .drv-seg { animation: none !important; } }
      `}</style>

      {/* Header: dark band, four figures, underline tabs */}
      <header className="rounded-lg border border-solid border-[#12342f] bg-[#0b2420] text-white">
        <div className="flex flex-col gap-4 px-5 pb-3 pt-5 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Transport</p>
            <h1 className="m-0 mt-1 text-[22px] font-bold tracking-tight">Drivers</h1>
            <p className="m-0 mt-1 text-[12.5px] text-white/55">Who is waiting on you, how trips are going, and what is about to lapse.</p>
          </div>
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            {figures.map((f) => (
              <div key={f.label} className="min-w-[5.5rem]">
                <dt className="text-[11.5px] text-white/50">{f.label}</dt>
                <dd className={`m-0 mt-0.5 text-[22px] font-semibold tabular-nums leading-none ${f.warn ? "text-amber-300" : "text-white"}`}>
                  {loading ? <span className="inline-block h-5 w-8 animate-pulse rounded bg-white/10 align-middle" /> : f.value.toLocaleString()}
                </dd>
                <dd className="m-0 mt-1 text-[11px] text-white/40">{f.hint}</dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh"
            className="inline-flex h-9 w-9 flex-shrink-0 cursor-pointer items-center justify-center self-start rounded-md border border-solid border-white/15 bg-transparent text-white/70 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50 lg:self-end"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
        <nav className="flex gap-5 overflow-x-auto border-0 border-t border-solid border-white/10 px-5" aria-label="Driver sections">
          {TABS.map((tab) => {
            const active = tab.href === "/admin/drivers";
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`-mb-px inline-flex flex-shrink-0 items-center gap-1.5 border-0 border-b-2 border-solid py-2.5 text-[13px] font-medium no-underline transition-colors ${active ? "border-emerald-400 text-white" : "border-transparent text-white/55 hover:text-white"}`}
              >
                {tab.label}
                {tab.count === "waiting" && waiting > 0 ? (
                  <span className="rounded bg-amber-400/20 px-1.5 text-[11px] font-semibold tabular-nums text-amber-200">{waiting}</span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </header>

      {failed ? (
        <div className="flex items-center gap-3 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden />
          <span className="flex-1">The driver figures did not load.</span>
          <button type="button" onClick={() => void load()} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-rose-800 underline">Retry</button>
        </div>
      ) : null}

      <div className="drv-grid grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Needs you */}
        <Panel title="Needs you" meta={loading ? "" : openTodo ? `${openTodo} open` : "All clear"}>
          <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
            {todo.map(({ label, detail, n, href, Icon, tone }) => (
              <li key={label}>
                <Link href={href} className={`group flex items-center gap-3 px-4 py-2.5 no-underline transition-colors hover:bg-neutral-50 ${n === 0 && !loading ? "opacity-55" : ""}`}>
                  <span className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md ${n > 0 ? tone : "bg-neutral-100 text-neutral-400"}`} aria-hidden>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-neutral-900">{label}</span>
                    <span className="block truncate text-[11.5px] text-neutral-500">{detail}</span>
                  </span>
                  <span className={`text-[16px] font-semibold tabular-nums ${n > 0 ? "text-neutral-900" : "text-neutral-400"}`}>
                    {loading ? <span className="inline-block h-4 w-5 animate-pulse rounded bg-neutral-100 align-middle" /> : n}
                  </span>
                  <ChevronRight className="h-4 w-4 flex-shrink-0 text-neutral-300 transition-transform group-hover:translate-x-0.5 group-hover:text-neutral-500" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        {/* Review pipeline */}
        <Panel title="Review pipeline" meta={total ? `${total} drivers` : ""} action={{ href: "/admin/drivers/vetting", label: "Vetting" }}>
          <div className="px-4 py-4">
            <div className="flex h-2.5 overflow-hidden rounded-[3px] bg-neutral-100" role="img" aria-label={STAGES.map((s) => `${p[s.key]} ${s.label.toLowerCase()}`).join(", ")}>
              {STAGES.map((s) => (p[s.key] > 0 && total > 0 ? (
                <span key={s.key} className={`drv-seg h-full ${s.bar}`} style={{ width: `${(p[s.key] / total) * 100}%` }} title={`${s.label}: ${p[s.key]}`} />
              ) : null))}
            </div>
            <ul className="m-0 mt-3.5 grid list-none grid-cols-1 gap-y-1.5 p-0 sm:grid-cols-2 sm:gap-x-6">
              {STAGES.map((s) => (
                <li key={s.key} className={`flex items-center gap-2 text-[12.5px] ${p[s.key] === 0 ? "text-neutral-400" : "text-neutral-700"}`}>
                  <span className={`h-2 w-2 flex-shrink-0 rounded-[2px] ${s.dot}`} aria-hidden />
                  <span className="flex-1 truncate">{s.label}</span>
                  <span className="font-semibold tabular-nums text-neutral-900">{p[s.key]}</span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </div>

      <div className="drv-grid grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Trips, last 7 days */}
        <Panel
          title="Trips, last 7 days"
          meta={`${t.completed7d} done${t.driverCancelled7d ? `, ${cancelRate}% cancelled by drivers` : ""}`}
          action={{ href: "/admin/drivers/trips", label: "Trips" }}
        >
          <div className="px-4 pb-3 pt-4">
            <div className="flex h-[132px] items-end gap-2" role="img" aria-label="Completed and driver-cancelled trips per day">
              {(t.daily.length ? t.daily : Array.from({ length: 7 }, (_, i) => ({ day: String(i), completed: 0, cancelled: 0 }))).map((d) => {
                const dayTotal = d.completed + d.cancelled;
                const label = /^\d{4}-/.test(d.day) ? new Date(`${d.day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short" }) : "";
                return (
                  <div key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" title={`${label}: ${d.completed} completed, ${d.cancelled} cancelled by drivers`}>
                    <span className="text-[10.5px] tabular-nums text-neutral-500">{dayTotal || ""}</span>
                    <div className="drv-bar flex w-full max-w-[34px] flex-col-reverse overflow-hidden rounded-t-[3px]" style={{ height: `${Math.max(dayTotal ? 6 : 2, (dayTotal / maxDay) * 96)}px` }}>
                      <span className="w-full bg-[#02665e]" style={{ height: dayTotal ? `${(d.completed / dayTotal) * 100}%` : "100%", opacity: dayTotal ? 1 : 0.15 }} />
                      {d.cancelled ? <span className="w-full bg-orange-400" style={{ height: `${(d.cancelled / dayTotal) * 100}%` }} /> : null}
                    </div>
                    <span className="text-[11px] text-neutral-500">{label}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-0 border-t border-solid border-neutral-100 pt-2.5 text-[11.5px] text-neutral-500">
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-[#02665e]" aria-hidden /> Completed <b className="font-semibold tabular-nums text-neutral-800">{t.completed7d}</b></span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-orange-400" aria-hidden /> Cancelled by driver <b className="font-semibold tabular-nums text-neutral-800">{t.driverCancelled7d}</b></span>
              <span className="inline-flex items-center gap-1.5"><Truck className="h-3 w-3" aria-hidden /> On the road now <b className="font-semibold tabular-nums text-neutral-800">{t.inProgress}</b></span>
            </div>
          </div>
        </Panel>

        {/* Licence watch */}
        <Panel title="Licence watch" meta="next 30 days">
          {licences.length === 0 ? (
            <div className="flex items-center gap-3 px-4 py-6">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-emerald-50 text-emerald-700" aria-hidden><BadgeCheck className="h-4 w-4" /></span>
              <p className="m-0 text-[13px] text-neutral-600">{loading ? "Checking licences" : "No approved driver's licence runs out in the next 30 days."}</p>
            </div>
          ) : (
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {licences.map((l, i) => {
                const expired = l.daysLeft <= 0;
                const soon = l.daysLeft <= 14;
                return (
                  <li key={`${l.name}-${i}`} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-neutral-100 text-[11px] font-semibold text-neutral-600" aria-hidden>{initials(titleCase(l.name))}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-neutral-900">{titleCase(l.name)}</span>
                      <span className="block text-[11.5px] text-neutral-500">Expires {l.expiresOn}</span>
                    </span>
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${expired ? "bg-rose-50 text-rose-700" : soon ? "bg-amber-50 text-amber-800" : "bg-neutral-100 text-neutral-600"}`}>
                      {expired ? "Expired" : `${l.daysLeft} ${l.daysLeft === 1 ? "day" : "days"}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <div className="drv-grid grid gap-4 lg:grid-cols-2">
        {/* Busiest drivers */}
        <Panel title="Busiest drivers" meta="completed trips, 30 days" action={{ href: "/admin/drivers/all", label: "All drivers" }}>
          {leaders.length === 0 ? (
            <p className="m-0 px-4 py-6 text-[13px] text-neutral-500">{loading ? "Loading" : "No completed trips in the last 30 days."}</p>
          ) : (
            <ol className="m-0 list-none divide-y divide-neutral-100 p-0">
              {leaders.map((d, i) => {
                const top = leaders[0]?.trips || 1;
                return (
                  <li key={`${d.name}-${i}`} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="w-4 text-right text-[12px] font-semibold tabular-nums text-neutral-400">{i + 1}</span>
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(titleCase(d.name))}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-neutral-900">{titleCase(d.name)}</span>
                        {d.vip ? <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-800">VIP</span> : null}
                      </span>
                      <span className="mt-1 block h-1 overflow-hidden rounded-full bg-neutral-100">
                        <span className="drv-seg block h-full rounded-full bg-[#02665e]" style={{ width: `${(d.trips / top) * 100}%` }} />
                      </span>
                    </span>
                    <span className="w-14 text-right text-[12px] text-neutral-500">
                      {d.rating != null ? <span className="inline-flex items-center gap-0.5"><Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden />{d.rating.toFixed(1)}</span> : "No rating"}
                    </span>
                    <span className="w-10 text-right text-[14px] font-semibold tabular-nums text-neutral-900">{d.trips}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </Panel>

        {/* Newest sign-ups */}
        <Panel title="Newest sign-ups" action={{ href: "/admin/drivers/vetting", label: "Review" }}>
          {recent.length === 0 ? (
            <p className="m-0 px-4 py-6 text-[13px] text-neutral-500">{loading ? "Loading" : "No drivers yet."}</p>
          ) : (
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {recent.map((d, i) => {
                const st = stageOf(d);
                return (
                  <li key={`${d.name}-${i}`} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-neutral-100 text-neutral-500" aria-hidden><UserPlus className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-neutral-900">{titleCase(d.name)}</span>
                      <span className="block truncate text-[11.5px] text-neutral-500">
                        {[d.vehicleType === "Vehicle" ? "Car or van" : d.vehicleType, d.region ? titleCase(d.region) : null].filter(Boolean).join(", ") || "No details yet"}
                      </span>
                    </span>
                    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium ${st.text}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden /> {st.label}
                    </span>
                    <span className="hidden w-20 text-right text-[11.5px] text-neutral-400 sm:block">{ago(d.createdAt)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
