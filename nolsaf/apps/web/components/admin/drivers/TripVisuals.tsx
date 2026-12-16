"use client";

/**
 * Visual pieces of the admin trip popup: the journey steps, the route line,
 * the trip health score, the payout split and the full timeline. Everything
 * is derived from the trip record and its assignment history; nothing here
 * fetches.
 */
import { Ban, Car, Check, CreditCard, Flag, MapPin, UserCheck, Wallet, FileText } from "lucide-react";
import { titleCase } from "./DriversHeader";

export type VisualTrip = {
  status: string;
  scheduledAt: string;
  pickupTime: string | null;
  dropoffTime: string | null;
  amount: number;
  currency: string;
  paymentStatus: string | null;
  createdAt: string | null;
  user: { name: string } | null;
  driver: { name: string } | null;
  payout: { status: string; commissionPercent: number | null; commissionAmount: number | null; netPaid: number | null; approvedAt: string | null; paidAt: string | null } | null;
};
export type VisualAudit = { id: number; action: string; kind?: string | null; actorName?: string | null; createdAt: string | null; reason: string | null };

const EAT = "Africa/Dar_es_Salaam";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: EAT });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT });
const stamp = (iso: string | null | undefined) => (iso ? `${day(iso)}, ${clock(iso)}` : "");

export function span(ms: number) {
  const m = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h < 48) return r ? `${h}h ${r}m` : `${h}h`;
  return `${Math.round(h / 24)} days`;
}

const MOVING = ["ARRIVED_PICKUP", "PICKED_UP", "IN_TRANSIT", "IN_PROGRESS", "ARRIVED_DESTINATION", "DROPPED_OFF", "DROPOFF"];
const isRemoval = (a: VisualAudit) => a.action === "TRANSPORT_ADMIN_UNASSIGN_DRIVER" || String(a.kind ?? "").toUpperCase() === "UNASSIGN";
const isCancel = (a: VisualAudit) => a.action === "TRANSPORT_ADMIN_CANCEL_TRIP";

/** Facts every visual reads from, worked out once. */
export function tripFacts(t: VisualTrip, audits: VisualAudit[]) {
  const s = String(t.status ?? "").toUpperCase();
  const cancelled = s === "CANCELED" || s === "CANCELLED";
  const completed = s === "COMPLETED" || s === "FINISHED";
  const paid = String(t.paymentStatus ?? "").toUpperCase() === "PAID";
  const pickedUp = Boolean(t.pickupTime) || MOVING.includes(s) || completed;
  const droppedOff = Boolean(t.dropoffTime) || completed;
  const assignedAt = t.driver ? audits.find((a) => !isRemoval(a) && !isCancel(a))?.createdAt ?? null : null;
  const cancelledAt = audits.find(isCancel)?.createdAt ?? null;
  const payout = String(t.payout?.status ?? "").toUpperCase();
  const removals = audits.filter(isRemoval).length;
  const scheduledMs = new Date(t.scheduledAt).getTime();
  return { s, cancelled, completed, paid, pickedUp, droppedOff, assignedAt, cancelledAt, payout, removals, scheduledMs, hasDriver: Boolean(t.driver) };
}
type Facts = ReturnType<typeof tripFacts>;

/* ---------------- Journey steps (sits in the dark header) ---------------- */

