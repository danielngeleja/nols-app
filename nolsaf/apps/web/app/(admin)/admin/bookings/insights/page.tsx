"use client";

// Booking insights for one property, one property type or one region.
// Opened from the admin home "Top property", "Top type" and "Leading region" cards.
//   /admin/bookings/insights?property=<property ref>&days=30
//   /admin/bookings/insights?type=BUNGALOW&days=30
//   /admin/bookings/insights?region=Dar%20es%20Salaam&days=30
// Data: GET /api/admin/performance/booking-insights (same query).

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, BarChart3, Building2, CalendarSearch, Eye, MapPin, Table2 } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import apiClient from "@/lib/apiClient";
import type { BookingTry } from "@/lib/bookingTries";
import Tries from "./Tries";

type Outcome = "RECEIVED" | "PAYING" | "NOT_PAID" | "CANCELLED";
type Day = { day: string; received: number; paying: number; notPaid: number; cancelled: number };
type SeasonLevel = "PEAK" | "HIGH" | "NORMAL" | "LOW";
type Seasons = {
  confidence: "NONE" | "EARLY" | "BUILDING" | "SOLID";
  monthsObserved: number;
  pastStays: number;
  series: Array<{ month: string; stays: number; nights: number; value: number; future: boolean; expected: number | null }>;
  profile: Array<{ month: number; name: string; yearsObserved: number; avgStays: number | null; avgNights: number | null; index: number | null; level: SeasonLevel | null }>;
  peakMonths: string[];
  lowMonths: string[];
  nextPeak: { month: string; name: string; index: number; expected: number; onBooks: number } | null;
  weekdays: Array<{ name: string; stays: number }>;
  busiestWeekday: string | null;
  lead: { sameWeek: number; upToMonth: number; upToQuarter: number; longer: number; medianDays: number | null };
};
type Insights = {
  scope: "property" | "type" | "region";
  subject: {
    title?: string; type: string; status?: string; regionName?: string | null; district?: string | null;
    propertyRef?: string | null; propertyCount?: number;
  };
  window: { days: number; from: string; to: string };
  totals: {
    tried: number; reachedPayment: number; received: number; paying: number; notPaid: number; cancelled: number;
    paymentFailed: number; needsReview: number; receivedValue: number; commission: number;
    conversion: number | null; avgNights: number | null; avgLeadDays: number | null;
  };
  previous: { tried: number; received: number };
  daily: Day[];
  channels: Array<{ channel: string; count: number }>;
  properties?: Array<{ ref: string | null; title: string; regionName: string | null; tried: number; received: number }>;
  breakdown?: {
    districts: Array<{ name: string; tried: number; received: number }>;
    types: Array<{ type: string; tried: number; received: number }>;
  };
  /** Got at least as far as: started, at payment, paid, arrived. */
  line: number[];
  lost: number;
  tries: BookingTry[];
  seasons?: Seasons;
  truncated: boolean;
};

// Outcome colours: green shades for money in or coming, orange for lost, grey for cancelled.
// Told apart by eye and with colour blindness; every use also has its label beside it.
const OUTCOMES: Array<{ key: Outcome; field: keyof Omit<Day, "day">; label: string; color: string; meaning: string }> = [
  { key: "RECEIVED", field: "received", label: "Received", color: "#02665e", meaning: "Paid and confirmed" },
  { key: "PAYING", field: "paying", label: "Still paying", color: "#3fb59b", meaning: "Checkout open or payment processing" },
  { key: "NOT_PAID", field: "notPaid", label: "Did not pay", color: "#c2410c", meaning: "Left before paying, or the payment window closed" },
  { key: "CANCELLED", field: "cancelled", label: "Cancelled", color: "#7d8f8a", meaning: "Cancelled after booking" },
];
const WINDOWS = [7, 30, 90] as const;
const CHANNEL_LABEL: Record<string, string> = { MNO: "Mobile money", CARD: "Card", BANK: "Bank", NOT_RECORDED: "Not recorded" };

