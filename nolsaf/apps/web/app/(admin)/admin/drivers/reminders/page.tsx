"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Bell, Calendar, Check, ChevronRight, FileWarning, Info, Loader2, Megaphone, Search, Send, Shield, Sparkles, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useAdminHref, useAdminQueryId } from "@/lib/adminRecordRefs";
import DatePickerField from "@/components/DatePickerField";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, FigureBar, initials, titleCase, vehicleLabel } from "@/components/admin/drivers/DriversHeader";

const api = apiClient;

type Driver = { id: number; name: string; email: string; phone?: string; vehicleType?: string | null; suspendedAt?: string | null };
type NoticeType = "INFO" | "WARNING" | "ALERT" | "PROMOTION" | "POLICY_VIOLATION" | "SAFETY" | "LICENSE_EXPIRY" | "INSURANCE_EXPIRY";
type Notice = { id: string; type: NoticeType; message: string; action: string | null; actionLink: string | null; expiresAt: string | null; isRead: boolean; createdAt: string };
type DriverNotices = { total: number; items: Notice[] };
type ExpiringDoc = { type: string; expiryDate: string; daysLeft: number; threshold?: number };
type Expiring = { driver: Driver; expiringDocuments: ExpiringDoc[] };
type Tab = "all" | "unread" | "urgent" | "docs" | "none";
type SortKey = "driver" | "sent" | "unread" | "last";

const REG_TH = "whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700";
const REG_TD = "h-11 border border-solid border-neutral-200 px-3 py-1.5 align-middle";
const EAT_TZ = "Africa/Dar_es_Salaam";
const PAGE_SIZE = 20;

const eatStamp = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime())
    ? `${d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ })} EAT`
    : "Not recorded";
};
const eatDay = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT_TZ }) : "-";
};

