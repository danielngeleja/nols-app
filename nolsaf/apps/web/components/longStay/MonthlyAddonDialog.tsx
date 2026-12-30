"use client";

/**
 * "Also rent monthly" on a live nightly listing (docs/LONG_STAY_RENTALS.md
 * section 16). One calendar: a confirmed lease holds its room on the nightly
 * calendar, and nightly bookings shape when a lease can start. The nightly
 * listing stays on sale the whole time; NoLSAF reviews only the monthly part.
 *
 * Layout: set-up on the left, a live preview of what tenants see on the right,
 * one main action in the footer. The listing is addressed by its public key.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, CalendarRange, Check, CigaretteOff, FileText, Home, Info, Loader2, Lock, Undo2, Minus, Moon, MoonStar, Pencil, Plus, Power, Send, ShieldAlert, Sparkles, Tag, Users, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { isLongStaySuppliedFurnishing } from "@/lib/listingInventory";
import LeasePreviewDialog from "@/components/longStay/LeasePreviewDialog";
import {
  EMPTY_LONG_STAY_TERMS,
  LongStayTermsDialog,
  readWholeTzs,
  longStayTermsComplete,
  longStayTermsForServer,
  longStayTermsFromServer,
  type LongStayTermsDraft,
} from "@/app/(owner)/owner/properties/add/_components/LongStayTermsCard";
import "@/styles/add-property.css";

type Status = "DRAFT" | "PENDING" | "APPROVED" | "PAUSED" | "REJECTED";
type Addon = {
  status: Status;
  note: string | null;
  roomCode: string | null;
  maxLeases: number;
  turnoverDays: number;
  monthlyPriority: boolean;
  terms: any;
  bookingsOpen: boolean;
  /** Every unit type let by the month; null = the whole place. */
  rooms?: Array<{ roomCode: string; maxLeases: number; monthlyRent: number | null }> | null;
};
type Extra = { roomCode: string | null; items: string[] };
type RoomOption = { inherited?: string[]; supplied?: string[]; code: string; label: string; rooms: number };
/** One unit type's monthly line, as the owner edits it. rent "" = the main rent. */
type Line = { on: boolean; max: number; rent: string };

function linesFrom(rooms: RoomOption[], addon: Addon | null): Record<string, Line> {
  const saved = addon?.rooms ?? (addon?.roomCode ? [{ roomCode: addon.roomCode, maxLeases: addon.maxLeases, monthlyRent: null }] : null);
  return Object.fromEntries(rooms.map((r) => {
    const s = saved?.find((x) => x.roomCode === r.code);
    // Sold on demand: a new add-on offers every unit of every type; the owner switches off or lowers what they keep nightly.
    return [r.code, s ? { on: true, max: Math.min(r.rooms, s.maxLeases), rent: s.monthlyRent ? String(s.monthlyRent) : "" } : { on: !addon, max: r.rooms, rent: "" }];
  }));
}

const grouped = (v: string) => (v ? Number(v).toLocaleString("en-US") : "");
type Payload = { amenityGroups?: Record<string, string[]>; eligibility: string | null; rooms: RoomOption[]; addon: Addon | null; houseRules?: unknown };

/** The add-on's own living rules: the nightly listing's house rules are for nightly guests. */
type LivingRules = { smokingPolicy: string; overnightGuests: string; overnightNights: number; quietFrom: string; quietTo: string; other: string };
const NO_RULES: LivingRules = { smokingPolicy: "", overnightGuests: "", overnightNights: 7, quietFrom: "", quietTo: "", other: "" };
const RULE_TIMES = ["18:00", "19:00", "20:00", "21:00", "22:00", "23:00", "00:00", "05:00", "06:00", "07:00", "08:00"];

function rulesFromServer(r: any): LivingRules {
  if (!r || typeof r !== "object") return NO_RULES;
  const [from = "", to = ""] = String(r.quietHours || "").split(" to ");
  return {
    smokingPolicy: ["outside", "none", "allowed"].includes(r.smokingPolicy) ? r.smokingPolicy : "",
    overnightGuests: ["allowed", "limited", "none"].includes(r.overnightGuests) ? r.overnightGuests : "",
    overnightNights: Number(r.overnightNights) || 7,
    quietFrom: from.trim(),
    quietTo: to.trim(),
    other: String(r.other || ""),
  };
}

/** As the API stores them (inside the terms' residencyRules) and the lease reads them. */
function rulesForServer(r: LivingRules) {
  return {
    smokingPolicy: r.smokingPolicy || null,
    overnightGuests: r.overnightGuests || null,
    overnightNights: r.overnightGuests === "limited" ? r.overnightNights : null,
    quietHours: r.quietFrom && r.quietTo ? `${r.quietFrom} to ${r.quietTo}` : null,
    other: r.other.trim() || null,
  };
}

/** The terms as saved: the living rules ride inside residencyRules. */
function termsPayload(t: LongStayTermsDraft, r: LivingRules, extras: Extra[] = []) {
  const base: any = longStayTermsForServer(t);
  return { ...base, residencyRules: { ...(base.residencyRules ?? {}), ...rulesForServer(r), ...(extras.length ? { monthlyAmenities: extras } : {}) } };
}

const TURNOVER = [0, 1, 2, 3, 5, 7];
const WHOLE = "__whole__";
const FURNISHED: Record<string, string> = { FURNISHED: "Furnished", SEMI: "Semi-furnished", UNFURNISHED: "Unfurnished" };