const CARD = "min-w-0 rounded-[10px] border border-solid border-[#cfe2dc] bg-white";
const LABEL = "m-0 text-[14px] font-bold text-[#063f3a]";
const tsh = (v: number) => `TSh ${Math.round(Number(v) || 0).toLocaleString()}`;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const humanize = (v: string) => String(v || "").split(/_+/).filter(Boolean).map((t, i) => (i === 0 ? t.charAt(0) + t.slice(1).toLowerCase() : t.toLowerCase())).join(" ");
const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default function BookingInsightsPage() {
  return (
    <Suspense fallback={null}>
      <BookingInsights />
    </Suspense>
  );
}

function BookingInsights() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const property = params.get("property") ?? "";
  const type = params.get("type") ?? "";
  const region = params.get("region") ?? "";
  const requestedDays = Number(params.get("days"));
  const days = (WINDOWS as readonly number[]).includes(requestedDays) ? requestedDays : 30;

  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState<{ kind?: "missing"; title?: string; cause?: unknown } | null>(null);
  const [loading, setLoading] = useState(true);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = (asked.current += 1);
    if (!property && !type && !region) {
      setError({ kind: "missing", title: "Choose a listing, a type or a region" });
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiClient.get<Insights>("/api/admin/performance/booking-insights", { params: { days, ...(property ? { property } : type ? { type } : { region }) } });
      if (mine === asked.current) { setData(res.data); setError(null); }
    } catch (cause) {
      if (mine === asked.current) setError({ cause });
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, [property, type, region, days]);
  useEffect(() => { void load(); return () => { asked.current += 1; }; }, [load]);

  const setDays = (next: number) => {
    const q = new URLSearchParams(params.toString());
    q.set("days", String(next));
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };

  const isProperty = data?.scope === "property";
  const isRegion = data?.scope === "region";
  const title = data ? (isProperty ? data.subject.title : isRegion ? data.subject.regionName ?? "Region" : humanize(data.subject.type)) : "";
  const typeHref = data ? `/admin/bookings/insights?type=${encodeURIComponent(data.subject.type)}&days=${days}` : "#";

  return (
    <div id="booking-insights" className="w-full min-w-0 space-y-4">
      <style>{`#booking-insights, #booking-insights * { box-sizing: border-box; }`}</style>

      <header className="flex flex-wrap items-end justify-between gap-x-5 gap-y-3">
        <div className="min-w-0">
          <Link href="/admin/home" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#02665e] no-underline"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />Admin home</Link>
          <h1 className="m-0 mt-1.5 text-[22px] font-bold leading-tight text-[#063f3a]">{title || (loading ? "\u00a0" : "Bookings")}</h1>
          {data ? (
            <p className="m-0 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px] text-[#40564f]">
              {isProperty ? (
                <>
                  <Link href={typeHref} className="inline-flex items-center gap-1.5 text-[#02665e] no-underline hover:underline"><Building2 className="h-3.5 w-3.5" aria-hidden />{humanize(data.subject.type)}</Link>
                  {data.subject.regionName ? <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />{[data.subject.district, data.subject.regionName].filter(Boolean).join(", ")}</span> : null}
                  {data.subject.status && data.subject.status !== "APPROVED" ? <span>{humanize(data.subject.status)}</span> : null}
                  {data.subject.propertyRef ? <Link href={`/admin/properties/previews?previewId=${encodeURIComponent(data.subject.propertyRef)}`} className="inline-flex items-center gap-1.5 text-[#02665e] no-underline hover:underline"><Eye className="h-3.5 w-3.5" aria-hidden />See the listing</Link> : null}
                </>
              ) : <span className="inline-flex items-center gap-1.5">{isRegion ? <MapPin className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> : <Building2 className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />}{plural(data.subject.propertyCount ?? 0, "approved listing", "approved listings")}</span>}
            </p>
          ) : null}
        </div>
        <div role="group" aria-label="Bookings placed in the last" className="flex gap-4">
          {WINDOWS.map((w) => <button key={w} type="button" onClick={() => setDays(w)} aria-pressed={days === w} className={`cursor-pointer border-0 border-b-2 border-solid bg-transparent px-0 py-1.5 text-[13.5px] font-semibold [font-family:inherit] ${days === w ? "border-[#02665e] text-[#02665e]" : "border-transparent text-[#566b65] hover:text-[#02665e]"}`}>{w} days</button>)}
        </div>
      </header>

      {error ? <PageProblem what="report" kind={error.kind} cause={error.cause} title={error.title} back={{ href: "/admin/home", label: "Admin home" }} onRetry={load}
      /> : !data ? (
        <div className={`${CARD} h-64 animate-pulse bg-[#f3faf7]`} aria-busy="true" aria-label="Loading booking insights" />
      ) : (
        <div className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`}>
          {data.totals.tried === 0 ? (
            <div className={`${CARD} grid justify-items-center gap-1 px-5 py-9 text-center`}>
              <span className="mb-2 grid h-11 w-11 place-items-center rounded-[10px] border border-solid border-[#b4d3c9] bg-[#f3faf7] text-[#02665e]"><CalendarSearch className="h-5 w-5" aria-hidden /></span>
              <p className="m-0 text-[15px] font-bold text-[#063f3a]">Nobody tried to book in {days} days</p>
              <p className="m-0 text-[13.5px] text-[#40564f]">{data.previous.tried > 0 ? `${plural(data.previous.tried, "try", "tries")} in the ${days} days before.` : days < 90 ? "Choose more days above." : "Nobody in the 90 days before either."}</p>
            </div>
          ) : (
            <>
              <Tries key={`${property}${type}${region}${days}`} line={data.line} tries={data.tries} showStay={!isProperty}
                figures={{ received: data.totals.receivedValue, lost: data.lost, commission: data.totals.commission, nights: data.totals.avgNights, ahead: data.totals.avgLeadDays, before: data.previous, days, needsReview: data.totals.needsReview }} />
              {/* A chart of one or two tries says less than the line above. */}
              {data.totals.tried > 2 ? <DailyChart data={data} /> : null}
              {data.channels.length || !isProperty ? (
                <div className={`grid gap-4 ${data.channels.length && !isProperty ? "lg:grid-cols-[1fr_2fr]" : ""}`}>
                  {data.channels.length ? <Channels data={data} /> : null}
                  {isProperty ? null : <TopListings data={data} days={days} />}
                </div>
              ) : null}
              {isRegion && data.breakdown ? <RegionBreakdown data={data} days={days} /> : null}
            </>
          )}
          {/* Seasons read all received stays, not just this window, so they show even when the window is quiet. */}
          {data.seasons ? <SeasonsSection seasons={data.seasons} scope={data.scope} /> : null}
          {data.truncated ? <p className="m-0 text-[12.5px] text-[#566b65]">Showing the most recent 20,000 bookings in this window.</p> : null}
        </div>
      )}
    </div>
  );
}

function niceMax(v: number) {
  if (v <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= v) return m * step;
  return 10 * step;
}

function DailyChart({ data }: { data: Insights }) {
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const totals = data.daily.map((d) => d.received + d.paying + d.notPaid + d.cancelled);
  const max = niceMax(Math.max(0, ...totals));
  const ticks = [max, max / 2, 0];
  const labelEvery = Math.ceil(data.daily.length / 7);
  const shown = active != null ? data.daily[active] : null;
  let busiest = -1;
  totals.forEach((v, i) => { if (v > 0 && (busiest < 0 || v > totals[busiest])) busiest = i; });

  return (
    <section className={`${CARD} p-5`} aria-labelledby="daily-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p id="daily-title" className={LABEL}>Tries per day, by how they ended</p>
          <p className="m-0 mt-1 text-[12.5px] text-[#566b65]">
            {busiest >= 0 ? `Busiest day: ${dayLabel(data.daily[busiest].day)}, ${plural(totals[busiest], "try", "tries")}` : "No tries in this window"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ul className="m-0 flex list-none flex-wrap gap-3 p-0" aria-label="Legend">
            {OUTCOMES.map((o) => (
              <li key={o.key} className="inline-flex items-center gap-1.5 text-[12.5px] text-[#40564f]">
                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: o.color }} aria-hidden />{o.label}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setAsTable((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-solid border-[#cfe2dc] bg-white px-2.5 py-1.5 text-[12.5px] font-semibold text-[#40564f] hover:bg-[#f3faf7]"
          >
            {asTable ? <><BarChart3 className="h-3.5 w-3.5" aria-hidden /> Chart</> : <><Table2 className="h-3.5 w-3.5" aria-hidden /> Table</>}
          </button>
        </div>
      </div>

      {asTable ? (
        <div className="mt-4 max-h-80 overflow-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-[12.5px] text-[#566b65]">
                <th className="py-2 pr-3 font-medium">Day</th>
                {OUTCOMES.map((o) => <th key={o.key} className="py-2 pr-3 text-right font-medium">{o.label}</th>)}
                <th className="py-2 text-right font-medium">Tries</th>
              </tr>
            </thead>
            <tbody>
              {data.daily.map((d, i) => (
                <tr key={d.day} className="border-0 border-t border-solid border-[#e8efec]">
                  <td className="py-1.5 pr-3 text-[#40564f]">{dayLabel(d.day)}</td>
                  {OUTCOMES.map((o) => <td key={o.key} className="py-1.5 pr-3 text-right tabular-nums text-[#40564f]">{d[o.field]}</td>)}
                  <td className="py-1.5 text-right font-semibold tabular-nums text-[#10221f]">{totals[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative mt-4">
          {/* Tooltip: values lead, labels follow */}
          {shown ? (
            <div className="pointer-events-none absolute right-0 top-0 z-10 rounded-lg border border-solid border-[#cfe2dc] bg-white px-3 py-2 text-[12.5px] shadow-sm">
              <p className="m-0 font-semibold text-[#10221f]">{dayLabel(shown.day)} · {plural(totals[active!], "try", "tries")}</p>
              {OUTCOMES.map((o) => (
                <p key={o.key} className="m-0 mt-1 flex items-center gap-2 text-[#40564f]">
                  <span className="h-0.5 w-3 rounded" style={{ background: o.color }} aria-hidden />
                  <span className="min-w-[1.5rem] font-semibold tabular-nums text-[#10221f]">{shown[o.field]}</span>{o.label}
                </p>
              ))}
            </div>
          ) : null}
          <div className="flex">
            <div className="flex h-36 w-8 shrink-0 flex-col justify-between pr-2 text-right text-[11px] tabular-nums text-[#566b65]" aria-hidden>
              {ticks.map((tick) => <span key={tick} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">{tick}</span>)}
            </div>
            <div className="relative min-w-0 flex-1">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-36" aria-hidden>
                {ticks.map((tick, i) => <div key={tick} className="absolute inset-x-0 border-0 border-t border-solid border-[#e8efec]" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }} />)}
              </div>
              <div className="relative flex h-36 items-end" onPointerLeave={() => setActive(null)}>
                {data.daily.map((d, i) => {
                  const total = totals[i];
                  const height = (total / max) * 100;
                  return (
                    <div
                      key={d.day}
                      tabIndex={0}
                      role="img"
                      aria-label={`${dayLabel(d.day)}: ${total} tries. ${OUTCOMES.map((o) => `${o.label} ${d[o.field]}`).join(", ")}`}
                      onPointerEnter={() => setActive(i)}
                      onFocus={() => setActive(i)}
                      onBlur={() => setActive(null)}
                      className={`flex h-full min-w-0 flex-1 cursor-default items-end justify-center px-[1px] outline-none ${active === i ? "bg-[#f3faf7]" : ""}`}
                    >
                      <div className="flex w-full max-w-[24px] flex-col-reverse gap-[2px]" style={{ height: `${height}%` }}>
                        {OUTCOMES.filter((o) => d[o.field] > 0).map((o, idx, list) => (
                          <div
                            key={o.key}
                            className={idx === list.length - 1 ? "rounded-t-[4px]" : ""}
                            style={{ flex: `${d[o.field]} 1 0`, background: o.color, minHeight: 2 }}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex text-[11px] text-[#566b65]" aria-hidden>
                {data.daily.map((d, i) => (
                  <span key={d.day} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
                    {i % labelEvery === 0 || i === data.daily.length - 1 ? dayLabel(d.day) : ""}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Channels({ data }: { data: Insights }) {
  const total = data.channels.reduce((s, c) => s + c.count, 0);
  return (
    <section className={`${CARD} p-5`} aria-labelledby="channels-title">
      <p id="channels-title" className={LABEL}>How received bookings paid</p>
      {total === 0 ? (
        <p className="m-0 mt-4 text-sm text-[#566b65]">No received bookings yet.</p>
      ) : (
        <ul className="m-0 mt-4 list-none space-y-3 p-0">
          {data.channels.map((c) => (
            <li key={c.channel}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-[#10221f]">{CHANNEL_LABEL[c.channel] ?? c.channel}</span>
                <span className="text-[#566b65]"><span className="font-semibold text-[#10221f]">{c.count}</span> · {pct(c.count, total)}%</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-[#e3f3ed]" aria-hidden>
                <div className="h-2 rounded-full" style={{ width: `${pct(c.count, total)}%`, background: "#02665e" }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TopListings({ data, days }: { data: Insights; days: number }) {
  const rows = data.properties ?? [];
  return (
    <section className={`${CARD} overflow-hidden`} aria-labelledby="listings-title">
      <div className="flex items-center justify-between gap-3 p-5 pb-3">
        <p id="listings-title" className={LABEL}>{data.scope === "region" ? "Listings in this region" : "Listings in this type"}</p>
        <span className="text-[12.5px] text-[#566b65]">Ranked by bookings received</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-[12.5px] text-[#566b65]">
              <th className="px-5 py-2 font-medium">Listing</th>
              <th className="py-2 pr-3 text-right font-medium">Tried</th>
              <th className="py-2 pr-3 text-right font-medium">Received</th>
              <th className="py-2 pr-5 font-medium">Converted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const share = pct(r.received, r.tried);
              const href = r.ref ? `/admin/bookings/insights?property=${encodeURIComponent(r.ref)}&days=${days}` : null;
              return (
                <tr key={r.ref ?? i} className="border-0 border-t border-solid border-[#e8efec] hover:bg-[#f3faf7]">
                  <td className="max-w-[260px] px-5 py-2.5">
                    {href ? (
                      <Link href={href} className="block truncate font-medium text-[#10221f] no-underline hover:text-[#02665e]">{r.title}</Link>
                    ) : <span className="block truncate font-medium text-[#10221f]">{r.title}</span>}
                    {r.regionName ? <span className="block truncate text-[12.5px] text-[#566b65]">{r.regionName}</span> : null}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-[#40564f]">{r.tried}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums font-semibold text-[#10221f]">{r.received}</td>
                  <td className="py-2.5 pr-5">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-20 rounded-full bg-[#e3f3ed]" aria-hidden>
                        <span className="block h-2 rounded-full" style={{ width: `${share}%`, background: "#02665e" }} />
                      </span>
                      <span className="text-[12.5px] tabular-nums text-[#40564f]">{share}%</span>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Districts and property types inside one region, for the selected window. */
function RegionBreakdown({ data, days }: { data: Insights; days: number }) {
  const b = data.breakdown!;
  const list = (rows: Array<{ key: string; label: string; tried: number; received: number; href?: string }>, title: string, empty: string) => {
    const max = Math.max(1, ...rows.map((r) => r.tried));
    return (
      <section className={`${CARD} p-5`} aria-label={title}>
        <p className={LABEL}>{title}</p>
        {rows.length === 0 ? (
          <p className="m-0 mt-4 text-sm text-[#566b65]">{empty}</p>
        ) : (
          <ul className="m-0 mt-4 list-none space-y-3 p-0">
            {rows.slice(0, 10).map((r) => (
              <li key={r.key}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  {r.href ? (
                    <Link href={r.href} className="truncate text-[#10221f] no-underline hover:text-[#02665e]">{r.label}</Link>
                  ) : <span className="truncate text-[#10221f]">{r.label}</span>}
                  <span className="shrink-0 text-[#566b65]">
                    <span className="font-semibold text-[#10221f]">{r.received}</span> received of {r.tried}
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-[#e3f3ed]" role="img" aria-label={`${r.label}: ${r.tried} tries, ${r.received} received`}>
                  <div className="relative h-2 rounded-full bg-[#9fd5c5]" style={{ width: `${(r.tried / max) * 100}%` }}>
                    <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${pct(r.received, r.tried)}%`, background: "#02665e" }} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {list(b.districts.map((d) => ({ key: d.name, label: d.name, tried: d.tried, received: d.received })), "Districts", "No district bookings in this window.")}
      {list(
        b.types.map((t) => ({ key: t.type, label: humanize(t.type), tried: t.tried, received: t.received, href: `/admin/bookings/insights?type=${encodeURIComponent(t.type)}&days=${days}` })),
        "Property types",
        "No bookings in this window.",
      )}
    </div>
  );
}

