"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Ban, CheckCircle2, ChevronDown, ShieldAlert, ShieldCheck, Star, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { DriverPanel } from "./DriversHeader";

export type BehaviourSignal = { key: string; label: string; weight: number; score: number | null; value: string; detail: string };
export type BehaviourEvent = { at: string; kind: "cancel" | "low_rating" | "reminder" | "revoke" | "restore"; title: string; detail: string | null };
export type Behaviour = {
  windowDays: number;
  score: number | null;
  grade: string;
  tone: "good" | "warn" | "bad" | "neutral";
  signals: BehaviourSignal[];
  events: BehaviourEvent[];
};

const TONE = {
  good: { ring: "#059669", text: "text-emerald-700", chip: "bg-emerald-50 text-emerald-700" },
  warn: { ring: "#d97706", text: "text-amber-700", chip: "bg-amber-50 text-amber-800" },
  bad: { ring: "#e11d48", text: "text-rose-700", chip: "bg-rose-50 text-rose-700" },
  neutral: { ring: "#a3a3a3", text: "text-neutral-500", chip: "bg-neutral-100 text-neutral-600" },
};

const barTone = (s: number | null) => (s === null ? "bg-neutral-200" : s >= 85 ? "bg-emerald-500" : s >= 70 ? "bg-[#02665e]" : s >= 50 ? "bg-amber-400" : "bg-rose-500");

const EVENT = {
  cancel: { Icon: XCircle, tone: "bg-orange-50 text-orange-600" },
  low_rating: { Icon: Star, tone: "bg-amber-50 text-amber-700" },
  reminder: { Icon: ShieldAlert, tone: "bg-rose-50 text-rose-600" },
  revoke: { Icon: Ban, tone: "bg-rose-50 text-rose-700" },
  restore: { Icon: ShieldCheck, tone: "bg-emerald-50 text-emerald-700" },
};

const when = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });

export default function DriverBehaviourPanel({ driverId, onLoaded }: { driverId: number; onLoaded?: (b: Behaviour | null) => void }) {
  const [data, setData] = useState<Behaviour | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const r = await apiClient.get<Behaviour>(`/api/admin/drivers/insights/${driverId}/behaviour`);
      setData(r.data);
      onLoaded?.(r.data);
    } catch {
      setFailed(true);
      onLoaded?.(null);
    } finally {
      setLoading(false);
    }
  }, [driverId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const tone = TONE[data?.tone ?? "neutral"];
  const score = data?.score ?? null;
  const R = 34;
  const C = 2 * Math.PI * R;
  const events = data?.events ?? [];
  const shown = all ? events : events.slice(0, 5);

  return (
    <DriverPanel title="Behaviour" meta={data ? `last ${data.windowDays} days` : ""}>
      {failed ? (
        <div className="flex items-center gap-3 px-4 py-5 text-[13px] text-rose-800">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden />
          <span className="flex-1">The behaviour score did not load.</span>
          <button type="button" onClick={() => void load()} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-rose-800 underline [font-family:inherit]">Retry</button>
        </div>
      ) : (
        <>
          <div className="grid gap-px bg-neutral-200 md:grid-cols-[200px_minmax(0,1fr)]">
            {/* Score */}
            <div className="flex flex-col items-center justify-center gap-2 bg-white px-4 py-5">
              <div className="relative h-[92px] w-[92px]">
                <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden>
                  <circle cx="40" cy="40" r={R} fill="none" stroke="#f0f0f0" strokeWidth="7" />
                  {score !== null ? (
                    <circle cx="40" cy="40" r={R} fill="none" stroke={tone.ring} strokeWidth="7" strokeLinecap="round"
                      strokeDasharray={C} strokeDashoffset={C * (1 - score / 100)} style={{ transition: "stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)" }} />
                  ) : null}
                </svg>
                <span className="absolute inset-0 flex flex-col items-center justify-center">
                  {loading ? (
                    <span className="h-6 w-10 animate-pulse rounded bg-neutral-100" />
                  ) : (
                    <>
                      <span className={`text-[26px] font-bold leading-none tabular-nums ${score === null ? "text-neutral-400" : "text-neutral-900"}`}>{score ?? "-"}</span>
                      <span className="mt-0.5 text-[10.5px] text-neutral-400">of 100</span>
                    </>
                  )}
                </span>
              </div>
              {data ? <span className={`rounded px-2 py-0.5 text-[12px] font-semibold ${tone.chip}`}>{data.grade}</span> : null}
              {data && score === null ? <span className="text-center text-[11.5px] text-neutral-500">Scored once the driver has trips, ratings or offers.</span> : null}
            </div>

            {/* Signals */}
            <ul className="m-0 list-none divide-y divide-neutral-100 bg-white p-0">
              {(data?.signals ?? Array.from({ length: 4 }, (_, i) => ({ key: String(i), label: "", weight: 0, score: null, value: "", detail: "" }))).map((s) => (
                <li key={s.key} className="px-4 py-2.5">
                  <div className="flex items-baseline gap-2">
                    <span className="flex-1 truncate text-[13px] font-medium text-neutral-900">{s.label || <span className="inline-block h-3 w-28 animate-pulse rounded bg-neutral-100" />}</span>
                    <span className="text-[12px] tabular-nums text-neutral-600">{s.value}</span>
                    <span className={`w-9 text-right text-[13px] font-semibold tabular-nums ${s.score === null ? "text-neutral-400" : "text-neutral-900"}`}>{s.label ? (s.score ?? "-") : ""}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-neutral-100">
                    <span className={`drv-seg block h-full rounded-full ${barTone(s.score)}`} style={{ width: `${s.score ?? 0}%` }} />
                  </div>
                  {s.detail ? <p className="m-0 mt-1 text-[11.5px] text-neutral-500">{s.detail} <span className="text-neutral-400">Weight {s.weight}%.</span></p> : null}
                </li>
              ))}
            </ul>
          </div>

          {/* What happened */}
          <div className="border-0 border-t border-solid border-neutral-200">
            <p className="m-0 px-4 pb-1 pt-3 text-[11.5px] font-semibold text-neutral-500">What happened</p>
            {loading && !data ? (
              <p className="m-0 px-4 pb-4 text-[13px] text-neutral-400">Loading</p>
            ) : events.length === 0 ? (
              <p className="m-0 flex items-center gap-2 px-4 pb-4 text-[13px] text-neutral-600">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden /> Nothing to flag: no cancellations, poor ratings or notices in this period.
              </p>
            ) : (
              <>
                <ul className="m-0 list-none p-0 pb-1">
                  {shown.map((e, i) => {
                    const ev = EVENT[e.kind] ?? EVENT.reminder;
                    return (
                      <li key={`${e.at}-${i}`} className="flex items-start gap-3 px-4 py-2">
                        <span className={`mt-0.5 inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md ${ev.tone}`} aria-hidden><ev.Icon className="h-3.5 w-3.5" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-2">
                            <span className="flex-1 truncate text-[13px] font-medium text-neutral-900">{e.title}</span>
                            <span className="flex-shrink-0 text-[11.5px] text-neutral-400">{when(e.at)}</span>
                          </span>
                          {e.detail ? <span className="block text-[12px] leading-snug text-neutral-600">{e.detail}</span> : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {events.length > 5 ? (
                  <button type="button" onClick={() => setAll((v) => !v)} className="flex w-full cursor-pointer items-center justify-center gap-1 border-0 border-t border-solid border-neutral-100 bg-transparent py-2 text-[12.5px] font-semibold text-[#02665e] [font-family:inherit] hover:bg-neutral-50">
                    {all ? "Show less" : `Show all ${events.length}`} <ChevronDown className={`h-3.5 w-3.5 transition-transform ${all ? "rotate-180" : ""}`} aria-hidden />
                  </button>
                ) : null}
              </>
            )}
            <p className="m-0 border-0 border-t border-solid border-neutral-100 px-4 py-2 text-[11px] text-neutral-400">
              Punctuality is not scored yet: trips do not record when the driver reached the pickup.
            </p>
          </div>
        </>
      )}
    </DriverPanel>
  );
}