function money(value: number, currency: string) {
  return `${currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}

export default function MonthlyAddonDialog({ propertyKey, propertyTitle, onClose }: { propertyKey: string; propertyTitle: string; onClose: () => void }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState("");
  const [terms, setTerms] = useState<LongStayTermsDraft>(EMPTY_LONG_STAY_TERMS);
  const [rules, setRules] = useState<LivingRules>(NO_RULES);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [turnover, setTurnover] = useState(2);
  const [priority, setPriority] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "submit" | "off" | "withdraw">("");
  const [leaseOpen, setLeaseOpen] = useState(false);
  const [readLeaseKey, setReadLeaseKey] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const adopt = useCallback((payload: Payload) => {
    setData(payload);
    const a = payload.addon;
    setTerms(longStayTermsFromServer(a?.terms) ?? EMPTY_LONG_STAY_TERMS);
    setRules(rulesFromServer(a?.terms?.residencyRules));
    setExtras(a?.terms?.residencyRules?.monthlyAmenities ?? []);
    setLines(linesFrom(payload.rooms, a));
    setTurnover(a?.turnoverDays ?? 2);
    setPriority(Boolean(a?.monthlyPriority));
  }, []);

  const base = `/api/owner/long-stay/addon/${encodeURIComponent(propertyKey)}`;

  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<Payload>(base, { signal: controller.signal })
      .then(({ data: payload }) => { if (!controller.signal.aborted) adopt(payload); })
      .catch((e) => { if (!controller.signal.aborted) setLoadError(e?.response?.data?.error || "Could not load monthly renting for this listing."); });
    return () => controller.abort();
  }, [base, adopt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !termsOpen && !leaseOpen && !busy) onClose(); };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [termsOpen, leaseOpen, busy, onClose]);

  const addon = data?.addon ?? null;
  const rooms = data?.rooms ?? [];
  const wholeAllowed = rooms.length === 0 || (rooms.length === 1 && rooms[0].rooms <= 1);
  const roomChoices = wholeAllowed ? [] : rooms;
  const rent = Number(terms.monthlyRent) || 0;
  // The unit types let by the month, in listing order, as the API takes them.
  const picked = roomChoices
    .filter((r) => lines[r.code]?.on)
    .map((r) => ({ roomCode: r.code, label: r.label, rooms: r.rooms, maxLeases: Math.min(r.rooms, lines[r.code].max), monthlyRent: Number(lines[r.code].rent) || null }));
  const totalUnits = roomChoices.reduce((sum, room) => sum + room.rooms, 0);
  const monthlyUnits = picked.reduce((sum, room) => sum + room.maxLeases, 0);
  const roomsBody = wholeAllowed ? null : picked.map(({ roomCode, maxLeases, monthlyRent }) => ({ roomCode, maxLeases, monthlyRent }));
  const first = picked[0] ?? null;
  // The same fixed deposit applies to every room type. Check it against the
  // cheapest selected rent, including that type's own rent override.
  const lowestSelectedRent = picked.length
    ? Math.min(...picked.map((room) => room.monthlyRent || rent))
    : rent;
  const termsComplete = longStayTermsComplete({ ...terms, monthlyRent: lowestSelectedRent });
  const rulesComplete = Boolean(rules.smokingPolicy && rules.overnightGuests);
  const roomsComplete = wholeAllowed || picked.length > 0;
  // Ready to send: the terms, the living rules a tenant signs, and at least one type.
  const complete = termsComplete && rulesComplete && roomsComplete;
  const setLine = (code: string, patch: Partial<Line>) => setLines((all) => ({ ...all, [code]: { ...all[code], ...patch } }));

  // What changed since the saved add-on: review fields vs owner-only settings.
  const savedTerms = useMemo(() => JSON.stringify(termsPayload(longStayTermsFromServer(addon?.terms) ?? EMPTY_LONG_STAY_TERMS, rulesFromServer(addon?.terms?.residencyRules), addon?.terms?.residencyRules?.monthlyAmenities)), [addon]);
  const savedRooms = useMemo(() => {
    if (!data || wholeAllowed) return "null";
    const saved = linesFrom(data.rooms, addon);
    return JSON.stringify(data.rooms.filter((r) => saved[r.code]?.on).map((r) => ({ roomCode: r.code, maxLeases: saved[r.code].max, monthlyRent: Number(saved[r.code].rent) || null })));
  }, [data, addon, wholeAllowed]);
  const targets = wholeAllowed ? [{ code: null, label: "Whole home", inherited: rooms[0]?.inherited }]
    : roomChoices.filter(room => lines[room.code]?.on);
  const activeExtras = extras.filter(entry => targets.some(target => target.code === entry.roomCode));
  const monthlyTerms = termsPayload(terms, rules, activeExtras);
  // What the previewed tenant receives: the layout's own beds and items, plus the ones added for monthly tenants.
  const previewed = first ? rooms.find(room => room.code === first.roomCode) : rooms[0];
  const leaseSupplied = terms.furnished === "UNFURNISHED" ? [] : Array.from(new Set([
    ...(previewed?.supplied ?? []),
    ...activeExtras.filter(entry => entry.roomCode === (first?.roomCode ?? null)).flatMap(entry => entry.items.filter(isLongStaySuppliedFurnishing)),
  ]));
  function toggleExtra(roomCode: string | null, item: string) {
    setExtras(previous => {
      const items = previous.find(entry => entry.roomCode === roomCode)?.items ?? [];
      const next = items.includes(item) ? items.filter(value => value !== item) : [...items, item];
      return [...previous.filter(entry => entry.roomCode !== roomCode), ...(next.length ? [{ roomCode, items: next }] : [])];
    });
  }
  const reviewDirty = !addon || savedTerms !== JSON.stringify(monthlyTerms) || savedRooms !== JSON.stringify(roomsBody);
  const settingsDirty = Boolean(addon) && (addon!.turnoverDays !== turnover || addon!.monthlyPriority !== priority);
  const dirty = reviewDirty || settingsDirty;
  const live = addon?.status === "APPROVED" || addon?.status === "PAUSED";
  const canSend = !addon || addon.status === "DRAFT" || addon.status === "REJECTED";
  // With NoLSAF: locked, so NoLSAF approves exactly what was sent.
  const locked = addon?.status === "PENDING";

  // The owner reads the lease these terms make before sending them; reading again after any change.
  const leaseKey = JSON.stringify([monthlyTerms, roomsBody]);
  const leaseRead = readLeaseKey === leaseKey;
  const needsLease = complete && !leaseRead && (canSend || reviewDirty);

  const body = () => ({ terms: monthlyTerms, ...(roomsBody ? { rooms: roomsBody } : { roomCode: null, maxLeases: 1 }), turnoverDays: turnover, monthlyPriority: priority });

  const run = async (kind: "save" | "submit" | "off" | "withdraw", work: () => Promise<string>) => {
    setBusy(kind);
    setError("");
    setNotice("");
    try {
      setNotice(await work());
    } catch (e: any) {
      setError(e?.response?.data?.error || "That did not work. Try again.");
    } finally {
      setBusy("");
    }
  };

  const reload = async () => {
    const { data: payload } = await apiClient.get<Payload>(base);
    adopt(payload);
  };

  /** Saves what changed: settings alone need no review. */
  const save = () => run("save", async () => {
    if (addon && !reviewDirty && settingsDirty) {
      await apiClient.patch(`${base}/settings`, { turnoverDays: turnover, monthlyPriority: priority });
      await reload();
      return "Saved.";
    }
    await apiClient.put(base, body());
    await reload();
    return live ? "Saved. NoLSAF reviews the new terms before new tenants reserve. Running leases keep theirs." : "Saved as a draft.";
  });

  /** Draft or sent back: save anything changed, then send for review. */
  const send = () => run("submit", async () => {
    if (dirty || !addon) await apiClient.put(base, body());
    await apiClient.post(`${base}/submit`);
    await reload();
    return "Sent to NoLSAF. You will be told when it is reviewed.";
  });

  const withdraw = () => run("withdraw", async () => {
    await apiClient.post(`${base}/withdraw`);
    await reload();
    return "Taken back from review. Edit it, then send it again.";
  });

  const turnOff = () => run("off", async () => {
    const { data: result } = await apiClient.delete(base);
    setConfirmOff(false);
    await reload();
    const closed = Number(result?.reservationsClosed || 0);
    return `Monthly renting is off.${closed ? ` ${closed} open reservation${closed === 1 ? " was" : "s were"} closed and the tenant${closed === 1 ? " was" : "s were"} told.` : ""}`;
  });

  if (typeof document === "undefined") return null;
  const blocked = Boolean(data?.eligibility) && !addon;
  const stage = !addon || addon.status === "DRAFT" || addon.status === "REJECTED" ? 0 : addon.status === "PENDING" ? 1 : 2;
  const stages = ["Set up", "NoLSAF review", addon?.status === "PAUSED" ? "Paused" : "On sale"];
  const placeLabel = wholeAllowed ? "The whole place" : picked.length === 1 ? first!.label : picked.length ? "the monthly units" : "One room";

  return createPortal(
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] sm:p-3 lg:p-5" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy && !termsOpen && !leaseOpen) onClose(); }}>
      <div id="monthly-addon" role="dialog" aria-modal="true" aria-labelledby="monthly-addon-title" className="relative flex max-h-full w-full max-w-[1280px] flex-col overflow-hidden bg-white sm:rounded-md shadow-2xl">
        <style>{`#monthly-addon, #monthly-addon * { box-sizing: border-box; } #monthly-addon button { font-family: inherit; }`}</style>

        {/* Header: the listing, and where the add-on stands as a connected flow */}
        <header className="relative grid shrink-0 items-center gap-3 bg-[#012a26] px-4 py-3 text-white sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(26rem,44%)] lg:gap-8 lg:py-4 lg:pr-20">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[12px] font-semibold text-[#9fd8cc]">Also rent monthly</p>
              <h2 id="monthly-addon-title" className="m-0 mt-0.5 truncate text-[20px] font-bold leading-tight">{propertyTitle}</h2>
            </div>
            <button type="button" onClick={onClose} disabled={Boolean(busy)} aria-label="Close" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded border-0 bg-white/10 lg:absolute lg:right-6 lg:top-1/2 lg:-translate-y-1/2 text-white/80 hover:bg-white/20 hover:text-white"><X className="h-4 w-4" /></button>
          </div>
          {!blocked && data ? (
            <ol className="m-0 flex list-none items-center gap-1 p-0 sm:gap-2" aria-label="Progress">
              {stages.map((label, i) => {
                const done = i < stage;
                const now = i === stage;
                return (
                  <li key={label} aria-current={now ? "step" : undefined} className="flex min-w-0 grow items-center gap-1 last:grow-0 sm:gap-2">
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${done ? "bg-[#5eead4] text-[#012a26]" : now ? "bg-white text-[#012a26]" : "bg-white/10 text-white/50"}`}>
                      {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
                    </span>
                    <span className={`text-[11px] font-semibold sm:text-[12.5px] ${now ? "text-white" : done ? "text-[#9fd8cc]" : "text-white/45"}`}>{label}</span>
                    {i < stages.length - 1 ? <span className={`h-px min-w-1 flex-1 ${done ? "bg-[#5eead4]" : "bg-white/15"}`} aria-hidden /> : null}
                  </li>
                );
              })}
            </ol>
          ) : null}
        </header>

        {loadError ? (
          <p role="alert" className="m-0 px-6 py-10 text-sm text-red-700">{loadError}</p>
        ) : !data ? (
          <p role="status" className="m-0 flex min-h-48 items-center justify-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading</p>
        ) : blocked ? (
          <div className="px-6 py-10 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-amber-50 text-amber-700"><ShieldAlert className="h-6 w-6" aria-hidden /></span>
            <p className="m-0 mx-auto mt-3 max-w-sm text-[14px] font-semibold text-slate-800">{data.eligibility}</p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_clamp(18rem,32%,25rem)] md:overflow-hidden">
            {/* ── Set-up ── */}
            <div className="min-h-0 min-w-0 space-y-5 px-4 py-4 sm:px-6 md:overflow-y-auto lg:px-7 lg:py-5">
              {addon?.status === "REJECTED" && addon.note ? (
                <p className="m-0 rounded bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800"><b>Sent back:</b> {addon.note}</p>
              ) : addon?.status === "PAUSED" && addon.note ? (
                <p className="m-0 rounded bg-slate-100 px-3.5 py-2.5 text-[13px] text-slate-700"><b>Paused by NoLSAF:</b> {addon.note}</p>
              ) : null}

              {locked ? (
                <div className="flex items-center gap-3 rounded bg-amber-50 px-3.5 py-3 ring-1 ring-amber-200">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded bg-amber-100 text-amber-800"><Lock className="h-4 w-4" aria-hidden /></span>
                  <p className="m-0 min-w-0 flex-1 text-[13px] leading-5 text-amber-900"><b>With NoLSAF for review.</b> Locked so NoLSAF approves exactly what you sent.</p>
                  <button type="button" disabled={Boolean(busy)} onClick={withdraw} className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-solid border-amber-300 bg-white px-3 text-[13px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50">
                    {busy === "withdraw" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Undo2 className="h-4 w-4" aria-hidden />}Withdraw to edit
                  </button>
                </div>
              ) : null}

              <fieldset disabled={locked} className={`m-0 min-w-0 space-y-5 border-0 p-0 ${locked ? "pointer-events-none select-none opacity-60" : ""}`}>
              {/* Rent */}
              <section>
                <Label>Base rent &amp; lease terms</Label>
                <button type="button" onClick={() => setTermsOpen(true)}
                  className={`group flex w-full cursor-pointer items-center gap-3 rounded border border-solid px-3.5 py-3 text-left transition ${rent > 0 ? "border-slate-200 bg-white hover:border-[#02665e]/50" : "border-[#02665e]/40 bg-[#02665e]/[0.04] hover:bg-[#02665e]/[0.08]"}`}>
                  {rent > 0 ? (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[21px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">{money(rent, terms.currency)}</span>
                        <span className="mt-1.5 flex flex-wrap gap-1.5">
                          <Chip>{terms.minTermMonths}{terms.maxTermMonths ? `-${terms.maxTermMonths}` : "+"} months</Chip>
                          <Chip>{terms.upfrontMonths} {terms.upfrontMonths === 1 ? "month" : "months"} up front</Chip>
                          {terms.securityDepositMonths != null ? <Chip>{terms.securityDepositCustom ? `TZS ${Number(terms.securityDepositAmount).toLocaleString("en-US")} deposit` : terms.securityDepositMonths === 0.5 ? "½ month deposit" : terms.securityDepositMonths ? `${terms.securityDepositMonths} mo deposit` : "No deposit"}</Chip> : null}
                          {terms.currency !== "TZS" ? <Chip warn>Set new rent in TZS</Chip> : !termsComplete ? <Chip warn>Terms unfinished</Chip> : null}
                        </span>
                      </span>
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded bg-slate-100 text-slate-600 group-hover:bg-[#02665e] group-hover:text-white"><Pencil className="h-4 w-4" aria-hidden /></span>
                    </>
                  ) : (
                    <>
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded bg-[#02665e] text-white"><Plus className="h-5 w-5" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-bold text-slate-900">Set monthly rent in TZS</span>
                        <span className="block text-[12.5px] text-slate-500">Rent, lease length, deposit, bills</span>
                      </span>
                      <ArrowRight className="h-5 w-5 text-[#02665e]" aria-hidden />
                    </>
                  )}
                </button>
              </section>

              {/* What is let */}
              <section>
                <Label>Monthly units</Label>
                {roomChoices.length ? (
                  <div className="overflow-hidden rounded border border-solid border-slate-200">
                    <div className="bg-[#f2f8f6] px-3.5 py-2.5">
                      <div role="status" className="flex flex-wrap justify-between gap-x-3 text-xs font-semibold tabular-nums">
                        <span className="text-[#02665e]">{monthlyUnits} of {totalUnits} eligible for monthly stays</span>
                        <span className="text-slate-600">{totalUnits - monthlyUnits} nightly only</span>
                      </div>
                      <div aria-hidden className="mt-2 h-1 bg-slate-200">
                        <div className="h-full bg-[#078477] transition-[width]" style={{ width: totalUnits ? (100 * monthlyUnits / totalUnits) + "%" : "0%" }} />
                      </div>
                    </div>
                    {roomChoices.map((r) => {
                      const l = lines[r.code] ?? { on: false, max: r.rooms, rent: "" };
                      const max = Math.min(r.rooms, Math.max(1, l.max));
                      return (
                        <div key={r.code} className="border-0 border-t border-solid border-slate-200 bg-white">
                          <div className="flex items-center gap-3 px-3.5 py-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="m-0 break-words text-[14px] font-semibold text-slate-900">{r.label}</p>
                              <p className="m-0 mt-0.5 text-xs tabular-nums text-slate-600">
                                {r.rooms} {r.rooms === 1 ? "unit" : "units"} · {l.on ? max + " monthly · " + (r.rooms - max) : r.rooms} nightly only
                              </p>
                            </div>
                            <button type="button" role="switch" aria-checked={l.on} aria-label={`Let ${r.label} by the month`} onClick={() => setLine(r.code, { on: !l.on, max: l.on ? l.max : r.rooms })}
                              className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border-0 p-0 transition ${l.on ? "bg-[#02665e]" : "bg-slate-300"}`}>
                              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${l.on ? "left-[22px]" : "left-0.5"}`} />
                            </button>
                          </div>

                          {l.on ? (
                            <div className="grid gap-3 px-3.5 pb-3.5 sm:grid-cols-[minmax(8rem,1fr)_minmax(0,2fr)]">
                              <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                                Monthly limit
                                <select aria-label={r.label + " monthly limit"} disabled={r.rooms === 1} value={max}
                                  onChange={(event) => setLine(r.code, { max: Number(event.target.value) })}
                                  className="h-9 w-full rounded border border-solid border-slate-300 bg-white px-2 text-[13px] font-semibold text-slate-900 focus:border-[#02665e] [font-family:inherit]">
                                  {Array.from({ length: r.rooms }, (_, i) => <option key={i} value={i + 1}>{i + 1} of {r.rooms}</option>)}
                                </select>
                              </label>
                              <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-slate-600">
                                <span>Monthly rent per unit {rent > 0 && !l.rent && <span className="text-[#02665e]">· Base rent</span>}</span>
                                <span className="flex h-9 items-center gap-2 rounded border border-solid border-slate-300 bg-white px-2.5 focus-within:border-[#02665e]">
                                <Tag className={`h-4 w-4 shrink-0 ${l.rent ? "text-[#02665e]" : "text-slate-400"}`} aria-hidden />
                                <span className="text-[12.5px] font-semibold text-slate-500">{terms.currency}</span>
                                <input inputMode="numeric" aria-label={`${r.label} monthly rent`} value={grouped(l.rent)} disabled={terms.currency !== "TZS"} onChange={(e) => readWholeTzs(e, (v) => setLine(r.code, { rent: String(v) }))}
                                  placeholder={rent > 0 ? grouped(String(rent)) : "Rent"}
                                  className="h-full min-w-0 flex-1 border-0 bg-transparent text-[15px] font-bold tabular-nums text-slate-900 outline-none placeholder:font-semibold placeholder:text-slate-600 [font-family:inherit]" />
                                </span>
                              </label>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    {!roomsComplete ? <p className="m-0 px-3.5 pb-3 text-[12px] font-semibold text-amber-700">Switch on at least one unit type</p> : null}
                  </div>
                ) : (
                  <div className="flex items-center gap-3 rounded border border-solid border-[#02665e] bg-[#02665e]/[0.05] px-3.5 py-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded bg-[#02665e] text-white"><Home className="h-5 w-5" aria-hidden /></span>
                    <span className="text-[14px] font-semibold text-[#02665e]">The whole place, one tenant at a time</span>
                  </div>
                )}
              </section>

              {data.amenityGroups && targets.length > 0 && (
                <section>
                  <Label aside="Optional">Monthly amenities</Label>
                  <p className="m-0 mb-2 text-xs leading-5 text-slate-600">Existing amenities carry over. Add only what tenants can use throughout the lease. NoLSAF reviews additions. Bills are set separately.</p>
                  <div className="space-y-2">
                    {targets.map(target => {
                      const selected = extras.find(entry => entry.roomCode === target.code)?.items ?? [];
                      const inherited = target.inherited ?? [];
                      return (
                        <details key={target.code ?? WHOLE} className="rounded border border-solid border-slate-200 bg-white">
                          <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-slate-900">
                            {target.label} <span className="ml-1 text-xs font-medium text-[#02665e]">{selected.length ? selected.length + " added" : "Add amenities"}</span>
                          </summary>
                          <div className="space-y-3 px-3 pb-3">
                            {inherited.length > 0 && <p className="m-0 rounded bg-slate-50 p-2 text-xs leading-5 text-slate-600"><strong>Already listed</strong> · {inherited.join(" · ")}</p>}
                            {Object.entries(data.amenityGroups ?? {}).map(([title, choices]) => {
                              const options = choices.filter(item => selected.includes(item) || !inherited.some(existing => existing.trim().toLowerCase() === item.toLowerCase()));
                              return options.length > 0 && (
                                <fieldset key={title} className="m-0 min-w-0 border-0 p-0">
                                  <legend className="mb-1.5 p-0 text-xs font-semibold text-slate-700">{title}</legend>
                                  <div className="flex flex-wrap gap-1.5">
                                    {options.map(item => {
                                      const checked = selected.includes(item);
                                      const Icon = checked ? Check : Plus;
                                      return <button key={item} type="button" aria-pressed={checked} onClick={() => toggleExtra(target.code, item)}
                                        className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded border border-solid border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 aria-pressed:border-[#02665e] aria-pressed:bg-[#e6f7f2] aria-pressed:text-[#02564f]">
                                        <Icon className="size-3.5" aria-hidden />{item}
                                      </button>;
                                    })}
                                  </div>
                                </fieldset>
                              );
                            })}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Living rules: a tenant lives here, so the lease says them. Not the nightly guests' rules. */}
              <section>
                <Label aside={rulesComplete ? "In the lease" : "Needed to send"}>Living rules</Label>
                <div className="overflow-hidden rounded border border-solid border-slate-200 bg-white">
                  {([
                    { key: "smokingPolicy", label: "Smoking", Icon: CigaretteOff, options: [["outside", "Outside only"], ["none", "Not at all"], ["allowed", "Allowed"]] },
                    { key: "overnightGuests", label: "Overnight visitors", Icon: Users, options: [["allowed", "Welcome"], ["limited", "Some nights"], ["none", "Not allowed"]] },
                  ] as const).map((row, i) => {
                    const value = rules[row.key];
                    return (
                      <div key={row.key} className={`px-3.5 py-3 ${i ? "border-0 border-t border-solid border-slate-100" : ""}`}>
                        <div className="mb-2 flex items-center gap-2">
                          <row.Icon className={`h-4 w-4 ${value ? "text-[#02665e]" : "text-slate-400"}`} aria-hidden />
                          <span className="text-[13px] font-semibold text-slate-800">{row.label}</span>
                          <span className="text-[13px] font-bold text-red-600" aria-label="required">*</span>
                        </div>
                        <div className="flex gap-1 rounded bg-slate-100 p-1" role="radiogroup" aria-label={row.label}>
                          {row.options.map(([v, l]) => (
                            <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => setRules((r) => ({ ...r, [row.key]: v }))}
                              className={`h-9 min-w-0 flex-1 cursor-pointer truncate rounded border-0 px-2 text-[13px] font-semibold ${value === v ? "bg-[#02665e] text-white shadow-sm" : "bg-transparent text-slate-500 hover:text-slate-800"}`}>{l}</button>
                          ))}
                        </div>
                        {row.key === "overnightGuests" && value === "limited" ? (
                          <div className="mt-2 flex items-center justify-end gap-1.5 text-[12.5px] text-slate-500">
                            Up to
                            <button type="button" aria-label="Fewer nights" disabled={rules.overnightNights <= 1} onClick={() => setRules((r) => ({ ...r, overnightNights: Math.max(1, r.overnightNights - 1) }))} className="grid h-7 w-7 cursor-pointer place-items-center rounded border-0 bg-slate-100 text-slate-700 disabled:opacity-30"><Minus className="h-3 w-3" /></button>
                            <span className="w-6 text-center text-[13px] font-bold tabular-nums text-slate-900">{rules.overnightNights}</span>
                            <button type="button" aria-label="More nights" disabled={rules.overnightNights >= 30} onClick={() => setRules((r) => ({ ...r, overnightNights: Math.min(30, r.overnightNights + 1) }))} className="grid h-7 w-7 cursor-pointer place-items-center rounded border-0 bg-slate-100 text-slate-700 disabled:opacity-30"><Plus className="h-3 w-3" /></button>
                            nights a month
                          </div>
                        ) : null}
                      </div>
                    );
                  })}

                  <div className="flex flex-wrap items-center gap-2 border-0 border-t border-solid border-slate-100 px-3.5 py-3">
                    <MoonStar className={`h-4 w-4 ${rules.quietFrom && rules.quietTo ? "text-[#02665e]" : "text-slate-400"}`} aria-hidden />
                    <span className="mr-auto text-[13px] font-semibold text-slate-800">Quiet hours</span>
                    {(["quietFrom", "quietTo"] as const).map((field, i) => (
                      <span key={field} className="flex items-center gap-2">
                        {i ? <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden /> : null}
                        <select aria-label={i ? "Quiet hours until" : "Quiet hours from"} value={rules[field]} onChange={(e) => setRules((r) => ({ ...r, [field]: e.target.value }))}
                          className="h-9 rounded border border-solid border-slate-200 bg-white px-2 text-[13px] font-semibold text-slate-800 [font-family:inherit]">
                          <option value="">{i ? "Until" : "From"}</option>
                          {(rules[field] && !RULE_TIMES.includes(rules[field]) ? [...RULE_TIMES, rules[field]] : RULE_TIMES).map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 border-0 border-t border-solid border-slate-100 px-3.5 py-3">
                    <Tag className={`h-4 w-4 shrink-0 ${rules.other.trim() ? "text-[#02665e]" : "text-slate-400"}`} aria-hidden />
                    <label htmlFor="addon-rule-other" className="sr-only">Anything else</label>
                    <input id="addon-rule-other" value={rules.other} maxLength={300} onChange={(e) => setRules((r) => ({ ...r, other: e.target.value }))}
                      placeholder="Anything else, e.g. The gate closes at 22:00"
                      className="h-9 min-w-0 flex-1 rounded border border-solid border-slate-200 bg-white px-3 text-[13px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#02665e] [font-family:inherit]" />
                  </div>
                </div>
              </section>

              {/* Calendar rules, no review needed */}
              <section>
                <Label aside="No review needed">Between tenants</Label>
                <div className="flex gap-1 rounded bg-slate-100 p-1" role="radiogroup" aria-label="Days kept free after a lease">
                  {TURNOVER.map((d) => (
                    <button key={d} type="button" role="radio" aria-checked={turnover === d} onClick={() => setTurnover(d)}
                      className={`h-9 flex-1 cursor-pointer rounded border-0 text-[13px] font-semibold ${turnover === d ? "bg-white text-[#02665e] shadow-sm" : "bg-transparent text-slate-500 hover:text-slate-800"}`}>
                      {d === 0 ? "0" : `${d}d`}
                    </button>
                  ))}
                </div>
                <p className="m-0 mt-1.5 text-[12px] text-slate-500">{turnover ? `${turnover} day${turnover === 1 ? "" : "s"} free after each lease for cleaning` : "The next guest can arrive the day a lease ends"}</p>

                <MonthlyFirstCard on={priority} onToggle={() => setPriority((p) => !p)} room={placeLabel} />
              </section>
              </fieldset>

              {confirmOff ? (
                <div className="rounded border border-solid border-red-200 bg-red-50 p-4">
                  <p className="m-0 text-[14px] font-bold text-red-900">Turn monthly renting off?</p>
                  <p className="m-0 mt-1 text-[12.5px] text-red-900/80">Open reservations close and those tenants are told. Not possible while a lease is running or about to start.</p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" disabled={Boolean(busy)} onClick={turnOff} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded border-0 bg-red-700 px-3.5 text-[13px] font-semibold text-white hover:bg-red-800 disabled:opacity-50">
                      {busy === "off" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Power className="h-4 w-4" aria-hidden />}Turn off
                    </button>
                    <button type="button" onClick={() => setConfirmOff(false)} className="inline-flex h-9 cursor-pointer items-center rounded border border-solid border-slate-300 bg-white px-3.5 text-[13px] font-semibold text-slate-700">Keep it</button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* ── Live preview: what a tenant sees ── */}
            <aside className="min-h-0 min-w-0 border-0 border-t border-solid border-slate-200 bg-[#f5f8f8] px-4 py-4 md:overflow-y-auto lg:p-6 md:border-l md:border-t-0">
              <p className="m-0 text-[11px] font-bold uppercase tracking-[0.12em] text-[#416660]">Tenant preview</p>
              <div className="mt-2 overflow-hidden rounded border border-solid border-slate-200 bg-white">
                <div className="flex rounded-t bg-slate-100 p-1 text-[12px] font-semibold">
                  <span className="flex flex-1 items-center justify-center gap-1.5 py-1.5 text-slate-500"><Moon className="h-3.5 w-3.5" aria-hidden />By the night</span>
                  <span className="flex flex-1 items-center justify-center gap-1.5 rounded bg-white py-1.5 text-[#02665e] shadow-sm"><CalendarRange className="h-3.5 w-3.5" aria-hidden />By the month</span>
                </div>
                <div className="p-4">
                  {!roomsComplete ? (
                    <p className="m-0 text-sm text-slate-600">Enable a unit type to preview its monthly rent.</p>
                  ) : picked.length > 1 ? (
                    // Several types: the tenant picks one, each at its own rent.
                    <div className="space-y-1.5">
                      {picked.map((p, i) => (
                        <div key={p.roomCode} className={`flex items-center justify-between gap-2 rounded px-2.5 py-2 ${i === 0 ? "bg-[#02665e]/[0.06] ring-1 ring-[#02665e]/30" : "bg-slate-50"}`}>
                          <span className="min-w-0 truncate text-[12.5px] font-semibold text-slate-800">{p.label}</span>
                          <span className="shrink-0 text-[13px] font-bold tabular-nums text-slate-900">{(p.monthlyRent ?? rent) > 0 ? money(p.monthlyRent ?? rent, terms.currency) : "---"}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      <p className="m-0 text-[12px] text-slate-500">{placeLabel}</p>
                      <p className="m-0 mt-0.5 text-[24px] font-bold leading-tight tracking-tight text-slate-900 tabular-nums">{(first?.monthlyRent ?? rent) > 0 ? money(first?.monthlyRent ?? rent, terms.currency) : <span className="text-slate-300">TZS ---</span>}<span className="ml-1 text-[12px] font-medium text-slate-500">/ month</span></p>
                    </>
                  )}
                  <ul className="m-0 mt-3 list-none space-y-1.5 p-0 text-[12.5px] text-slate-700">
                    <li className="flex justify-between gap-2"><span className="text-slate-500">Lease</span><span className="font-semibold">{terms.minTermMonths}{terms.maxTermMonths ? ` to ${terms.maxTermMonths}` : "+"} months</span></li>
                    <li className="flex justify-between gap-2"><span className="text-slate-500">Paid before move-in</span><span className="font-semibold">{terms.upfrontMonths} {terms.upfrontMonths === 1 ? "month" : "months"}</span></li>
                    <li className="flex justify-between gap-2"><span className="text-slate-500">Home</span><span className="font-semibold">{terms.furnished ? FURNISHED[terms.furnished] : "-"}</span></li>
                  </ul>
                  {roomsComplete && <span className="mt-4 flex h-10 items-center justify-center rounded bg-[#02665e] text-[13px] font-semibold text-white opacity-90">Reserve</span>}
                </div>
              </div>
              <div className="mt-4 flex items-start gap-2.5 border-0 border-t border-solid border-slate-200 pt-4">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded bg-[#012a26] text-[#5eead4]"><CalendarRange className="h-4 w-4" aria-hidden /></span>
                <p className="m-0 text-[12px] leading-5 text-slate-600"><b className="text-slate-900">One calendar.</b> A monthly lease blocks those dates on your nightly calendar.</p>
              </div>
            </aside>
          </div>
        )}

        {data && !blocked && !loadError ? (
          <footer className="flex max-h-[30dvh] shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-0 border-t border-solid border-slate-200 bg-white px-4 py-2.5 sm:px-6">
            <div className="mr-auto min-w-0 basis-full text-[12.5px] empty:hidden sm:flex-1">
              {error ? <p role="alert" className="m-0 text-red-700">{error}</p>
                : notice ? <p role="status" className="m-0 flex items-center gap-1.5 font-semibold text-emerald-700"><Check className="h-4 w-4 shrink-0" aria-hidden />{notice}</p>
                : live && reviewDirty ? <p className="m-0 font-medium text-amber-700">NoLSAF reviews changes to rent, lease terms or units.</p>
                : addon && !addon.bookingsOpen ? <p className="m-0 text-slate-500">Tenants can reserve once long stays open</p>
                : addon && !confirmOff ? (
                  <button type="button" disabled={Boolean(busy)} onClick={() => setConfirmOff(true)} className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[13px] font-semibold text-slate-500 hover:text-red-700 disabled:opacity-50">
                    <Power className="h-4 w-4" aria-hidden />Turn off monthly
                  </button>
                ) : null}
            </div>
            {complete && !needsLease ? (
              <button type="button" onClick={() => setLeaseOpen(true)} className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded border-0 bg-transparent px-2.5 text-sm font-semibold text-[#02665e] hover:bg-[#02665e]/[0.06]">
                <FileText className="h-4 w-4" aria-hidden />Lease{leaseRead ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="read" /> : null}
              </button>
            ) : null}
            {locked ? null : needsLease ? (
              <>
                {dirty && addon && canSend ? (
                  <button type="button" disabled={Boolean(busy)} onClick={save} className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded border border-solid border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
                    {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Save draft
                  </button>
                ) : null}
                {/* Before anything goes to NoLSAF, the owner reads the lease these terms make. */}
                <button type="button" disabled={Boolean(busy)} onClick={() => setLeaseOpen(true)} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded border-0 bg-[#02665e] px-5 text-sm font-semibold text-white hover:bg-[#014d47] disabled:opacity-40">
                  <FileText className="h-4 w-4" aria-hidden />Read the lease
                </button>
              </>
            ) : canSend ? (
              <>
                {dirty && addon ? (
                  <button type="button" disabled={Boolean(busy) || !termsComplete} onClick={save} className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded border border-solid border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
                    {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Save draft
                  </button>
                ) : null}
                <button type="button" disabled={Boolean(busy) || !complete} onClick={send} title={complete ? undefined : !termsComplete ? "Set the rent and terms first" : !roomsComplete ? "Switch on at least one unit type" : "Set the living rules first"} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded border-0 bg-[#02665e] px-5 text-sm font-semibold text-white hover:bg-[#014d47] disabled:cursor-not-allowed disabled:opacity-40">
                  {busy === "submit" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}Send to NoLSAF
                </button>
              </>
            ) : (
              <button type="button" disabled={Boolean(busy) || !dirty || !complete} onClick={save} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded border-0 bg-[#02665e] px-5 text-sm font-semibold text-white hover:bg-[#014d47] disabled:cursor-not-allowed disabled:opacity-40">
                {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}Save changes
              </button>
            )}
          </footer>
        ) : null}
      </div>

      <LongStayTermsDialog
        open={termsOpen}
        value={terms}
        subtitle={!wholeAllowed ? "Shared by every unit type let by the month. Each type can have its own rent. Everything here goes into the lease." : undefined}
        onClose={() => setTermsOpen(false)}
        onSave={(next) => {
          if (terms.currency !== next.currency) {
            setLines(current => Object.fromEntries(Object.entries(current).map(([key, line]) => [key, { ...line, rent: "" }])));
          }
          setTerms(next);
          setTermsOpen(false);
        }}
      />

      <LeasePreviewDialog
        open={leaseOpen}
        onClose={() => { setLeaseOpen(false); setReadLeaseKey(leaseKey); }}
        terms={first?.monthlyRent ? { ...monthlyTerms, monthlyRent: first.monthlyRent } : monthlyTerms}
        houseRules={rulesForServer(rules)}
        homeTitle={propertyTitle}
        roomLet={first?.label ?? null}
        supplied={leaseSupplied}
      />
    </div>,
    document.body,
  );
}

/** Today in Dar es Salaam, plus some days, as a short date. */
function eatDayLabel(plusDays: number) {
  const day = new Date(Date.now() + 3 * 3_600_000 + plusDays * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * "Monthly first" (16.7): nightly bookings for the monthly room only up to
 * 60 days ahead, so later dates stay free for long leases. The card shows the
 * next six months as a strip and the real cutoff date, and changes as it is
 * switched.
 */
function MonthlyFirstCard({ on, onToggle, room }: { on: boolean; onToggle: () => void; room: string }) {
  const [info, setInfo] = useState(false);
  const horizon = 60;
  const span = 180;
  const cutoff = eatDayLabel(horizon);
  return (
    <div className={`mt-3 overflow-hidden rounded border border-solid transition ${on ? "border-[#02665e]/40 bg-[#02665e]/[0.03]" : "border-slate-200 bg-white"}`}>
      <div className="flex items-center gap-3 px-3.5 pt-3">
        <Sparkles className={`h-5 w-5 shrink-0 ${on ? "text-[#02665e]" : "text-slate-400"}`} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="m-0 flex items-center gap-1.5 text-[14px] font-semibold text-slate-900">
            Monthly first
            <button type="button" onClick={() => setInfo((v) => !v)} aria-expanded={info} aria-label="How Monthly first works" title="How this works"
              className={`inline-grid h-5 w-5 cursor-pointer place-items-center rounded-full border-0 transition ${info ? "bg-[#02665e] text-white" : "bg-slate-100 text-slate-500 hover:bg-[#02665e]/10 hover:text-[#02665e]"}`}>
              <Info className="h-3.5 w-3.5" aria-hidden />
            </button>
          </p>
          <p className="m-0 text-[12px] text-slate-500">{on ? `Keeps dates after ${cutoff} free for tenants` : "Nightly guests can book any date"}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label="Monthly first" onClick={onToggle}
          className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border-0 p-0 transition ${on ? "bg-[#02665e]" : "bg-slate-300"}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </div>

      {info ? (
        <dl className="m-0 mx-3.5 mt-3 space-y-2 rounded border border-solid border-[#02665e]/15 bg-white p-3">
          {([
            ["The problem", "A lease needs a long free run of nights. One far-off nightly booking can break that run, so no 6-month lease fits."],
            ["When on", `Nightly guests can book ${room.toLowerCase()} at most ${horizon} days ahead. Later dates stay open for tenants.`],
            ["When off", "First come, first served. Leases fit around whatever nightly guests already booked."],
            ["Never affected", "Bookings you already have, and your other rooms. Change it any time, no NoLSAF review."],
            ["Good for", "Owners who mainly want a tenant and use nightly guests to fill the gaps until one arrives."],
          ] as const).map(([k, v]) => (
            <div key={k} className="grid gap-0.5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-3">
              <dt className="text-[12px] font-bold text-[#02665e]">{k}</dt>
              <dd className="m-0 text-[12.5px] leading-5 text-slate-700">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {/* The next six months for this room, as nightly guests see them */}
      <div className="px-3.5 pb-3 pt-3">
        <div className="relative flex h-7 overflow-hidden rounded text-[10.5px] font-bold" aria-hidden>
          <span className="flex items-center justify-center bg-[#5fb3aa] text-white" style={{ width: `${(horizon / span) * 100}%` }}>Nightly + monthly</span>
          <span className={`flex flex-1 items-center justify-center transition ${on ? "bg-[#02665e] text-white" : "bg-[#5fb3aa]/40 text-[#02665e]"}`}>{on ? "Held for tenants" : "Nightly + monthly"}</span>
          {on ? <span className="absolute inset-y-0 w-0.5 bg-white" style={{ left: `${(horizon / span) * 100}%` }} /> : null}
        </div>
        <div className="relative mt-1 h-4 text-[10.5px] font-medium text-slate-500">
          <span className="absolute left-0">Today</span>
          <span className={`absolute -translate-x-1/2 font-bold transition ${on ? "text-[#02665e]" : "text-slate-400"}`} style={{ left: `${(horizon / span) * 100}%` }}>{cutoff}</span>
          <span className="absolute right-0">{eatDayLabel(span)}</span>
        </div>
        <p className="m-0 mt-1.5 text-[11.5px] text-slate-500">
          {on
            ? <>A guest asking for nights after <b className="text-slate-800">{cutoff}</b> is told those dates are kept for monthly tenants.</>
            : <>Any guest can book any night; a lease starts where there is a long enough free run.</>}
        </p>
      </div>
    </div>
  );
}

function Label({ children, aside }: { children: React.ReactNode; aside?: string }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <p className="m-0 text-[13px] font-bold text-slate-900">{children}</p>
      {aside ? <span className="text-[11.5px] font-medium text-slate-400">{aside}</span> : null}
    </div>
  );
}

function Chip({ children, warn }: { children: React.ReactNode; warn?: boolean }) {
  return <span className={`rounded px-2 py-0.5 text-[11.5px] font-semibold ${warn ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{children}</span>;
}