// Season levels. Identity is never colour alone: the level name sits beside
// every bar in the legend and in each bar's label.
const LEVELS: Array<{ key: SeasonLevel; label: string; color: string; meaning: string }> = [
  { key: "PEAK", label: "Peak", color: "#02665e", meaning: "A quarter or more above the average month" },
  { key: "HIGH", label: "High", color: "#7fcfb9", meaning: "Above the average month" },
  { key: "NORMAL", label: "Normal", color: "#bcd6cd", meaning: "Close to the average month" },
  { key: "LOW", label: "Quiet", color: "#e0926a", meaning: "A quarter or more below the average month" },
];
const LEVEL_BY_KEY = Object.fromEntries(LEVELS.map((l) => [l.key, l])) as Record<SeasonLevel, (typeof LEVELS)[number]>;
const CONFIDENCE: Record<Seasons["confidence"], { label: string; text: string }> = {
  NONE: { label: "No history", text: "No received stays yet, so there is no season pattern to read." },
  EARLY: { label: "Early signal", text: "Too little history to call seasons with confidence. Treat this as a first look." },
  BUILDING: { label: "Building", text: "At least a year of stays. Each month has been seen once, so one unusual year can still sway it." },
  SOLID: { label: "Solid", text: "Two or more years of stays. Months repeat, so the pattern is worth planning on." },
};
const monthLabel = (key: string, withYear = true) =>
  new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", ...(withYear ? { year: "2-digit" } : {}), timeZone: "UTC" });

