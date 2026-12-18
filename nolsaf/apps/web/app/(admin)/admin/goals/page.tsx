"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarCheck2, CalendarDays, CheckCircle2, ChevronRight, FileCheck2, Flag, Lock, Plus, RefreshCw, Siren } from "lucide-react";
import { LockedCard, eatTodayIso, useFinanceData } from "../expenses/_shared";
import { BasisTag, Card, Empty, GoalState, ProgressBar, RouteTag, SeverityTag, fmt, fmtValue, monthName, type GoalLine, type GoalRoute, type MonthFigures, type Signal } from "./_ui";
import { GoalsBand } from "./_band";

/**
 * Route: where NoLSAF stands, on one page. Goals are measured against the
 * latest sealed month; the month in progress is shown as "so far".
 */

type RouteData = {
  currentMonth: string;
  routes: GoalRoute[];
  signals: Signal[];
  milestones: Array<{ ref: string; name: string; description: string; status: "ACTIVE" | "MET"; metMonth: string | null; progress: string | null }>;
  live: MonthFigures;
  closed: { month: string; sealed: boolean; figures: MonthFigures; sealBlocker: string | null };
  goals: GoalLine[];
  goalsMeasuredAt: { month: string; sealed: boolean };
  seals: Array<{ month: string; hash: string; sealedAt: string }>;
  trend: Array<{ month: string; revenue: number; totalCosts: number; net: number | null }>;
  facts: Array<{ kind: string; value: number | null; low: number | null; high: number | null; asOf: string; evidence: string }>;
};

const primary = "inline-flex h-9 items-center gap-1.5 rounded-md border-0 bg-white px-4 text-xs font-semibold text-[#024d47] no-underline transition hover:bg-emerald-50 hover:no-underline";
const ghost = "inline-flex h-9 items-center gap-1.5 rounded-md border border-solid border-white/20 bg-transparent px-3.5 text-xs font-semibold text-white no-underline transition hover:bg-white/10 hover:no-underline";