export function TripJourney({ t, f }: { t: VisualTrip; f: Facts }) {
  const steps = [
    { label: "Requested", Icon: FileText, done: true, at: t.createdAt },
    { label: "Paid", Icon: CreditCard, done: f.paid || f.completed, at: null },
    { label: "Driver assigned", Icon: UserCheck, done: f.hasDriver || f.pickedUp, at: f.assignedAt },
    { label: "Picked up", Icon: MapPin, done: f.pickedUp, at: t.pickupTime },
    { label: "Dropped off", Icon: Flag, done: f.droppedOff, at: t.dropoffTime },
    { label: "Driver paid", Icon: Wallet, done: f.payout === "PAID", at: t.payout?.paidAt ?? null },
  ];
  let shown = steps;
  if (f.cancelled) {
    const lastDone = steps.reduce((n, st, i) => (st.done ? i : n), 0);
    shown = [...steps.slice(0, lastDone + 1), { label: "Cancelled", Icon: Ban, done: true, at: f.cancelledAt }];
  }
  const current = f.cancelled ? -1 : shown.findIndex((st) => !st.done);

  return (
    <ol className="m-0 flex list-none items-start overflow-x-auto p-0 pb-1" aria-label="Trip journey">
      {shown.map((st, i) => {
        const isCancelStep = f.cancelled && i === shown.length - 1;
        const state = isCancelStep ? "cancel" : st.done ? "done" : i === current ? "current" : "next";
        const circle =
          state === "cancel" ? "bg-rose-500 text-white" :
          state === "done" ? "bg-emerald-400 text-[#0b2420]" :
          state === "current" ? "border-2 border-solid border-emerald-300 bg-emerald-300/10 text-emerald-200" :
          "border border-solid border-white/20 text-white/35";
        const nextDone = i < shown.length - 1 && (shown[i + 1].done || (f.cancelled && i + 1 === shown.length - 1));
        return (
          <li key={st.label} className="relative flex min-w-[92px] flex-1 flex-col items-center text-center">
            {i < shown.length - 1 ? (
              <span className={`absolute left-1/2 top-[13px] h-[2px] w-full ${nextDone ? (f.cancelled && i + 1 === shown.length - 1 ? "bg-rose-400/60" : "bg-emerald-400") : "bg-white/12"}`} aria-hidden />
            ) : null}
            <span className={`relative z-[1] inline-flex h-7 w-7 items-center justify-center rounded-full ${circle}`}>
              {state === "done" ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <st.Icon className="h-3.5 w-3.5" />}
              {state === "current" ? <span className="absolute inset-0 animate-ping rounded-full border border-solid border-emerald-300/50 motion-reduce:animate-none" aria-hidden /> : null}
            </span>
            <span className={`mt-1.5 text-[11.5px] font-medium ${state === "next" ? "text-white/40" : state === "cancel" ? "text-rose-300" : "text-white"}`}>{st.label}</span>
            <span className="text-[10.5px] tabular-nums text-white/40">{st.at ? stamp(st.at) : state === "current" ? "Next" : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------- Route line ---------------- */

export function RouteLine({ t, f, from, to }: { t: VisualTrip; f: Facts; from: { place: string; area: string }; to: { place: string; area: string } }) {
  const progress = f.droppedOff ? 100 : f.pickedUp ? 55 : 0;
  const now = Date.now();
  let label = "";
  let tone = "bg-neutral-100 text-neutral-700";
  if (f.cancelled) { label = "Trip cancelled"; tone = "bg-rose-50 text-rose-700"; }
  else if (f.droppedOff) {
    label = t.pickupTime && t.dropoffTime ? `Arrived, took ${span(new Date(t.dropoffTime).getTime() - new Date(t.pickupTime).getTime())}` : "Arrived";
    tone = "bg-emerald-50 text-emerald-700";
  } else if (f.pickedUp) { label = "On the road"; tone = "bg-emerald-50 text-emerald-700"; }
  else if (Number.isFinite(f.scheduledMs)) {
    const diff = f.scheduledMs - now;
    if (diff >= 0) { label = `Pickup in ${span(diff)}`; tone = diff < 30 * 60000 && !f.hasDriver ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-700"; }
    else { label = `Pickup was due ${span(diff)} ago`; tone = "bg-amber-50 text-amber-800"; }
  }

  return (
    <div className="px-4 pb-4 pt-3.5">
      <div className="mb-3 flex justify-center">
        <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${tone}`}>{label}</span>
      </div>
      <div className="flex items-center">
        <span className="h-3.5 w-3.5 flex-shrink-0 rounded-full bg-emerald-500 ring-4 ring-emerald-100" aria-hidden />
        <div className="relative mx-2 h-6 flex-1">
          <span className="absolute left-0 right-0 top-1/2 border-0 border-t-2 border-dashed border-neutral-300" aria-hidden />
          <span className="drv-seg absolute left-0 top-1/2 h-[2px] -translate-y-px rounded bg-[#02665e]" style={{ width: `${progress}%` }} aria-hidden />
          {!f.cancelled ? (
            <span className="absolute top-1/2 inline-flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-solid border-neutral-200 bg-white text-[#02665e] shadow-sm transition-[left] duration-700"
              style={{ left: `${Math.min(96, Math.max(4, progress))}%` }} aria-hidden>
              <Car className="h-3.5 w-3.5" />
            </span>
          ) : null}
        </div>
        <span className="h-3.5 w-3.5 flex-shrink-0 rounded-[3px] bg-orange-500 ring-4 ring-orange-100" aria-hidden />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <div className="min-w-0">
          <p className="m-0 text-[11.5px] font-medium text-neutral-500">Pickup</p>
          <p className="m-0 mt-0.5 truncate text-[14px] font-semibold text-neutral-900">{from.place || "Not recorded"}</p>
          {from.area ? <p className="m-0 truncate text-[12px] text-neutral-500">{from.area}</p> : null}
          <p className="m-0 mt-1 text-[12px] text-neutral-600">{t.pickupTime ? `Picked up ${stamp(t.pickupTime)}` : t.scheduledAt ? `Booked for ${stamp(t.scheduledAt)}` : ""}</p>
        </div>
        <div className="min-w-0 text-right">
          <p className="m-0 text-[11.5px] font-medium text-neutral-500">Drop-off</p>
          <p className="m-0 mt-0.5 truncate text-[14px] font-semibold text-neutral-900">{to.place || "Not recorded"}</p>
          {to.area ? <p className="m-0 truncate text-[12px] text-neutral-500">{to.area}</p> : null}
          <p className="m-0 mt-1 text-[12px] text-neutral-600">{t.dropoffTime ? `Dropped off ${stamp(t.dropoffTime)}` : ""}</p>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Trip health score ---------------- */

export function tripHealth(t: VisualTrip, f: Facts) {
  if (f.cancelled) return null;
  const now = Date.now();
  const diff = f.scheduledMs - now;
  const checks: Array<{ label: string; ok: boolean; part?: boolean; weight: number; hint: string }> = [
    { label: "Payment received", ok: f.paid, weight: 30, hint: f.paid ? "Paid in full" : "Not paid yet" },
    { label: "Driver in place", ok: f.hasDriver, weight: 30, hint: f.hasDriver ? titleCase(t.driver?.name ?? "") : "No driver yet" },
  ];
  if (f.completed) {
    const settled = f.payout === "PAID";
    const approved = f.payout === "APPROVED";
    checks.push({ label: "Driver paid out", ok: settled, part: approved, weight: 25, hint: settled ? "Paid" : approved ? "Approved, not sent" : "Waiting for approval" });
  } else {
    const onTime = f.pickedUp || (Number.isFinite(diff) && (diff > 30 * 60000 || (f.hasDriver && diff > 0)));
    checks.push({ label: "On time", ok: onTime, weight: 25, hint: f.pickedUp ? "Trip started" : !Number.isFinite(diff) ? "No pickup time" : diff >= 0 ? `Pickup in ${span(diff)}` : `${span(diff)} late` });
  }
  const smooth = f.s !== "PENDING_ADMIN_ASSIGNMENT" && f.removals === 0;
  checks.push({ label: "No escalation", ok: smooth, weight: 15, hint: f.s === "PENDING_ADMIN_ASSIGNMENT" ? "Needs admin takeover" : f.removals ? `Driver removed ${f.removals}x` : "Handled smoothly" });
  const score = Math.round(checks.reduce((n, c) => n + (c.ok ? c.weight : c.part ? c.weight / 2 : 0), 0));
  const grade = score >= 85 ? { l: "Healthy", ring: "#059669", text: "text-emerald-700" } : score >= 60 ? { l: "Watch", ring: "#d97706", text: "text-amber-700" } : { l: "At risk", ring: "#e11d48", text: "text-rose-700" };
  return { score, grade, checks };
}

export function TripHealth({ t, f }: { t: VisualTrip; f: Facts }) {
  const h = tripHealth(t, f);
  if (!h) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-4 py-6 text-center">
        <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><Ban className="h-5 w-5" /></span>
        <p className="m-0 text-[13px] font-semibold text-neutral-800">Trip cancelled</p>
        <p className="m-0 text-[12px] text-neutral-500">No health score for a cancelled trip.</p>
      </div>
    );
  }
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-center gap-3">
        <svg width="76" height="76" viewBox="0 0 76 76" className="flex-shrink-0" role="img" aria-label={`Trip health ${h.score} out of 100`}>
          <circle cx="38" cy="38" r={r} fill="none" stroke="#f0f0f0" strokeWidth="7" />
          <circle cx="38" cy="38" r={r} fill="none" stroke={h.grade.ring} strokeWidth="7" strokeLinecap="round"
            strokeDasharray={`${(h.score / 100) * c} ${c}`} transform="rotate(-90 38 38)" style={{ transition: "stroke-dasharray .7s cubic-bezier(.2,.8,.2,1)" }} />
          <text x="38" y="43" textAnchor="middle" fontSize="19" fontWeight="700" fill="#171717">{h.score}</text>
        </svg>
        <div className="min-w-0">
          <p className="m-0 text-[11.5px] text-neutral-500">Trip health</p>
          <p className={`m-0 text-[15px] font-semibold ${h.grade.text}`}>{h.grade.l}</p>
        </div>
      </div>
      <ul className="m-0 mt-3 list-none space-y-2 p-0">
        {h.checks.map((ck) => (
          <li key={ck.label} className="flex items-start gap-2 text-[12.5px]">
            <span className={`mt-px inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full ${ck.ok ? "bg-emerald-500 text-white" : ck.part ? "bg-amber-400 text-white" : "border border-solid border-neutral-300 bg-white"}`} aria-hidden>
              {ck.ok || ck.part ? <Check className="h-2.5 w-2.5" strokeWidth={3.5} /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-neutral-800">{ck.label}</span>
                <span className="text-[11px] tabular-nums text-neutral-400">{ck.weight}</span>
              </span>
              <span className="block truncate text-[11.5px] text-neutral-500">{ck.hint}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- Payout split ---------------- */

export function PayoutSplit({ gross, commission, net, pct, currency }: { gross: number; commission: number; net: number; pct: number; currency: string }) {
  const netPct = gross > 0 ? Math.max(0, Math.min(100, (net / gross) * 100)) : 0;
  const money = (n: number) => `${currency} ${Number.isFinite(n) ? n.toLocaleString() : 0}`;
  return (
    <div className="px-4 py-3.5">
      <div className="flex h-3 overflow-hidden rounded-full bg-neutral-200" role="img" aria-label={`${Math.round(netPct)}% to the driver`}>
        <span className="drv-seg h-full bg-[#02665e]" style={{ width: `${netPct}%` }} />
        <span className="h-full flex-1 bg-amber-300" />
      </div>
      <dl className="m-0 mt-3 grid grid-cols-3 gap-2 text-[12px]">
        <div>
          <dt className="flex items-center gap-1.5 text-neutral-500"><span className="h-2 w-2 rounded-full bg-[#02665e]" aria-hidden />To the driver</dt>
          <dd className="m-0 mt-0.5 text-[14px] font-semibold tabular-nums text-neutral-900">{money(net)}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-neutral-500"><span className="h-2 w-2 rounded-full bg-amber-300" aria-hidden />Commission {pct}%</dt>
          <dd className="m-0 mt-0.5 text-[14px] font-semibold tabular-nums text-neutral-900">{money(commission)}</dd>
        </div>
        <div className="text-right">
          <dt className="text-neutral-500">Fare</dt>
          <dd className="m-0 mt-0.5 text-[14px] font-semibold tabular-nums text-neutral-900">{money(gross)}</dd>
        </div>
      </dl>
    </div>
  );
}

/* ---------------- Full timeline ---------------- */

export function TripTimeline({ t, audits }: { t: VisualTrip; audits: VisualAudit[] }) {
  type Ev = { at: string; title: string; by: string; reason?: string | null; dot: string };
  const ev: Ev[] = [];
  if (t.createdAt) ev.push({ at: t.createdAt, title: "Trip requested", by: t.user?.name ? titleCase(t.user.name) : "Passenger", dot: "bg-neutral-400" });
  for (const a of audits) {
    if (!a.createdAt) continue;
    const k = String(a.kind ?? "").toUpperCase();
    const title = isCancel(a) ? "Trip cancelled" : isRemoval(a) ? "Driver removed" : k === "REASSIGN" ? "Moved to another driver" : k === "DRIVER_ACCEPT" ? "Driver took the trip" : "Driver assigned";
    const dot = isCancel(a) ? "bg-rose-500" : isRemoval(a) ? "bg-amber-400" : k === "DRIVER_ACCEPT" ? "bg-emerald-500" : "bg-sky-500";
    ev.push({ at: a.createdAt, title, by: a.actorName ? titleCase(a.actorName) : k === "DRIVER_ACCEPT" ? "Driver app" : "An admin", reason: a.reason, dot });
  }
  if (t.pickupTime) ev.push({ at: t.pickupTime, title: "Passenger picked up", by: t.driver?.name ? titleCase(t.driver.name) : "Driver", dot: "bg-emerald-500" });
  if (t.dropoffTime) ev.push({ at: t.dropoffTime, title: "Passenger dropped off", by: t.driver?.name ? titleCase(t.driver.name) : "Driver", dot: "bg-emerald-600" });
  if (t.payout?.approvedAt) ev.push({ at: t.payout.approvedAt, title: "Payout approved", by: "Finance", dot: "bg-sky-500" });
  if (t.payout?.paidAt) ev.push({ at: t.payout.paidAt, title: "Driver paid", by: "Finance", dot: "bg-[#02665e]" });
  ev.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  if (ev.length === 0) return <p className="m-0 px-4 py-5 text-[12.5px] text-neutral-500">Nothing recorded yet.</p>;
  return (
    <ol className="m-0 list-none px-4 py-3">
      {ev.map((e, i) => (
        <li key={`${e.at}-${i}`} className="relative pb-3.5 pl-6 last:pb-0">
          {i < ev.length - 1 ? <span className="absolute bottom-0 left-[4px] top-3 w-px bg-neutral-200" aria-hidden /> : null}
          <span className={`absolute left-0 top-[5px] h-[9px] w-[9px] rounded-full ring-2 ring-white ${e.dot}`} aria-hidden />
          <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="text-[13px] font-medium text-neutral-900">{e.title}</span>
            <span className="text-[11.5px] tabular-nums text-neutral-400">{stamp(e.at)} EAT</span>
          </p>
          <p className="m-0 text-[12px] text-neutral-500">{e.by}</p>
          {e.reason ? <p className="m-0 mt-1 rounded-md bg-neutral-50 px-2.5 py-1.5 text-[12.5px] text-neutral-700">{e.reason}</p> : null}
        </li>
      ))}
    </ol>
  );
}
