"use client";

/**
 * Header for the admin driver pages: dark band, a few figures, refresh and
 * the driver section tabs. Shared by the overview, All drivers and the
 * driver file so the three read as one place.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";

export type DriverTab = { href: string; label: string; count?: "waiting" };

/** The eight Drivers sections, same as the sidebar. */
export const DRIVER_TABS: DriverTab[] = [
  { href: "/admin/drivers", label: "Overview" },
  { href: "/admin/drivers/vetting", label: "Vetting", count: "waiting" },
  { href: "/admin/drivers/all", label: "Drivers" },
  { href: "/admin/drivers/trips", label: "Trips" },
  { href: "/admin/drivers/trips/scheduled", label: "Scheduled trips" },
  { href: "/admin/drivers/invoices", label: "Payouts" },
  { href: "/admin/drivers/levels", label: "Rewards" },
  { href: "/admin/drivers/reminders", label: "Notices" },
];

/** Tabs inside the Payouts workspace, shown in the header instead of the sections. */
export const PAYOUT_TABS: DriverTab[] = [
  { href: "/admin/drivers/invoices", label: "To approve" },
  { href: "/admin/drivers/paid", label: "Paid" },
  { href: "/admin/drivers/revenues", label: "NoLSAF earnings" },
];

/** Tabs inside the Rewards workspace. */
export const REWARD_TABS: DriverTab[] = [
  { href: "/admin/drivers/levels", label: "Levels" },
  { href: "/admin/drivers/bonuses", label: "Bonuses" },
  { href: "/admin/drivers/referrals", label: "Referrals" },
];

export type DriverFigure = {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  warn?: boolean;
  /** Small icon before the label. */
  icon?: ReactNode;
  /** A small chart or bar under the value, e.g. a sparkline. */
  visual?: ReactNode;
};

/** Tiny line chart for header figures; draws nothing with fewer than two points. */
export function Sparkline({ values, width = 104, height = 26 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const step = width / (values.length - 1);
  const pts = values.map((v, i) => [i * step, height - 2 - (v / max) * (height - 4)] as const);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block overflow-visible" aria-hidden>
      <polygon points={`0,${height} ${line} ${width},${height}`} fill="rgba(110,231,183,0.12)" />
      <polyline points={line} fill="none" stroke="#6ee7b7" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.4" fill="#6ee7b7" />
    </svg>
  );
}