/** One vocabulary for notice kinds: label, tone, and whether it is urgent. */
const KINDS: Record<NoticeType, { label: string; hint: string; icon: typeof Info; dot: string; chip: string; urgent?: boolean; template?: string }> = {
  POLICY_VIOLATION: { label: "Policy breach", hint: "The driver broke a NoLSAF rule", icon: FileWarning, dot: "bg-rose-500", chip: "bg-rose-50 text-rose-800 ring-rose-200", urgent: true },
  SAFETY: { label: "Safety", hint: "A safety reminder, e.g. helmet on a motorcycle", icon: Shield, dot: "bg-orange-500", chip: "bg-orange-50 text-orange-800 ring-orange-200", urgent: true, template: "Please follow all safety measures while driving. Safety is our top priority." },
  ALERT: { label: "Urgent alert", hint: "Something the driver must act on now", icon: AlertTriangle, dot: "bg-rose-600", chip: "bg-rose-50 text-rose-800 ring-rose-200", urgent: true },
  LICENSE_EXPIRY: { label: "Licence expiry", hint: "Driving licence runs out soon", icon: Calendar, dot: "bg-amber-500", chip: "bg-amber-50 text-amber-800 ring-amber-200", template: "Your driving licence is expiring soon. Please renew it before the expiry date to keep receiving trips." },
  INSURANCE_EXPIRY: { label: "Insurance expiry", hint: "Vehicle insurance runs out soon", icon: Calendar, dot: "bg-amber-500", chip: "bg-amber-50 text-amber-800 ring-amber-200", template: "Your vehicle insurance is expiring soon. Please renew it before the expiry date to stay covered." },
  WARNING: { label: "Warning", hint: "A general warning", icon: AlertTriangle, dot: "bg-yellow-500", chip: "bg-yellow-50 text-yellow-800 ring-yellow-200" },
  INFO: { label: "Information", hint: "General information for the driver", icon: Info, dot: "bg-sky-500", chip: "bg-sky-50 text-sky-800 ring-sky-200" },
  PROMOTION: { label: "Good news", hint: "Promotion, reward or praise", icon: Sparkles, dot: "bg-[#02665e]", chip: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
};
const SENDABLE: NoticeType[] = ["POLICY_VIOLATION", "SAFETY", "ALERT", "LICENSE_EXPIRY", "INSURANCE_EXPIRY", "WARNING", "INFO", "PROMOTION"];
const kindOf = (t: string) => KINDS[(t in KINDS ? t : "INFO") as NoticeType];
const isEnded = (n: Notice) => Boolean(n.expiresAt && new Date(n.expiresAt).getTime() < Date.now());
const docLabel = (t: string) => (t === "LICENSE" ? "Driving licence" : t === "INSURANCE" ? "Insurance" : titleCase(t));

async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

function Sortable({ k, label, sortBy, sortDir, onSort, align = "left" }: { k: SortKey; label: string; sortBy: SortKey; sortDir: "asc" | "desc"; onSort: (k: SortKey) => void; align?: "left" | "right" }) {
  return (
    <th scope="col" className={`${REG_TH} ${align === "right" ? "text-right" : "text-left"}`}>
      <button type="button" onClick={() => onSort(k)}
        className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold [font-family:inherit] ${sortBy === k ? "text-[#02665e]" : "text-neutral-700 hover:text-[#02665e]"}`}>
        {label}
        {sortBy === k ? (sortDir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />) : <ArrowUpDown className="h-3 w-3 text-neutral-400" aria-hidden />}
      </button>
    </th>
  );
}

function KindChip({ type }: { type: string }) {
  const k = kindOf(type);
  return <span className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset ${k.chip}`}>{k.label}</span>;
}

export default function AdminDriversNoticesPage() {
  const searchParams = useSearchParams();
  const queryDriverId = useAdminQueryId("driver", searchParams?.get("driverId"), "driverId");
  const recordHref = useAdminHref();

  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [byDriver, setByDriver] = useState<Record<number, DriverNotices | "error">>({});
  const [expiring, setExpiring] = useState<Expiring[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [sortBy, setSortBy] = useState<SortKey>("last");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);
  const [noticeTab, setNoticeTab] = useState<"all" | "unread" | "urgent" | "ended">("all");

  // Send notice
  const [composeFor, setComposeFor] = useState<number | null | "pick">(null);
  const [pickSearch, setPickSearch] = useState("");
  const [kind, setKind] = useState<NoticeType>("INFO");
  const [message, setMessage] = useState("");
  const [action, setAction] = useState("");
  const [actionLink, setActionLink] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [goal, setGoal] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Automatic notices
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);

  const loadOne = useCallback(async (id: number) => {
    try {
      const res = await api.get<{ total: number; items: any[] }>(`/api/admin/drivers/${id}/reminders`, { params: { page: 1, pageSize: 100 } });
      const items: Notice[] = (res.data?.items ?? []).map((it: any) => ({ ...it, isRead: Boolean(it?.isRead ?? it?.read) }));
      setByDriver((m) => ({ ...m, [id]: { total: Number(res.data?.total ?? items.length), items } }));
    } catch {
      setByDriver((m) => ({ ...m, [id]: "error" }));
    }
  }, []);

  const loadExpiring = useCallback(async () => {
    try {
      const r = await api.get<{ drivers: Expiring[] }>("/api/admin/drivers/expiring-documents");
      setExpiring(r.data?.drivers ?? []);
    } catch {
      setExpiring([]);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    void loadExpiring();
    try {
      const r = await api.get<{ items: Driver[] }>("/api/admin/drivers", { params: { page: 1, pageSize: 500 } });
      const list = r.data?.items ?? [];
      setDrivers(list);
      setByDriver({});
      setLoading(false);
      await eachLimited(list, 6, (d) => loadOne(d.id));
    } catch (err: any) {
      setError(err?.response?.data?.error || "Drivers could not be loaded.");
      setDrivers([]);
      setLoading(false);
    }
  }, [loadExpiring, loadOne]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (queryDriverId && queryDriverId > 0 && drivers.some((d) => d.id === queryDriverId)) setOpenId(queryDriverId);
  }, [queryDriverId, drivers]);

  const dataOf = useCallback((id: number) => {
    const v = byDriver[id];
    return v && v !== "error" ? v : undefined;
  }, [byDriver]);
  const loaded = Object.keys(byDriver).length;
  const scanning = !loading && loaded < drivers.length;

  const docsByDriver = useMemo(() => {
    const m: Record<number, ExpiringDoc[]> = {};
    for (const e of expiring) m[e.driver.id] = e.expiringDocuments;
    return m;
  }, [expiring]);
  const docRows = useMemo(
    () => expiring.flatMap((e) => e.expiringDocuments.map((doc) => ({ driver: e.driver, doc }))).sort((a, b) => a.doc.daysLeft - b.doc.daysLeft),
    [expiring],
  );

  const allNotices = useMemo(() => Object.values(byDriver).flatMap((v) => (v === "error" ? [] : v.items)), [byDriver]);
  const sentTotal = Object.values(byDriver).reduce((n, v) => n + (v === "error" ? 0 : v.total), 0);
  const unreadTotal = allNotices.filter((n) => !n.isRead).length;
  const urgentUnread = allNotices.filter((n) => !n.isRead && kindOf(n.type).urgent && !isEnded(n)).length;
  const readPct = allNotices.length ? ((allNotices.length - unreadTotal) / allNotices.length) * 100 : 0;

  const mix = useMemo(() => {
    const m: Partial<Record<NoticeType, { n: number; unread: number }>> = {};
    for (const n of allNotices) {
      const t = (n.type in KINDS ? n.type : "INFO") as NoticeType;
      const row = (m[t] ??= { n: 0, unread: 0 });
      row.n += 1;
      if (!n.isRead) row.unread += 1;
    }
    return SENDABLE.map((t) => ({ t, ...(m[t] ?? { n: 0, unread: 0 }) })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  }, [allNotices]);
  const mixMax = mix[0]?.n ?? 1;

  const unreadOf = (x?: DriverNotices) => (x ? x.items.filter((n) => !n.isRead).length : 0);
  const urgentOf = (x?: DriverNotices) => (x ? x.items.filter((n) => !n.isRead && kindOf(n.type).urgent && !isEnded(n)).length : 0);

  const counts = {
    all: drivers.length,
    unread: drivers.filter((d) => unreadOf(dataOf(d.id)) > 0).length,
    urgent: drivers.filter((d) => urgentOf(dataOf(d.id)) > 0).length,
    docs: drivers.filter((d) => (docsByDriver[d.id]?.length ?? 0) > 0).length,
    none: drivers.filter((d) => dataOf(d.id)?.total === 0).length,
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = drivers.filter((d) => {
      const x = dataOf(d.id);
      if (tab === "unread" && !(unreadOf(x) > 0)) return false;
      if (tab === "urgent" && !(urgentOf(x) > 0)) return false;
      if (tab === "docs" && !(docsByDriver[d.id]?.length)) return false;
      if (tab === "none" && x?.total !== 0) return false;
      if (!q) return true;
      return d.name.toLowerCase().includes(q) || d.email.toLowerCase().includes(q) || String(d.phone ?? "").includes(q);
    });
    const read = (d: Driver): string | number => {
      const x = dataOf(d.id);
      switch (sortBy) {
        case "driver": return d.name.toLowerCase();
        case "sent": return x?.total ?? -1;
        case "unread": return x ? unreadOf(x) : -1;
        case "last": return x?.items[0] ? new Date(x.items[0].createdAt).getTime() : 0;
      }
    };
    return list.sort((a, b) => {
      const av = read(a);
      const bv = read(b);
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return (sortDir === "asc" ? cmp : -cmp) || a.name.localeCompare(b.name);
    });
  }, [drivers, dataOf, docsByDriver, search, tab, sortBy, sortDir]);

  useEffect(() => setPage(1), [search, tab, sortBy, sortDir]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const start = (safePage - 1) * PAGE_SIZE;
  const paged = rows.slice(start, start + PAGE_SIZE);

  const onSort = (k: SortKey) => {
    if (sortBy === k) setSortDir((p) => (p === "asc" ? "desc" : "asc"));
    else { setSortBy(k); setSortDir(k === "driver" ? "asc" : "desc"); }
  };

  const open = openId != null ? drivers.find((d) => d.id === openId) ?? null : null;
  const openData = openId != null ? byDriver[openId] : undefined;
  const openList = useMemo(() => {
    const list = openData && openData !== "error" ? openData.items : [];
    if (noticeTab === "unread") return list.filter((n) => !n.isRead);
    if (noticeTab === "urgent") return list.filter((n) => kindOf(n.type).urgent);
    if (noticeTab === "ended") return list.filter(isEnded);
    return list;
  }, [openData, noticeTab]);

  const composeDriver = typeof composeFor === "number" ? drivers.find((d) => d.id === composeFor) ?? null : null;

  useEffect(() => {
    if (openId == null && composeFor == null && !autoOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (autoOpen) setAutoOpen(false);
      else if (composeFor != null) setComposeFor(null);
      else setOpenId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, composeFor, autoOpen]);

  const startCompose = (driverId: number | "pick", preset?: NoticeType) => {
    const t = preset ?? "INFO";
    setKind(t);
    setMessage(KINDS[t].template ?? "");
    setAction("");
    setActionLink("");
    setEndsOn("");
    setGoal("");
    setSendError(null);
    setPickSearch("");
    setComposeFor(driverId);
  };

  const chooseKind = (t: NoticeType) => {
    setKind(t);
    const tpl = t === "SAFETY" && composeDriver?.vehicleType === "MotorCycle"
      ? "Please always wear a helmet while riding, and make sure your passenger wears one too. Safety is our top priority."
      : KINDS[t].template;
    if (tpl && (!message.trim() || SENDABLE.some((s) => KINDS[s].template === message))) setMessage(tpl);
  };

  const send = async () => {
    if (typeof composeFor !== "number" || !message.trim()) return;
    setSending(true);
    setSendError(null);
    try {
      const payload: Record<string, unknown> = {
        type: kind,
        message: message.trim(),
        action: action.trim() || null,
        actionLink: actionLink.trim() || null,
        expiresAt: endsOn ? `${endsOn}T23:59:59+03:00` : null,
      };
      if (goal.trim()) payload.meta = { goal: goal.trim() };
      await api.post(`/api/admin/drivers/${composeFor}/reminders`, payload);
      const name = composeDriver ? titleCase(composeDriver.name) : "the driver";
      setComposeFor(null);
      setFlash({ ok: true, text: `Notice sent to ${name}.` });
      await loadOne(composeFor);
    } catch (err: any) {
      const s = err?.response?.status;
      setSendError(s === 501 ? "Notices are not switched on for this database yet." : s === 403 ? "Your account is not allowed to send notices." : err?.response?.data?.error || "The notice could not be sent. Try again.");
    } finally {
      setSending(false);
    }
  };

  const runAuto = async () => {
    setAutoRunning(true);
    try {
      const r = await api.post<{ created: number; stats?: Record<string, number> }>("/api/admin/drivers/auto-create-reminders");
      const s = r.data?.stats ?? {};
      const parts = [["licence", s.license], ["insurance", s.insurance], ["rating", s.rating], ["safety", s.safety], ["security", s.security], ["goals", s.goals], ["earnings", s.earnings]]
        .filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} ${k}`);
      setFlash({ ok: true, text: `${r.data?.created ?? 0} automatic notices sent${parts.length ? `: ${parts.join(", ")}` : ""}.` });
      setAutoOpen(false);
      void load();
    } catch {
      setFlash({ ok: false, text: "Automatic notices could not be sent. Try again." });
      setAutoOpen(false);
    } finally {
      setAutoRunning(false);
    }
  };

  const pickList = useMemo(() => {
    const q = pickSearch.trim().toLowerCase();
    return drivers.filter((d) => !q || d.name.toLowerCase().includes(q) || d.email.toLowerCase().includes(q) || String(d.phone ?? "").includes(q)).slice(0, 40);
  }, [drivers, pickSearch]);

  const btnLight = "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-white/15 bg-transparent px-3 text-[13px] font-medium text-white/80 [font-family:inherit] hover:bg-white/10 hover:text-white";

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <DriversHeader
        title="Driver notices"
        subtitle="What NoLSAF has told each driver, whether they have read it, and which documents run out soon."
        loading={loading}
        onRefresh={() => void load()}
        activeHref="/admin/drivers/reminders"
        actions={
          <>
            <button type="button" onClick={() => setAutoOpen(true)} className={btnLight}><Sparkles className="h-4 w-4" aria-hidden />Automatic notices</button>
            <button type="button" onClick={() => startCompose("pick")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-emerald-400 px-3 text-[13px] font-semibold text-[#0b2420] [font-family:inherit] hover:bg-emerald-300"><Send className="h-4 w-4" aria-hidden />Send notice</button>
          </>
        }
        figures={[
          { label: "Notices sent", value: sentTotal, hint: scanning ? `Counting, ${loaded} of ${drivers.length} drivers` : `to ${drivers.length} drivers` },
          { label: "Not read yet", value: unreadTotal, warn: unreadTotal > 0, visual: <FigureBar pct={readPct} />, hint: `${Math.round(readPct)}% read` },
          { label: "Urgent, unread", value: urgentUnread, warn: urgentUnread > 0, hint: "Breach, safety or alert" },
          { label: "Documents expiring", value: docRows.length, warn: docRows.length > 0, hint: `${expiring.length} driver${expiring.length === 1 ? "" : "s"}` },
        ]}
      />

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700"><AlertTriangle className="h-4 w-4" aria-hidden />{error}</div>
      ) : null}
      {flash ? (
        <div className={`flex items-center gap-2 rounded-lg border border-solid px-4 py-2.5 text-[13px] ${flash.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>
          {flash.ok ? <Check className="h-4 w-4" aria-hidden /> : <AlertTriangle className="h-4 w-4" aria-hidden />}
          <span className="flex-1">{flash.text}</span>
          <button type="button" onClick={() => setFlash(null)} aria-label="Dismiss" className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-current opacity-70 hover:opacity-100"><X className="h-3.5 w-3.5" /></button>
        </div>
      ) : null}

      <div className="drv-grid grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <DriverPanel title="Documents running out" meta="Licence 100 days, insurance 90 days ahead">
          {docRows.length === 0 ? (
            <p className="m-0 p-4 text-[13px] text-neutral-500">{loading ? "Checking documents..." : "No licence or insurance runs out soon."}</p>
          ) : (
            <ul className="m-0 max-h-[300px] list-none divide-y divide-neutral-100 overflow-y-auto p-0">
              {docRows.map(({ driver, doc }) => {
                const limit = doc.threshold ?? (doc.type === "LICENSE" ? 100 : 90);
                const left = Math.max(0, Math.min(100, (doc.daysLeft / limit) * 100));
                const tone = doc.daysLeft <= 14 ? "bg-rose-500" : doc.daysLeft <= 30 ? "bg-amber-500" : "bg-[#02665e]";
                return (
                  <li key={`${driver.id}-${doc.type}`} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(driver.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <button type="button" onClick={() => setOpenId(driver.id)} className="cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[13px] font-medium text-neutral-900 [font-family:inherit] hover:text-[#02665e]">{titleCase(driver.name)}</button>
                        <span className="whitespace-nowrap text-[12px] text-neutral-500">{docLabel(doc.type)} · <span className={`font-semibold tabular-nums ${doc.daysLeft <= 30 ? "text-rose-700" : "text-neutral-900"}`}>{doc.daysLeft} days</span></span>
                      </span>
                      <span className="mt-1 flex items-center gap-2">
                        <span className="block h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100" aria-hidden><span className={`drv-seg block h-full rounded-full ${tone}`} style={{ width: `${left}%` }} /></span>
                        <span className="whitespace-nowrap text-[11px] text-neutral-400">Ends {eatDay(doc.expiryDate)}</span>
                      </span>
                    </span>
                    <button type="button" onClick={() => startCompose(driver.id, doc.type === "LICENSE" ? "LICENSE_EXPIRY" : "INSURANCE_EXPIRY")}
                      className="inline-flex h-7 flex-shrink-0 cursor-pointer items-center gap-1 rounded-md border border-solid border-neutral-200 bg-white px-2 text-[12px] font-medium text-neutral-700 [font-family:inherit] hover:border-[#02665e] hover:text-[#02665e]"><Bell className="h-3.5 w-3.5" aria-hidden />Remind</button>
                  </li>
                );
              })}
            </ul>
          )}
        </DriverPanel>

        <DriverPanel title="What drivers are told" meta={allNotices.length ? `${allNotices.length} recent notices` : undefined}>
          {mix.length === 0 ? (
            <p className="m-0 p-4 text-[13px] text-neutral-500">{loading || scanning ? "Counting notices..." : "No notices have been sent yet."}</p>
          ) : (
            <ul className="m-0 list-none space-y-2.5 p-4">
              {mix.map((m) => {
                const k = KINDS[m.t];
                return (
                  <li key={m.t}>
                    <span className="flex items-center gap-2 text-[13px]">
                      <span className={`h-2.5 w-2.5 rounded-full ${k.dot}`} aria-hidden />
                      <span className="flex-1 text-neutral-700">{k.label}</span>
                      {m.unread ? <span className="text-[11.5px] tabular-nums text-amber-700">{m.unread} unread</span> : null}
                      <span className="w-8 text-right font-semibold tabular-nums text-neutral-900">{m.n}</span>
                    </span>
                    <span className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                      <span className={`drv-seg block h-full ${k.dot}`} style={{ width: `${((m.n - m.unread) / mixMax) * 100}%` }} />
                      <span className={`drv-seg block h-full ${k.dot} opacity-35`} style={{ width: `${(m.unread / mixMax) * 100}%` }} />
                    </span>
                  </li>
                );
              })}
              <li className="pt-1 text-[11.5px] leading-4 text-neutral-500">Solid part is read, faded part is still unread.</li>
            </ul>
          )}
        </DriverPanel>
      </div>

      <section className="drv-rise rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex flex-wrap items-end gap-3 border-0 border-b border-solid border-neutral-100 px-3 pt-2">
          <nav className="flex gap-5 overflow-x-auto" aria-label="Notice filters">
            {([["all", "All drivers"], ["unread", "Not read"], ["urgent", "Urgent"], ["docs", "Documents expiring"], ["none", "No notices"]] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
                className={`-mb-px inline-flex flex-shrink-0 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent px-0 py-2.5 text-[13px] font-medium [font-family:inherit] ${tab === k ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
                {label}<span className={`rounded px-1.5 text-[11px] font-semibold tabular-nums ${k === "urgent" && counts.urgent ? "bg-rose-50 text-rose-700" : "bg-neutral-100 text-neutral-600"}`}>{counts[k]}</span>
              </button>
            ))}
          </nav>
          <label className="relative mb-2 ml-auto min-w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input value={search} onChange={(e) => setSearch(e.target.value.replace(/[<>]/g, ""))} maxLength={100} placeholder="Search driver, email or phone"
              className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-[#02665e]" />
          </label>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-[13px] text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading drivers...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-[13px] text-neutral-500">No drivers here.</div>
        ) : (
          <>
            <div className="overflow-x-auto p-3">
              <table className="w-full min-w-[1120px] table-fixed border-collapse text-[13px]">
                <colgroup>
                  <col className="w-[52px]" /><col className="w-[230px]" /><col className="w-[110px]" /><col className="w-[90px]" /><col className="w-[100px]" />
                  <col /><col className="w-[150px]" /><col className="w-[150px]" /><col className="w-[64px]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={`${REG_TH} text-center`}>S/N</th>
                    <Sortable k="driver" label="Driver" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <th scope="col" className={`${REG_TH} text-left`}>Vehicle</th>
                    <Sortable k="sent" label="Sent" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="right" />
                    <Sortable k="unread" label="Not read" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="right" />
                    <th scope="col" className={`${REG_TH} text-left`}>Latest notice</th>
                    <Sortable k="last" label="Sent on" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <th scope="col" className={`${REG_TH} text-left`}>Documents</th>
                    <th scope="col" className={`${REG_TH} text-center`}>Open</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((d, idx) => {
                    const raw = byDriver[d.id];
                    const x = raw && raw !== "error" ? raw : undefined;
                    const dash = raw === undefined ? <span className="inline-block h-3 w-8 animate-pulse rounded bg-neutral-100 align-middle" /> : raw === "error" ? <span className="text-[12px] text-rose-600">Failed</span> : null;
                    const latest = x?.items[0];
                    const unread = unreadOf(x);
                    const urgent = urgentOf(x);
                    const docs = docsByDriver[d.id] ?? [];
                    return (
                      <tr key={d.id} onDoubleClick={() => setOpenId(d.id)} className={`cursor-pointer transition-colors hover:bg-[#02665e]/[0.04] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                        <td className={`${REG_TD} text-center text-[12.5px] font-medium tabular-nums text-neutral-500`}>{start + idx + 1}</td>
                        <td className={REG_TD}>
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(d.name)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium text-neutral-900">{titleCase(d.name)}</span>
                              <span className="block truncate text-[11.5px] text-neutral-500">{d.phone || d.email}</span>
                            </span>
                            {d.suspendedAt ? <span className="rounded bg-rose-50 px-1.5 text-[11px] font-semibold text-rose-700">Suspended</span> : null}
                          </span>
                        </td>
                        <td className={`${REG_TD} truncate text-neutral-700`}>{vehicleLabel(d.vehicleType) || <span className="text-[12px] text-neutral-400">Not set</span>}</td>
                        <td className={`${REG_TD} text-right`}>{x ? <span className={`font-semibold tabular-nums ${x.total ? "text-neutral-900" : "text-neutral-400"}`}>{x.total}</span> : dash}</td>
                        <td className={`${REG_TD} text-right`}>
                          {x ? (
                            <span className="inline-flex items-center gap-1.5">
                              {urgent ? <span className="h-1.5 w-1.5 rounded-full bg-rose-500" title={`${urgent} urgent`} aria-hidden /> : null}
                              <span className={`tabular-nums ${unread ? "font-semibold text-amber-700" : "text-neutral-400"}`}>{unread}</span>
                            </span>
                          ) : dash}
                        </td>
                        <td className={REG_TD}>
                          {latest ? (
                            <span className="flex min-w-0 items-center gap-2"><KindChip type={latest.type} /><span className="truncate text-neutral-700" title={latest.message}>{latest.message}</span></span>
                          ) : dash ?? <span className="text-[12px] text-neutral-400">Nothing sent yet</span>}
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap text-[12.5px] text-neutral-600`}>{latest ? eatDay(latest.createdAt) : x ? <span className="text-neutral-400">Never</span> : dash}</td>
                        <td className={REG_TD}>
                          {docs.length ? (
                            <span className="block truncate text-[12.5px] font-medium text-amber-800" title={docs.map((x2) => `${docLabel(x2.type)} in ${x2.daysLeft} days`).join(", ")}>
                              {docs.map((x2) => `${x2.type === "LICENSE" ? "Licence" : "Insurance"} ${x2.daysLeft}d`).join(", ")}
                            </span>
                          ) : <span className="text-[12px] text-neutral-400">In date</span>}
                        </td>
                        <td className={`${REG_TD} text-center`}>
                          <button type="button" onClick={() => setOpenId(d.id)} aria-label={`Open ${titleCase(d.name)}`}
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 hover:border-[#02665e] hover:text-[#02665e]"><ChevronRight className="h-4 w-4" aria-hidden /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-0 border-t border-solid border-neutral-100 px-4 py-2.5">
              <p className="m-0 text-[12.5px] text-neutral-500">{start + 1} to {Math.min(start + PAGE_SIZE, rows.length)} of {rows.length} drivers{scanning ? `, counting notices ${loaded} of ${drivers.length}` : ""}</p>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}
                  className="h-8 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">Previous</button>
                <span className="text-[12.5px] tabular-nums text-neutral-600">{safePage} of {pages}</span>
                <button type="button" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={safePage >= pages}
                  className="h-8 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">Next</button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Driver notices popup */}
      {open ? (() => {
        const x = openData && openData !== "error" ? openData : undefined;
        const docs = docsByDriver[open.id] ?? [];
        const unread = unreadOf(x);
        const urgent = x ? x.items.filter((n) => kindOf(n.type).urgent).length : 0;
        const ended = x ? x.items.filter(isEnded).length : 0;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpenId(null); }}>
            <div className="drv drv-rise flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl">
              <header className="bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white/10 text-[14px] font-semibold" aria-hidden>{initials(open.name)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Driver notices</p>
                    <h2 className="m-0 mt-0.5 truncate text-[18px] font-semibold">{titleCase(open.name)}</h2>
                    <p className="m-0 mt-0.5 truncate text-[12px] text-white/55">{[open.phone || open.email, vehicleLabel(open.vehicleType)].filter(Boolean).join(" · ")}</p>
                  </div>
                  <button type="button" onClick={() => setOpenId(null)} aria-label="Close" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                </div>
                {x ? (
                  <dl className="m-0 mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                    {([["Sent", x.total, false], ["Not read", unread, unread > 0], ["Urgent", urgent, false], ["Ended", ended, false]] as const).map(([k, v, warn]) => (
                      <div key={k}>
                        <dt className="text-[11.5px] text-white/50">{k}</dt>
                        <dd className={`m-0 mt-0.5 text-[20px] font-semibold tabular-nums leading-none ${warn ? "text-amber-300" : "text-white"}`}>{v}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto">
                {docs.length ? (
                  <div className="flex flex-wrap items-center gap-2 border-0 border-b border-solid border-amber-100 bg-amber-50/70 px-5 py-2.5 text-[12.5px] text-amber-900">
                    <Calendar className="h-4 w-4" aria-hidden />
                    {docs.map((doc) => <span key={doc.type}><span className="font-semibold">{docLabel(doc.type)}</span> ends {eatDay(doc.expiryDate)} ({doc.daysLeft} days)</span>)}
                  </div>
                ) : null}
                {openData === undefined ? (
                  <div className="flex items-center justify-center gap-2 p-12 text-[13px] text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading notices...</div>
                ) : openData === "error" ? (
                  <div className="p-12 text-center text-[13px] text-rose-700">This driver&apos;s notices could not be loaded. Refresh the page to try again.</div>
                ) : x ? (
                  <div className="p-5">
                    <nav className="mb-3 flex gap-5 border-0 border-b border-solid border-neutral-100" aria-label="Notice view">
                      {([["all", "All", x.items.length], ["unread", "Not read", unread], ["urgent", "Urgent", urgent], ["ended", "Ended", ended]] as const).map(([k, label, n]) => (
                        <button key={k} type="button" onClick={() => setNoticeTab(k)} aria-current={noticeTab === k ? "page" : undefined}
                          className={`-mb-px inline-flex cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent px-0 py-2 text-[13px] font-medium [font-family:inherit] ${noticeTab === k ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
                          {label}<span className="rounded bg-neutral-100 px-1.5 text-[11px] font-semibold tabular-nums text-neutral-600">{n}</span>
                        </button>
                      ))}
                    </nav>
                    {openList.length === 0 ? (
                      <div className="flex flex-col items-center rounded-md border border-dashed border-neutral-300 p-10 text-center text-[13px] text-neutral-500"><Megaphone className="mb-2 h-7 w-7 text-neutral-300" aria-hidden />{x.items.length ? "No notices in this view." : "Nothing has been sent to this driver yet."}</div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[760px] table-fixed border-collapse text-[13px]">
                          <colgroup><col className="w-[52px]" /><col className="w-[140px]" /><col /><col className="w-[160px]" /><col className="w-[110px]" /><col className="w-[90px]" /></colgroup>
                          <thead>
                            <tr>
                              <th scope="col" className={`${REG_TH} text-center`}>S/N</th>
                              <th scope="col" className={`${REG_TH} text-left`}>Kind</th>
                              <th scope="col" className={`${REG_TH} text-left`}>Message</th>
                              <th scope="col" className={`${REG_TH} text-left`}>Sent</th>
                              <th scope="col" className={`${REG_TH} text-left`}>Ends</th>
                              <th scope="col" className={`${REG_TH} text-left`}>Read</th>
                            </tr>
                          </thead>
                          <tbody>
                            {openList.map((n, idx) => (
                              <tr key={n.id} className={idx % 2 ? "bg-neutral-50/70" : "bg-white"}>
                                <td className={`${REG_TD} text-center text-[12.5px] font-medium tabular-nums text-neutral-500`}>{idx + 1}</td>
                                <td className={REG_TD}><KindChip type={n.type} /></td>
                                <td className={`${REG_TD} py-2`}>
                                  <span className="block whitespace-pre-line break-words text-neutral-800">{n.message}</span>
                                  {n.action ? <span className="mt-0.5 block text-[11.5px] text-neutral-500">Asks the driver to: {n.action}</span> : null}
                                </td>
                                <td className={`${REG_TD} text-[12px] tabular-nums text-neutral-600`}>{eatStamp(n.createdAt)}</td>
                                <td className={`${REG_TD} text-[12.5px]`}>{n.expiresAt ? <span className={isEnded(n) ? "text-neutral-400 line-through" : "text-neutral-700"}>{eatDay(n.expiresAt)}</span> : <span className="text-neutral-400">No end</span>}</td>
                                <td className={REG_TD}>
                                  <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium ${n.isRead ? "text-emerald-700" : "text-amber-700"}`}>
                                    <span className={`h-1.5 w-1.5 rounded-full ${n.isRead ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden />{n.isRead ? "Read" : "Not yet"}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {x.total > x.items.length ? <p className="m-0 mt-2 text-[11.5px] text-neutral-500">Showing the latest {x.items.length} of {x.total} notices.</p> : null}
                  </div>
                ) : null}
              </div>

              <footer className="flex items-center justify-between gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-3">
                <button type="button" onClick={() => startCompose(open.id)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] font-semibold text-neutral-800 [font-family:inherit] hover:border-[#02665e] hover:text-[#02665e]"><Send className="h-4 w-4" aria-hidden />Send notice</button>
                <Link href={recordHref("driver", open.id)} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#02665e] px-4 text-[13px] font-semibold text-white no-underline hover:bg-[#015049]">Driver file<ChevronRight className="h-4 w-4" aria-hidden /></Link>
              </footer>
            </div>
          </div>
        );
      })() : null}

      {/* Send notice */}
      {composeFor != null ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-neutral-950/50 p-4" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !sending) setComposeFor(null); }}>
          <div className="drv drv-rise flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl">
            <header className="flex items-start gap-3 border-0 border-b border-solid border-neutral-100 px-5 py-4">
              <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[#02665e]" aria-hidden><Send className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <h3 className="m-0 text-[15px] font-semibold text-neutral-900">Send a notice</h3>
                <p className="m-0 mt-0.5 truncate text-[12px] text-neutral-500">{composeDriver ? `To ${titleCase(composeDriver.name)}. It shows in their app straight away.` : "Choose the driver first."}</p>
              </div>
              <button type="button" onClick={() => setComposeFor(null)} disabled={sending} aria-label="Close" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-500 hover:text-neutral-900"><X className="h-4 w-4" /></button>
            </header>

            {composeFor === "pick" ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-5">
                <label className="relative block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
                  <input autoFocus value={pickSearch} onChange={(e) => setPickSearch(e.target.value.replace(/[<>]/g, ""))} maxLength={100} placeholder="Search driver, email or phone"
                    className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-[#02665e]" />
                </label>
                <ul className="m-0 mt-3 list-none divide-y divide-neutral-100 rounded-md border border-solid border-neutral-200 p-0">
                  {pickList.length === 0 ? <li className="p-4 text-center text-[13px] text-neutral-500">No driver matches.</li> : pickList.map((d) => (
                    <li key={d.id}>
                      <button type="button" onClick={() => setComposeFor(d.id)} className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-3 py-2 text-left [font-family:inherit] hover:bg-neutral-50">
                        <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(d.name)}</span>
                        <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium text-neutral-900">{titleCase(d.name)}</span><span className="block truncate text-[11.5px] text-neutral-500">{d.phone || d.email}</span></span>
                        <span className="text-[12px] text-neutral-400">{vehicleLabel(d.vehicleType)}</span>
                        <ChevronRight className="h-4 w-4 text-neutral-400" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                  <fieldset className="m-0 border-0 p-0">
                    <legend className="mb-2 text-[12.5px] font-semibold text-neutral-700">Kind of notice</legend>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {SENDABLE.map((t) => {
                        const k = KINDS[t];
                        const Icon = k.icon;
                        const on = kind === t;
                        return (
                          <button key={t} type="button" onClick={() => chooseKind(t)} aria-pressed={on} title={k.hint}
                            className={`flex cursor-pointer flex-col items-start gap-1 rounded-md border border-solid p-2.5 text-left [font-family:inherit] ${on ? "border-[#02665e] bg-[#02665e]/[0.05]" : "border-neutral-200 bg-white hover:border-neutral-300"}`}>
                            <span className="flex items-center gap-1.5"><Icon className={`h-4 w-4 ${on ? "text-[#02665e]" : "text-neutral-500"}`} aria-hidden /><span className="text-[12.5px] font-semibold text-neutral-900">{k.label}</span></span>
                            <span className="line-clamp-2 text-[11px] leading-[14px] text-neutral-500">{k.hint}</span>
                          </button>
                        );
                      })}
                    </div>
                    {KINDS[kind].urgent ? <p className="m-0 mt-2 text-[11.5px] text-rose-700">Marked urgent. It counts toward the driver&apos;s record in their file.</p> : null}
                  </fieldset>

                  <label className="block">
                    <span className="mb-1.5 flex items-center justify-between text-[12.5px] font-semibold text-neutral-700">Message<span className="font-normal tabular-nums text-neutral-400">{message.length}/1000</span></span>
                    <textarea value={message} onChange={(e) => setMessage(e.target.value.slice(0, 1000))} rows={4} placeholder="Write what the driver needs to know, in plain words."
                      className="w-full resize-none rounded-md border border-solid border-neutral-200 bg-white px-3 py-2 text-[13px] leading-5 outline-none [font-family:inherit] focus:border-[#02665e]" />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1.5 block text-[12.5px] font-semibold text-neutral-700">Button text <span className="font-normal text-neutral-400">(optional)</span></span>
                      <input value={action} onChange={(e) => setAction(e.target.value.slice(0, 80))} placeholder="Renew licence"
                        className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] outline-none focus:border-[#02665e]" />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[12.5px] font-semibold text-neutral-700">Opens in the app <span className="font-normal text-neutral-400">(optional)</span></span>
                      <input value={actionLink} onChange={(e) => setActionLink(e.target.value.slice(0, 200))} placeholder="/driver/documents"
                        className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] outline-none focus:border-[#02665e]" />
                    </label>
                    <div>
                      <DatePickerField label="Hide after (optional)" value={endsOn} onChangeAction={(iso) => setEndsOn(String(iso).split("T")[0])} allowPast={false} twoMonths={false} widthClassName="w-full" size="sm" />
                    </div>
                    <label className="block">
                      <span className="mb-1.5 block text-[12.5px] font-semibold text-neutral-700">Goal to track <span className="font-normal text-neutral-400">(optional)</span></span>
                      <input value={goal} onChange={(e) => setGoal(e.target.value.slice(0, 120))} placeholder="50 trips this month"
                        className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] outline-none focus:border-[#02665e]" />
                    </label>
                  </div>

                  <div className="rounded-md border border-solid border-neutral-200 bg-neutral-50 p-3">
                    <p className="m-0 text-[11.5px] font-semibold text-neutral-500">How the driver sees it</p>
                    <div className="mt-2 rounded-md border border-solid border-neutral-200 bg-white p-3">
                      <KindChip type={kind} />
                      <p className="m-0 mt-1.5 whitespace-pre-line break-words text-[13px] text-neutral-900">{message.trim() || "Your message"}</p>
                      {action.trim() ? <span className="mt-2 inline-flex h-7 items-center rounded-md bg-[#02665e] px-2.5 text-[12px] font-semibold text-white">{action.trim()}</span> : null}
                      {endsOn ? <p className="m-0 mt-2 text-[11px] text-neutral-400">Shown until {eatDay(`${endsOn}T12:00:00+03:00`)}</p> : null}
                    </div>
                  </div>
                  {sendError ? <p className="m-0 flex items-center gap-1.5 text-[12.5px] text-rose-700"><AlertTriangle className="h-4 w-4" aria-hidden />{sendError}</p> : null}
                </div>
                <footer className="flex items-center justify-between gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-3">
                  <button type="button" onClick={() => setComposeFor("pick")} disabled={sending} className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-medium text-neutral-500 [font-family:inherit] hover:text-[#02665e]">Change driver</button>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setComposeFor(null)} disabled={sending} className="h-9 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-4 text-[13px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Cancel</button>
                    <button type="button" onClick={() => void send()} disabled={sending || !message.trim()}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-50">
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}{sending ? "Sending..." : "Send notice"}
                    </button>
                  </div>
                </footer>
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* Automatic notices confirm */}
      {autoOpen ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-neutral-950/50 p-4" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !autoRunning) setAutoOpen(false); }}>
          <div className="drv drv-rise w-full max-w-md overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl">
            <div className="p-5">
              <h3 className="m-0 text-[15px] font-semibold text-neutral-900">Send automatic notices?</h3>
              <p className="m-0 mt-1.5 text-[13px] leading-5 text-neutral-600">NoLSAF checks every driver and sends the notices that apply:</p>
              <ul className="m-0 mt-2 list-none space-y-1.5 p-0 text-[13px] text-neutral-700">
                {[
                  `Licence and insurance running out (${docRows.length} found now)`,
                  "Low ratings",
                  "Safety and security reminders for their vehicle",
                  "Goal and earnings nudges",
                ].map((t) => <li key={t} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#02665e]" aria-hidden />{t}</li>)}
              </ul>
              <p className="m-0 mt-3 text-[12px] text-neutral-500">Drivers get these in their app. They cannot be taken back once sent.</p>
            </div>
            <footer className="flex justify-end gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-3">
              <button type="button" onClick={() => setAutoOpen(false)} disabled={autoRunning} className="h-9 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-4 text-[13px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Cancel</button>
              <button type="button" onClick={() => void runAuto()} disabled={autoRunning}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:opacity-60">
                {autoRunning ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}{autoRunning ? "Sending..." : "Send them"}
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