export default function RoutePage() {
  const route = useFinanceData<RouteData>("/api/admin/goals/route");
  if (route.locked) return <LockedCard what="The route" />;
  const d = route.data;
  const closed = d?.closed.figures.values;
  const live = d?.live.values;
  const top = (d?.goals ?? []).filter((g) => !g.parentRef);
  const childrenOf = (ref: string) => (d?.goals ?? []).filter((g) => g.parentRef === ref);
  const routeOf = (ref: string) => d?.routes?.find((r) => r.ref === ref) ?? null;
  const signals = d?.signals ?? [];
  const quality = d ? [...new Map([...d.closed.figures.quality, ...d.live.quality].map((q) => [q.key, q])).values()] : [];

  return (
    <div className="w-full min-w-0 space-y-4">
      <GoalsBand
        eyebrow="NoLSAF route"
        title="Where NoLSAF stands"
        subtitle="Every figure is computed from the books. Targets are set by admins; actuals never are."
        actions={
          <>
            <button type="button" onClick={route.reload} className={ghost} aria-label="Refresh"><RefreshCw className={`h-3.5 w-3.5 ${route.loading ? "animate-spin" : ""}`} /> Refresh</button>
            <Link href="/admin/goals/goals?new=1" className={primary}><Plus className="h-3.5 w-3.5" /> New goal</Link>
          </>
        }
        facts={[
          { label: "Revenue run rate", value: d ? fmtValue(closed?.revenueRunRate, "TZS") : "...", detail: "a year, at the recent monthly pace" },
          { label: `Net, ${d ? monthName(d.closed.month, true) : ""}`, value: d ? fmtValue(closed?.net, "TZS") : "...", detail: d ? (d.closed.sealed ? "sealed" : "draft, not sealed") : "", tone: closed?.net?.value != null && closed.net.value < 0 ? "text-rose-300" : "text-white" },
          { label: "Revenue covers costs", value: d ? fmtValue(closed?.coverage, "PERCENT") : "...", detail: "revenue / total costs incl. payroll" },
          { label: "Runway", value: d ? (closed?.runwayMonths?.value != null ? fmt(closed.runwayMonths.value, "MONTHS") : closed?.runwayMonths?.note ?? "Not available") : "...", detail: closed?.cash?.basis === "MISSING" ? "declare the cash position" : "from declared cash" },
        ]}
      />

      {route.error ? <p className="m-0 rounded-xl border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{route.error}</p> : null}

      {d && !d.closed.sealed ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-solid border-amber-200 bg-amber-50 px-4 py-3">
          <CalendarCheck2 className="h-5 w-5 shrink-0 text-amber-700" />
          <p className="m-0 min-w-0 flex-1 text-sm text-amber-900">
            <b>{monthName(d.closed.month)}</b> is not sealed. {d.closed.sealBlocker ?? "It is ready: seal it so its figures are frozen and its pack can be printed."}
          </p>
          <Link href="/admin/goals/months" className="inline-flex h-8 items-center gap-1 rounded-full bg-amber-900 px-3 text-xs font-bold text-white no-underline hover:no-underline">Open months <ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card
          title="Goals"
          note={d ? (d.goalsMeasuredAt.sealed ? `Measured at the ${monthName(d.goalsMeasuredAt.month)} seal` : "No month sealed yet, so goals have no actual. Seal a month to measure them.") : "..."}
          action={<Link href="/admin/goals/goals" className="text-xs font-semibold text-[#02665e] no-underline hover:underline">All goals</Link>}
        >
          {!d ? (
            <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-neutral-100" />)}</div>
          ) : top.length === 0 ? (
            <Empty title="No goals yet" detail="Set five to eight company goals on metrics from the catalogue. Each one is measured from the books at every seal." action={<Link href="/admin/goals/goals?new=1" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0b2420] px-4 text-xs font-bold text-white no-underline hover:no-underline"><Plus className="h-3.5 w-3.5" /> Set the first goal</Link>} />
          ) : (
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {top.map((g) => (
                <li key={g.ref} className="px-5 py-3.5">
                  <GoalRow goal={g} route={routeOf(g.ref)} />
                  {childrenOf(g.ref).length ? (
                    <ul className="m-0 mt-3 list-none space-y-2.5 border-0 border-l-2 border-solid border-neutral-100 py-0 pl-4 pr-0">
                      {childrenOf(g.ref).map((c) => <li key={c.ref}><GoalRow goal={c} route={routeOf(c.ref)} small /></li>)}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="min-w-0 space-y-4">
          <SignalsPanel signals={signals} ready={Boolean(d)} />
          <MilestonesPanel milestones={d?.milestones ?? []} ready={Boolean(d)} />
          <MonthPanel month={d?.currentMonth ?? null} live={live} />

          <Card title="Facts the books cannot see" action={<Link href="/admin/goals/facts" className="text-xs font-semibold text-[#02665e] no-underline hover:underline">Declare</Link>}>
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {(["CASH", "VALUATION_MULTIPLE"] as const).map((kind) => {
                const f = d?.facts.find((x) => x.kind === kind);
                return (
                  <li key={kind} className="flex items-start gap-3 px-5 py-3">
                    <FileCheck2 className={`mt-0.5 h-4 w-4 shrink-0 ${f ? "text-sky-600" : "text-neutral-300"}`} />
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-xs font-semibold text-neutral-900">{kind === "CASH" ? "Cash in bank and wallets" : "Valuation multiple"}</p>
                      <p className="m-0 mt-0.5 truncate text-[11px] text-neutral-500">{f ? `As of ${f.asOf.slice(0, 10)} · ${f.evidence}` : "Not declared"}</p>
                    </div>
                    <span className="shrink-0 text-xs font-bold tabular-nums text-neutral-900">{f ? (kind === "CASH" ? fmt(f.value, "TZS") : `${f.low} to ${f.high}x`) : "Missing"}</span>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card title="How much to trust these figures" note={quality.length ? `${quality.length} figure${quality.length === 1 ? " is" : "s are"} not fully recorded` : "Everything shown is recorded"}>
            {quality.length ? (
              <ul className="m-0 list-none space-y-2 p-4">
                {quality.map((q) => <li key={q.key} className="flex items-start gap-2 text-xs text-neutral-700"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />{q.detail}</li>)}
              </ul>
            ) : (
              <p className="m-0 flex items-center gap-2 px-5 py-4 text-xs text-emerald-800"><CheckCircle2 className="h-4 w-4" /> Nothing estimated or missing.</p>
            )}
          </Card>
        </div>
      </div>

      <Card title="Revenue against costs, by sealed month" note="Frozen figures only. A month joins this chart when it is sealed.">
        {!d ? <div className="m-5 h-40 animate-pulse rounded-lg bg-neutral-100" /> : d.trend.length === 0 ? (
          <Empty title="No sealed months yet" detail="Seal the last closed month to start the record." />
        ) : <TrendBars points={d.trend} />}
      </Card>

      <p className="m-0 flex items-center gap-1.5 px-1 text-[11px] text-neutral-500"><Lock className="h-3 w-3" /> Sealed months never change. A later correction shows as a restatement in the next month.</p>
    </div>
  );
}

function GoalRow({ goal, route, small = false }: { goal: GoalLine; route: GoalRoute | null; small?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/admin/goals/goals?goal=${goal.ref}`} className={`min-w-0 flex-1 truncate font-semibold text-neutral-900 no-underline hover:underline ${small ? "text-xs" : "text-sm"}`}>{goal.title}</Link>
        {goal.status === "ACTIVE" ? <RouteTag route={route} /> : null}
        <GoalState goal={goal} />
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="min-w-0 flex-1"><ProgressBar progress={goal.progress} reached={goal.reached} /></span>
        <span className="shrink-0 text-[11px] tabular-nums text-neutral-500">{goal.progress == null ? "" : `${Math.round(goal.progress * 100)}%`}</span>
      </div>
      <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-500">
        <span>{goal.metricLabel}</span>
        <span><b className="tabular-nums text-neutral-800">{fmt(goal.actual, goal.unit)}</b> now</span>
        <span>{goal.direction === "AT_MOST" ? "at most" : "target"} <b className="tabular-nums text-neutral-800">{fmt(goal.target, goal.unit)}</b> by {monthName(goal.deadlineMonth, true)}</span>
        {goal.actual != null ? <BasisTag basis={goal.actualBasis} /> : null}
      </p>
      {route && route.neededGrowth != null && route.trendGrowth != null && route.method === "LOG" ? (
        <p className="m-0 mt-1 text-[11px] text-neutral-500">
          Needs <b className="tabular-nums text-neutral-800">{route.neededGrowth}%</b> a month; the trend shows <b className={`tabular-nums ${route.trendGrowth >= route.neededGrowth ? "text-emerald-700" : "text-rose-700"}`}>{route.trendGrowth}%</b>
        </p>
      ) : null}
    </div>
  );
}

function TrendBars({ points }: { points: RouteData["trend"] }) {
  const max = Math.max(1, ...points.flatMap((p) => [p.revenue, p.totalCosts]));
  return (
    <div className="overflow-x-auto px-5 py-4">
      <div className="flex min-w-[32rem] items-end gap-3" style={{ height: 180 }}>
        {points.map((p) => (
          <div key={p.month} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${monthName(p.month)}: revenue ${fmt(p.revenue, "TZS", true)}, costs ${fmt(p.totalCosts, "TZS", true)}`}>
            <div className="flex flex-1 items-end justify-center gap-1">
              <span className="w-3 rounded-t bg-[#02665e]" style={{ height: `${(p.revenue / max) * 100}%` }} />
              <span className="w-3 rounded-t bg-rose-300" style={{ height: `${(p.totalCosts / max) * 100}%` }} />
            </div>
            <span className="mt-1.5 block truncate text-center text-[10px] text-neutral-500">{monthName(p.month, true)}</span>
            <span className={`block text-center text-[10px] font-semibold tabular-nums ${p.net != null && p.net < 0 ? "text-rose-600" : "text-emerald-700"}`}>{p.net == null ? "" : fmt(p.net, "TZS")}</span>
          </div>
        ))}
      </div>
      <p className="m-0 mt-3 flex gap-4 text-[11px] text-neutral-500">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-[#02665e]" /> Revenue</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-rose-300" /> Total costs</span>
        <span>Figure under each month: net result</span>
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Side panels: signals, milestones and the month in progress.          */
/* ------------------------------------------------------------------ */

type RouteMilestone = RouteData["milestones"][number];
type LiveValues = MonthFigures["values"] | undefined;

const SEV_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
const SEV_LOOK: Record<(typeof SEV_ORDER)[number], { bar: string; dot: string; label: string }> = {
  CRITICAL: { bar: "bg-rose-600", dot: "bg-rose-600", label: "Critical" },
  HIGH: { bar: "bg-orange-500", dot: "bg-orange-500", label: "High" },
  MEDIUM: { bar: "bg-amber-400", dot: "bg-amber-400", label: "Medium" },
  LOW: { bar: "bg-slate-300", dot: "bg-slate-400", label: "Low" },
};

/** The frame every side panel shares: icon, title, one-line state, a link to the full page. */
function SidePanel({ icon, title, note, href, linkLabel, children }: { icon: React.ReactNode; title: string; note: React.ReactNode; href?: string; linkLabel?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-md border border-solid border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-3 px-4 py-3.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[4px] bg-[#02665e]/[0.08] text-[#02665e]">{icon}</span>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[14px] font-semibold leading-tight text-slate-900">{title}</h2>
          <p className="m-0 mt-0.5 truncate text-[12px] text-slate-500">{note}</p>
        </div>
        {href ? (
          <Link href={href} className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-[12px] font-semibold text-[#02665e] no-underline hover:bg-[#02665e]/[0.06] hover:no-underline">
            {linkLabel} <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function SignalsPanel({ signals, ready }: { signals: Signal[]; ready: boolean }) {
  const counts = SEV_ORDER.map((k) => ({ k, n: signals.filter((s) => s.severity === k).length })).filter((c) => c.n > 0);
  return (
    <SidePanel
      icon={<Siren className="h-4 w-4" />}
      title="Signals"
      note={!ready ? "..." : signals.length ? `${signals.length} raised this month, provisional until sealed` : "No rule is raised this month"}
      href="/admin/goals/signals"
      linkLabel="Open"
    >
      {!ready ? (
        <div className="space-y-2 px-4 pb-4">{[0, 1, 2].map((i) => <div key={i} className="h-9 animate-pulse rounded-md bg-slate-100" />)}</div>
      ) : signals.length === 0 ? (
        <div className="mx-4 mb-4 flex items-center gap-2.5 rounded-md bg-emerald-50/70 px-3 py-3 text-[12.5px] text-emerald-900 ring-1 ring-inset ring-emerald-100">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> Nothing to act on. Every rule is within its line.
        </div>
      ) : (
        <>
          <div className="px-4 pb-3">
            <div className="flex h-1.5 gap-[2px] overflow-hidden rounded-[2px]" aria-hidden>
              {counts.map((c) => <span key={c.k} className={SEV_LOOK[c.k].bar} style={{ flexGrow: c.n }} />)}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {counts.map((c) => (
                <span key={c.k} className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-600">
                  <span className={`h-2 w-2 rounded-[2px] ${SEV_LOOK[c.k].dot}`} aria-hidden />
                  {SEV_LOOK[c.k].label} <b className="tabular-nums text-slate-900">{c.n}</b>
                </span>
              ))}
            </div>
          </div>
          <ul className="m-0 list-none border-0 border-t border-solid border-slate-100 p-0">
            {signals.slice(0, 5).map((s) => (
              <li key={s.key} className="border-0 border-b border-solid border-slate-100 last:border-b-0">
                <Link href="/admin/goals/signals" className="group flex items-center gap-3 px-4 py-2.5 no-underline hover:bg-[#f7fbfa] hover:no-underline">
                  <span className={`h-2 w-2 shrink-0 rounded-[2px] ${SEV_LOOK[s.severity]?.dot ?? "bg-slate-400"}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold text-slate-800 group-hover:text-[#02665e]">{s.title}</span>
                    <span className="block truncate text-[11px] text-slate-500">{SEV_LOOK[s.severity]?.label ?? s.severity}{s.ack ? " · acknowledged" : " · needs a note"}</span>
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-[#02665e]" />
                </Link>
              </li>
            ))}
          </ul>
          {signals.length > 5 ? <p className="m-0 border-0 border-t border-solid border-slate-100 px-4 py-2 text-[11.5px] text-slate-500">and {signals.length - 5} more</p> : null}
        </>
      )}
    </SidePanel>
  );
}

function MilestonesPanel({ milestones, ready }: { milestones: RouteMilestone[]; ready: boolean }) {
  const met = milestones.filter((m) => m.status === "MET");
  const ahead = milestones.filter((m) => m.status === "ACTIVE");
  const shown: RouteMilestone[] = [...met.slice(-1), ...ahead.slice(0, 3)];
  const total = met.length + ahead.length;
  return (
    <SidePanel
      icon={<Flag className="h-4 w-4" />}
      title="Milestones"
      note={!ready ? "..." : total ? `${met.length} of ${total} met` : "None set yet"}
      href="/admin/goals/milestones"
      linkLabel="Open"
    >
      {!ready ? (
        <div className="space-y-2 px-4 pb-4">{[0, 1].map((i) => <div key={i} className="h-9 animate-pulse rounded-md bg-slate-100" />)}</div>
      ) : total === 0 ? (
        <div className="mx-4 mb-4 rounded-md border border-dashed border-slate-300 px-4 py-4 text-center">
          <p className="m-0 text-[12.5px] font-semibold text-slate-800">Mark the points that prove progress</p>
          <p className="m-0 mt-1 text-[11.5px] leading-relaxed text-slate-500">Like covering costs 3 months in a row. A seal meets them, never a click.</p>
          <Link href="/admin/goals/milestones" className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md bg-[#02665e] px-3 text-[12px] font-semibold text-white no-underline hover:bg-[#014d47] hover:no-underline"><Plus className="h-3.5 w-3.5" /> Add a milestone</Link>
        </div>
      ) : (
        <>
          <div className="px-4 pb-3">
            <div className="flex gap-1" aria-hidden>
              {Array.from({ length: Math.min(total, 12) }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-[1px] ${i < met.length ? "bg-[#02665e]" : "bg-slate-200"}`} />)}
            </div>
          </div>
          <ol className="m-0 list-none border-0 border-t border-solid border-slate-100 p-0">
            {shown.map((m, i) => (
              <li key={m.ref} className="relative flex items-start gap-3 px-4 py-2.5">
                {i < shown.length - 1 ? <span className="absolute bottom-0 left-[1.6rem] top-8 w-px bg-slate-200" aria-hidden /> : null}
                <span className={`relative mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-[4px] ${m.status === "MET" ? "bg-[#02665e] text-white" : "border border-solid border-slate-300 bg-white"}`}>
                  {m.status === "MET" ? <CheckCircle2 className="h-3 w-3" /> : null}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[12.5px] font-semibold text-slate-800">{m.name}</p>
                  <p className="m-0 mt-0.5 truncate text-[11px] text-slate-500">{m.status === "MET" ? `Met at the ${monthName(m.metMonth!, true)} seal` : m.progress ?? "Judged at the next seal"}</p>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </SidePanel>
  );
}

function MonthPanel({ month, live }: { month: string | null; live: LiveValues }) {
  const today = eatTodayIso();
  const [y, mo] = (month ?? today.slice(0, 7)).split("-").map(Number);
  const daysIn = new Date(y, mo, 0).getDate();
  const day = month && today.slice(0, 7) === month ? Number(today.slice(8, 10)) : daysIn;
  const revenue = live?.revenue?.value ?? null;
  const costs = live?.totalCosts?.value ?? null;
  const net = live?.net?.value ?? null;
  const cover = revenue != null && costs ? Math.max(0, Math.min(100, (revenue / costs) * 100)) : null;
  const figures = [
    { k: "revenue", label: "Revenue", unit: "TZS" as const },
    { k: "totalCosts", label: "Total costs", unit: "TZS" as const },
    { k: "net", label: "Net", unit: "TZS" as const },
    { k: "bookings", label: "Paid bookings", unit: "COUNT" as const },
  ];
  return (
    <SidePanel
      icon={<CalendarDays className="h-4 w-4" />}
      title={month ? `${monthName(month)} so far` : "This month so far"}
      note="Still running, so not used for goals"
    >
      <div className="px-4 pb-3">
        <div className="flex items-baseline justify-between text-[11.5px] text-slate-500">
          <span>Day <b className="tabular-nums text-slate-800">{day}</b> of {daysIn}</span>
          <span className="tabular-nums">{Math.round((day / daysIn) * 100)}% of the month</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-[2px] bg-slate-100" aria-hidden>
          <span className="block h-full bg-slate-400" style={{ width: `${(day / daysIn) * 100}%` }} />
        </div>
      </div>
      <dl className="m-0 grid grid-cols-2 border-0 border-t border-solid border-slate-100">
        {figures.map((f, i) => {
          const v = live?.[f.k];
          const negative = f.k === "net" && net != null && net < 0;
          return (
            <div key={f.k} className={`min-w-0 px-4 py-3 ${i % 2 ? "border-0 border-l border-solid border-slate-100" : ""} ${i >= 2 ? "border-0 border-t border-solid border-slate-100" : ""}`}>
              <dt className="flex items-center justify-between gap-2 text-[11.5px] text-slate-500">
                <span className="truncate">{f.label}</span>
                {v ? <BasisTag basis={v.basis} /> : null}
              </dt>
              <dd className={`m-0 mt-1 truncate text-[17px] font-bold tracking-tight tabular-nums ${negative ? "text-rose-700" : "text-slate-900"}`}>{live ? fmtValue(v, f.unit) : "..."}</dd>
            </div>
          );
        })}
      </dl>
      {cover != null ? (
        <div className="border-0 border-t border-solid border-slate-100 bg-slate-50/70 px-4 py-3">
          <div className="flex items-baseline justify-between text-[11.5px] text-slate-600">
            <span>Revenue covers costs</span>
            <b className={`tabular-nums ${cover >= 100 ? "text-emerald-700" : "text-slate-900"}`}>{cover.toFixed(1)}%</b>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-[2px] bg-slate-200" aria-hidden>
            <span className={`block h-full ${cover >= 100 ? "bg-emerald-500" : "bg-[#02665e]"}`} style={{ width: `${cover}%` }} />
          </div>
        </div>
      ) : null}
    </SidePanel>
  );
}