/** Thin progress bar for header figures. */
export function FigureBar({ pct, tone = "bg-emerald-400" }: { pct: number; tone?: string }) {
  return (
    <span className="block h-1.5 w-[104px] overflow-hidden rounded-full bg-white/10" aria-hidden>
      <span className={`drv-seg block h-full rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

export const titleCase = (s: string) => String(s ?? "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
export const initials = (s: string) => String(s ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "D";
export const vehicleLabel = (v: string | null | undefined) => (v === "Vehicle" ? "Car or van" : v || "");

/** One vocabulary for review stages, shared with Driver vetting. */
export function driverStage(d: { kycStatus: string | null; revoked?: boolean; needsKycFix?: boolean; kycResubmitted?: boolean }) {
  if (d.revoked) return { label: "Revoked", text: "text-rose-700", dot: "bg-rose-700" };
  const s = String(d.kycStatus ?? "").toUpperCase();
  if (s === "APPROVED_KYC") return { label: "Approved", text: "text-emerald-700", dot: "bg-emerald-500" };
  if (s === "REJECTED_KYC") return { label: "Rejected", text: "text-rose-600", dot: "bg-rose-400" };
  if (s === "PENDING_KYC" && d.needsKycFix) return { label: "Changes requested", text: "text-amber-700", dot: "bg-amber-400" };
  if (s === "PENDING_KYC" && d.kycResubmitted) return { label: "Changes sent", text: "text-violet-700", dot: "bg-violet-500" };
  if (s === "PENDING_KYC") return { label: "In review", text: "text-sky-700", dot: "bg-sky-500" };
  return { label: "Not submitted", text: "text-neutral-500", dot: "bg-neutral-300" };
}

export default function DriversHeader({
  kicker = "Transport",
  title,
  subtitle,
  figures,
  loading,
  onRefresh,
  activeHref,
  waiting = 0,
  lead,
  actions,
  showTabs = true,
  tabs = DRIVER_TABS,
  tone = "dark",
}: {
  /** light: a white card, used on one record (the driver file) instead of the dark section band. */
  tone?: "dark" | "light";
  /** Buttons beside refresh, e.g. Print statement. */
  actions?: ReactNode;
  /** The driver file hides the section tabs; it is one record, not a section. */
  showTabs?: boolean;
  /** Tabs under the band. Defaults to the Drivers sections. */
  tabs?: DriverTab[];
  kicker?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  figures: DriverFigure[];
  loading?: boolean;
  onRefresh?: () => void;
  activeHref: string;
  waiting?: number;
  /** Shown left of the title, e.g. an avatar on the driver file. */
  lead?: ReactNode;
}) {
  const light = tone === "light";
  return (
    <header className={light ? "rounded-lg border border-solid border-neutral-200 bg-white text-neutral-900" : "rounded-lg border border-solid border-[#12342f] bg-[#0b2420] text-white"}>
      <div className={`flex flex-col gap-4 px-5 lg:flex-row ${light ? "py-4 lg:items-center" : "pb-3 pt-5 lg:items-end"}`}>
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          {lead}
          <div className="min-w-0">
            <p className={`m-0 text-[12px] font-semibold ${light ? "text-[#02665e]" : "text-emerald-300/90"}`}>{kicker}</p>
            <h1 className="m-0 mt-1 truncate text-[22px] font-bold tracking-tight">{title}</h1>
            {subtitle ? <p className={`m-0 mt-1 text-[12.5px] ${light ? "text-neutral-500" : "text-white/55"}`}>{subtitle}</p> : null}
          </div>
        </div>
        <dl className={`m-0 grid grid-cols-2 gap-y-3 sm:grid-cols-4 ${light ? "gap-x-0 sm:divide-x sm:divide-neutral-200" : "gap-x-6"}`}>
          {figures.map((f) => (
            <div key={f.label} className={`${f.visual ? "min-w-[7.5rem]" : "min-w-[5.5rem]"} ${light ? "px-5" : ""}`}>
              <dt className={`flex items-center gap-1.5 text-[11.5px] ${light ? "text-neutral-500" : "text-white/50"}`}>{f.icon}{f.label}</dt>
              <dd className={`m-0 mt-0.5 text-[22px] font-semibold tabular-nums leading-none ${f.warn ? (light ? "text-amber-700" : "text-amber-300") : light ? "text-neutral-900" : "text-white"}`}>
                {loading ? <span className={`inline-block h-5 w-8 animate-pulse rounded align-middle ${light ? "bg-neutral-100" : "bg-white/10"}`} /> : typeof f.value === "number" ? f.value.toLocaleString() : f.value}
              </dd>
              {f.visual && !loading ? <dd className="m-0 mt-1.5">{f.visual}</dd> : null}
              {f.hint ? <dd className={`m-0 mt-1 text-[11px] ${light ? "text-neutral-400" : "text-white/40"}`}>{f.hint}</dd> : null}
            </div>
          ))}
        </dl>
        {actions ? <div className={`flex flex-shrink-0 items-center gap-2 self-start ${light ? "lg:self-center" : "lg:self-end"}`}>{actions}</div> : null}
        {onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh"
            className={`inline-flex h-9 w-9 flex-shrink-0 cursor-pointer items-center justify-center self-start rounded-md border border-solid bg-transparent transition-colors disabled:opacity-50 ${light ? "border-neutral-200 text-neutral-500 hover:bg-neutral-50 hover:text-neutral-900 lg:self-center" : "border-white/15 text-white/70 hover:bg-white/10 hover:text-white lg:self-end"}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        ) : null}
      </div>
      {showTabs ? <nav className="flex gap-5 overflow-x-auto border-0 border-t border-solid border-white/10 px-5" aria-label="Driver sections">
        {tabs.map((tab) => {
          const active = tab.href === activeHref;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`-mb-px inline-flex flex-shrink-0 items-center gap-1.5 border-0 border-b-2 border-solid py-2.5 text-[13px] font-medium no-underline transition-colors ${active ? "border-emerald-400 text-white" : "border-transparent text-white/55 hover:text-white"}`}
            >
              {tab.label}
              {tab.count === "waiting" && waiting > 0 ? (
                <span className="rounded bg-amber-400/20 px-1.5 text-[11px] font-semibold tabular-nums text-amber-200">{waiting}</span>
              ) : null}
            </Link>
          );
        })}
      </nav> : light ? null : <div className="h-2" aria-hidden />}
    </header>
  );
}

/** Panel used across the driver pages. */
export function DriverPanel({ title, meta, action, children, className = "" }: { title: ReactNode; meta?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`drv-rise min-w-0 rounded-lg border border-solid border-neutral-200 bg-white ${className}`}>
      <header className="flex items-center gap-3 border-0 border-b border-solid border-neutral-100 px-4 py-3">
        <h2 className="m-0 flex-1 text-[14px] font-semibold text-neutral-900">{title}</h2>
        {meta ? <span className="text-[12px] tabular-nums text-neutral-500">{meta}</span> : null}
        {action}
      </header>
      {children}
    </section>
  );
}

/** Motion shared by the driver pages; respects reduced motion. */
export const DRIVER_MOTION_CSS = `
  .drv, .drv * { box-sizing: border-box; }
  @keyframes drvRise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @keyframes drvGrow { from { transform: scaleY(0); } }
  @keyframes drvWidth { from { transform: scaleX(0); } }
  .drv-rise { animation: drvRise .35s cubic-bezier(.2,.8,.2,1) both; }
  .drv-grid > .drv-rise:nth-child(2) { animation-delay: .05s; } .drv-grid > .drv-rise:nth-child(3) { animation-delay: .1s; }
  .drv-bar { transform-origin: bottom; animation: drvGrow .6s .15s cubic-bezier(.2,.8,.2,1) both; }
  .drv-seg { transform-origin: left; animation: drvWidth .7s .1s cubic-bezier(.2,.8,.2,1) both; }
  @media (prefers-reduced-motion: reduce) { .drv-rise, .drv-bar, .drv-seg { animation: none !important; } }
`;