function SeasonsSection({ seasons, scope }: { seasons: Seasons; scope: Insights["scope"] }) {
  const [active, setActive] = useState<number | null>(null);
  const conf = CONFIDENCE[seasons.confidence];
  const scopeWord = scope === "property" ? "this listing" : scope === "region" ? "this region" : "this property type";
  const profileMax = niceMax(Math.max(0, ...seasons.profile.map((p) => p.avgStays ?? 0)));
  const seriesMax = niceMax(Math.max(0, ...seasons.series.map((m) => Math.max(m.stays, m.expected ?? 0))));
  const leadTotal = seasons.lead.sameWeek + seasons.lead.upToMonth + seasons.lead.upToQuarter + seasons.lead.longer;
  const weekdayMax = Math.max(1, ...seasons.weekdays.map((w) => w.stays));
  const shown = active != null ? seasons.series[active] : null;
  const p = seasons.nextPeak;

  const tiles = [
    {
      label: "Peak months", value: seasons.peakMonths.length ? seasons.peakMonths.join(", ") : "Not yet clear",
      foot: seasons.peakMonths.length ? "Busiest months for check-ins, year after year" : "Needs more months of stays",
    },
    {
      label: "Next peak", value: p ? `${p.name} ${p.month.slice(0, 4)}` : "Not yet clear",
      foot: p ? `Usually ${plural(Math.round(p.expected), "stay", "stays")}. ${plural(p.onBooks, "stay", "stays")} on the books so far` : "Called once the pattern is clear",
    },
    {
      label: "Quiet months", value: seasons.lowMonths.length ? seasons.lowMonths.join(", ") : "None stand out",
      foot: seasons.lowMonths.length ? "Room for offers and owner outreach" : "No month runs well below average",
    },
    {
      label: "Guests book", value: seasons.lead.medianDays != null ? `${plural(seasons.lead.medianDays, "day", "days")} ahead` : "No stays yet",
      foot: seasons.busiestWeekday ? `Typical figure. Most check in on a ${seasons.busiestWeekday}` : "From stays that have started",
    },
  ];

  if (seasons.confidence === "NONE") return <p className={`${CARD} m-0 px-5 py-3.5 text-[13.5px] text-[#40564f]`}><b className="text-[#063f3a]">No season to read yet.</b> It starts with the first paid stay for {scopeWord}.</p>;

  return (
    <section className={`${CARD} p-5`} aria-labelledby="seasons-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p id="seasons-title" className={`${LABEL} flex items-center gap-1.5`}>Seasons for {scopeWord}</p>
          <p className="m-0 mt-1 max-w-3xl text-[12.5px] text-[#566b65]">
            {plural(seasons.pastStays, "paid stay", "paid stays")} over {plural(seasons.monthsObserved, "month", "months")}, by check-in month. All history, not only the days above. {conf.text}
          </p>
        </div>
        <span className="shrink-0 text-[12.5px] font-semibold text-[#02665e]">{conf.label}</span>
      </div>

      <ul className="m-0 mt-4 grid list-none gap-x-6 gap-y-3 border-0 border-y border-solid border-[#e8efec] p-0 py-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.label} className="min-w-0 text-[12.5px] text-[#566b65]">
            {t.label}
            <b className="block truncate text-[15.5px] font-bold text-[#10221f]" title={t.value}>{t.value}</b>
            {t.foot}
          </li>
        ))}
      </ul>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Typical year */}
        <div className="min-w-0">
          <p className="m-0 text-sm font-semibold text-[#10221f]">A typical year</p>
          <p className="m-0 mt-0.5 text-[12.5px] text-[#566b65]">Average stays per calendar month across the years seen</p>
          <div className="mt-3 flex h-40 items-end gap-1">
            {seasons.profile.map((m) => {
              const level = m.level ? LEVEL_BY_KEY[m.level] : null;
              const height = ((m.avgStays ?? 0) / profileMax) * 100;
              return (
                <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col justify-end" role="img"
                  aria-label={`${m.name}: ${m.avgStays == null ? "not seen yet" : `${m.avgStays} stays on average`}${level ? `, ${level.label.toLowerCase()}` : ""}`}
                  title={`${m.name}: ${m.avgStays == null ? "not seen yet" : `${m.avgStays} stays on average over ${plural(m.yearsObserved, "year", "years")}`}${level ? ` (${level.label})` : ""}`}>
                  <div className="w-full rounded-t-[4px]" style={{ height: `${height}%`, minHeight: m.avgStays ? 2 : 0, background: level?.color ?? "#cbd5e1" }} />
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex gap-1 text-[11px] text-[#566b65]" aria-hidden>
            {seasons.profile.map((m) => <span key={m.month} className="min-w-0 flex-1 text-center">{m.name.slice(0, 1)}</span>)}
          </div>
          <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0" aria-label="Season levels">
            {LEVELS.map((l) => (
              <li key={l.key} className="inline-flex items-center gap-1.5 text-[12.5px] text-[#40564f]" title={l.meaning}>
                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: l.color }} aria-hidden />{l.label}
              </li>
            ))}
          </ul>
        </div>

        {/* Month by month, with the months ahead */}
        <div className="relative min-w-0">
          <p className="m-0 text-sm font-semibold text-[#10221f]">Month by month</p>
          <p className="m-0 mt-0.5 text-[12.5px] text-[#566b65]">The last 24 months, then 6 ahead: on the books so far, and the usual level as an outline</p>
          {shown ? (
            <div className="pointer-events-none absolute right-0 top-0 z-10 rounded-lg border border-solid border-[#cfe2dc] bg-white px-3 py-2 text-[12.5px] shadow-sm">
              <p className="m-0 font-semibold text-[#10221f]">{monthLabel(shown.month)}{shown.future ? ", ahead" : ""}</p>
              <p className="m-0 mt-1 text-[#40564f]"><span className="font-semibold text-[#10221f]">{shown.stays}</span> {shown.future ? "on the books" : "stays"} · {plural(shown.nights, "night", "nights")}</p>
              {shown.expected != null ? <p className="m-0 text-[#40564f]">Usually about <span className="font-semibold text-[#10221f]">{shown.expected}</span></p> : null}
              {!shown.future && shown.value > 0 ? <p className="m-0 text-[#40564f]">{tsh(shown.value)}</p> : null}
            </div>
          ) : null}
          <div className="mt-3 flex h-40 items-end gap-[2px]" onPointerLeave={() => setActive(null)}>
            {seasons.series.map((m, i) => {
              const h = (m.stays / seriesMax) * 100;
              const e = m.expected != null ? (m.expected / seriesMax) * 100 : null;
              return (
                <div key={m.month} tabIndex={0} onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                  role="img" aria-label={`${monthLabel(m.month)}: ${m.stays} ${m.future ? "on the books" : "stays"}${m.expected != null ? `, usually about ${m.expected}` : ""}`}
                  className={`relative flex h-full min-w-0 flex-1 items-end outline-none ${active === i ? "bg-[#f3faf7]" : ""}`}>
                  {e != null ? <div className="absolute inset-x-0 bottom-0 rounded-t-[4px] border border-dashed border-[#02665e]/60" style={{ height: `${e}%` }} aria-hidden /> : null}
                  <div className="relative w-full rounded-t-[4px]" style={{ height: `${h}%`, minHeight: m.stays ? 2 : 0, background: m.future ? "#7fcfb9" : "#02665e" }} />
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex gap-[2px] text-[11px] text-[#566b65]" aria-hidden>
            {seasons.series.map((m, i) => (
              <span key={m.month} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">{i % 6 === 0 ? monthLabel(m.month) : ""}</span>
            ))}
          </div>
          <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0" aria-label="Legend">
            <li className="inline-flex items-center gap-1.5 text-[12.5px] text-[#40564f]"><span className="h-2.5 w-2.5 rounded-[3px] bg-[#02665e]" aria-hidden />Stays</li>
            <li className="inline-flex items-center gap-1.5 text-[12.5px] text-[#40564f]"><span className="h-2.5 w-2.5 rounded-[3px] bg-[#7fcfb9]" aria-hidden />On the books</li>
            <li className="inline-flex items-center gap-1.5 text-[12.5px] text-[#40564f]"><span className="h-2.5 w-2.5 rounded-[3px] border border-dashed border-[#02665e]" aria-hidden />Usual level</li>
          </ul>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <p className="m-0 text-sm font-semibold text-[#10221f]">How far ahead guests book</p>
          {leadTotal === 0 ? <p className="m-0 mt-2 text-sm text-[#566b65]">No started stays yet.</p> : (
            <ul className="m-0 mt-3 list-none space-y-2.5 p-0">
              {[
                { label: "Within a week", n: seasons.lead.sameWeek },
                { label: "1 to 4 weeks", n: seasons.lead.upToMonth },
                { label: "1 to 3 months", n: seasons.lead.upToQuarter },
                { label: "More than 3 months", n: seasons.lead.longer },
              ].map((b) => (
                <li key={b.label}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-[#10221f]">{b.label}</span>
                    <span className="text-[#566b65]"><span className="font-semibold text-[#10221f]">{b.n}</span> · {pct(b.n, leadTotal)}%</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[#e3f3ed]" aria-hidden><div className="h-2 rounded-full" style={{ width: `${pct(b.n, leadTotal)}%`, background: "#02665e" }} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="m-0 text-sm font-semibold text-[#10221f]">Check-in day</p>
          {leadTotal === 0 ? <p className="m-0 mt-2 text-sm text-[#566b65]">No started stays yet.</p> : (
            <div className="mt-3 flex h-28 items-end gap-2">
              {seasons.weekdays.map((w) => (
                <div key={w.name} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" role="img" aria-label={`${w.name}: ${w.stays} check-ins`}>
                  <span className="text-[11px] tabular-nums text-[#566b65]">{w.stays}</span>
                  <div className="w-full max-w-[28px] rounded-t-[4px]" style={{ height: `${(w.stays / weekdayMax) * 100}%`, minHeight: w.stays ? 2 : 0, background: w.name === seasons.busiestWeekday ? "#02665e" : "#b9ddd1" }} />
                  <span className="text-[11px] text-[#566b65]">{w.name.slice(0, 3)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
