"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, Bell, Briefcase, Building2, CalendarDays, Check, CheckCheck, ChevronDown, Handshake, Headphones, Info, Loader2, Lock, ServerCrash, Truck, UserRound, Volume2, VolumeX, Wallet, X, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { cleanAlertBody } from "@/lib/adminAlertText";
import { adminRefOrId, useAdminHref } from "@/lib/adminRecordRefs";
import { ago, alertStep, alertTitle, finishedBy, isCritical, isPartnerSupport, since, sortAlerts, type AdminAlert, type AlertGroup } from "@/lib/adminAlerts";
import styles from "./admin-alerts.module.css";

const SOUND_KEY = "nolsaf:admin-notification-sound";
const LOAD = 100;
const ICONS: Record<string, LucideIcon> = { money: Wallet, bookings: CalendarDays, properties: Building2, transport: Truck, sales: Handshake, security: Lock, privacy: Lock, support: Headphones, people: UserRound, system: ServerCrash };
const MESSAGES = "/admin/messages";

const tell = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

function alertHref(item: AdminAlert, recordHref: ReturnType<typeof useAdminHref>) {
  const meta = item.meta ?? {};
  // Server-built deep link: accepted only as an internal admin path.
  if (typeof meta.href === "string" && /^\/admin\/[A-Za-z0-9_\-/%.]*(\?[A-Za-z0-9_\-%.=&]*)?$/.test(meta.href) && !meta.href.includes("..")) return meta.href;
  if (meta.conversationId && String(item.type) === "chatbot") return `/admin/agents/ai?conversation=${encodeURIComponent(String(meta.conversationId))}`;
  if (meta.propertyId) return `/admin/properties/previews?previewId=${encodeURIComponent(adminRefOrId("property", meta.propertyId))}`;
  if (meta.invoiceId) return recordHref("owner-invoice", meta.invoiceId);
  if (meta.requestId && String(item.type).toLowerCase().includes("cancel")) return recordHref("cancellation", meta.requestId);
  if (meta.tourBookingId) return "/admin/agents/tour-revenue";
  if (meta.transportBookingId) return "/admin/drivers/invoices";
  if (meta.groupBookingId) return "/admin/group-stays/bookings";
  return MESSAGES;
}

/** The bell in the admin bar, and the list of alerts that hangs from it. */
export default function AdminAlerts({ unread }: { unread: number }) {
  const recordHref = useAdminHref();
  const pathname = usePathname();
  const root = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<number>());
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AdminAlert[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sound, setSound] = useState(true);
  const [finished, setFinished] = useState(false);
  const [showOlder, setShowOlder] = useState(false);
  // undefined: nothing touched yet, so the first matter stands open.
  const [picked, setPicked] = useState<number | null | undefined>(undefined);
  const [step, setStep] = useState<{ id: number; at: "saving" | "done" | "gone" } | null>(null);
  const busy = useRef(false);

  const sorted = useMemo(() => sortAlerts(items ?? []), [items]);

  const load = useCallback(async () => {
    try {
      const pages = await Promise.all([["unread", LOAD], ["open", LOAD], ["viewed", 40]].map(([tab, pageSize]) =>
        apiClient.get<{ items: AdminAlert[]; total: number; totalUnread: number; retentionDays?: number }>("/api/admin/notifications", { params: { tab, pageSize } })));
      // The server answers a failed read with an empty list and no retentionDays: that is not "all clear".
      if (pages.some((page) => !page.data?.retentionDays)) throw new Error("alerts_not_read");
      const all = new Map(pages.flatMap((page) => page.data.items).map((item) => [item.id, item]));
      setItems([...all.values()]);
      setMore(pages[0].data.total > LOAD || pages[1].data.total > LOAD);
      setFailed(false);
      tell("nols:admin-unread-change", { count: pages[0].data.totalUnread });
    } catch {
      setFailed(true);
    }
  }, []);

  const markRead = useCallback(async (list: AdminAlert[]) => {
    for (const item of list) {
      if (!item.unread) continue;
      try {
        await apiClient.post(`/api/admin/notifications/${item.id}/mark-read`);
        setItems((current) => current?.map((entry) => (entry.id === item.id ? { ...entry, unread: false, state: item.requiresAction ? "open" : "resolved" } : entry)) ?? null);
        tell("nols:admin-unread-change", { delta: -1 });
      } catch { /* it simply stays unread */ }
    }
  }, []);

  // News only informs: once it was on screen, closing the panel marks it read.
  const close = useCallback(() => {
    setOpen(false);
    const ids = new Set(seen.current);
    seen.current.clear();
    if (ids.size) void markRead((items ?? []).filter((item) => ids.has(item.id)));
  }, [items, markRead]);

  const show = useCallback(() => {
    setFinished(false);
    setShowOlder(false);
    setPicked(undefined);
    setOpen(true);
    void load();
  }, [load]);

  useEffect(() => {
    setSound(localStorage.getItem(SOUND_KEY) !== "off");
    window.addEventListener("nols:admin-notifications:open", show);
    return () => window.removeEventListener("nols:admin-notifications:open", show);
  }, [show]);

  // While open, a new alert brings a fresh list. A burst of alerts brings one.
  useEffect(() => {
    if (!open) return;
    let timer = 0;
    const incoming = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { if (!busy.current) void load(); }, 500); };
    window.addEventListener("nols:admin-notification", incoming);
    return () => { window.clearTimeout(timer); window.removeEventListener("nols:admin-notification", incoming); };
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { close(); bell.current?.focus(); } };
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", outside); };
  }, [open, close]);

  useEffect(() => { if (open) panel.current?.focus({ preventScroll: true }); }, [open]);
  useEffect(() => { setOpen(false); }, [pathname]);

  // Which news rows were really on screen, not only in the list below the fold.
  useEffect(() => {
    const rows = open && !finished ? panel.current?.querySelectorAll<HTMLElement>("[data-news]") : null;
    if (!rows?.length) return;
    const watch = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) for (const id of (entry.target as HTMLElement).dataset.news!.split(",")) seen.current.add(Number(id));
    }, { root: panel.current?.querySelector("ul"), threshold: 0.9 });
    rows.forEach((row) => watch.observe(row));
    return () => watch.disconnect();
  }, [open, finished, items]);

  /** The work is done: recorded with the admin's name on every repeat, then the row closes. */
  const finish = async (group: AlertGroup) => {
    if (busy.current) return;
    busy.current = true;
    const id = group.latest.id;
    setStep({ id, at: "saving" });
    let missed = 0;
    for (const member of group.members) {
      try { await apiClient.post(`/api/admin/notifications/${member.id}/resolve`); } catch { missed += 1; }
    }
    if (missed) {
      tell("nols:toast", { type: "error", title: "Not finished", message: missed === group.members.length ? "Please try again in a moment." : `${missed} of ${group.members.length} could not be closed. Please try again.` });
    } else {
      setStep({ id, at: "done" });
      await pause(520);
      setStep({ id, at: "gone" });
      await pause(380);
    }
    await load();
    setPicked(null);
    setStep(null);
    busy.current = false;
  };

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    localStorage.setItem(SOUND_KEY, next ? "on" : "off");
    tell("nols:admin-notification-sound-change", { enabled: next });
  };

  const waiting = sorted.needs.length + sorted.older.length;
  const first = (sorted.needs[0] ?? sorted.news[0])?.latest.id ?? null;
  const now = picked === undefined && !finished ? first : picked;

  const row = (group: AlertGroup, kind: "work" | "news" | "finished") => {
    const item = group.latest;
    const times = group.members.length;
    const href = alertHref(item, recordHref);
    const at = step?.id === item.id ? step.at : null;
    const on = now === item.id && at !== "done" && at !== "gone";
    const critical = kind === "work" && isCritical(item);
    const Icon = at === "saving" ? Loader2 : at || kind === "finished" ? Check : kind === "news" ? Info : ICONS[item.category ?? ""] ?? (critical ? AlertTriangle : Briefcase);
    const body = item.body ? cleanAlertBody(item.body) : "";
    const facts = [times > 1 ? `First seen ${ago(group.oldest.createdAt)}.` : "", kind === "work" && item.readBy ? `Seen by ${item.readBy}.` : "", kind === "finished" ? finishedBy(item) : ""].filter(Boolean).join(" ");
    const time = kind === "finished" ? ago(item.resolvedAt ?? item.createdAt) : kind === "work" && times === 1 && since(item.createdAt) !== "now" ? `waits ${since(item.createdAt)}` : ago(item.createdAt);
    return (
      <li key={item.id} className={styles.row} data-kind={kind} data-critical={critical || undefined} data-on={on || undefined} data-step={at ?? undefined} data-unread={(kind !== "finished" && group.members.some((m) => m.unread)) || undefined} data-news={kind === "news" ? group.members.map((m) => m.id).join() : undefined}>
        <div>
          <i className={styles.node}><Icon aria-hidden /></i>
          <button type="button" className={styles.head} aria-expanded={on} onClick={() => { setPicked(on ? null : item.id); if (!on && kind === "work") void markRead(group.members); }}>
            {critical && <span className={styles.hidden}>Critical: </span>}
            <span className={styles.title}>{alertTitle(item)}</span>
            {times > 1 && <em>{times} times</em>}
            <time dateTime={item.createdAt}>{time}</time>
          </button>
          <div className={styles.more} inert={!on}>
            <div>
              <p>{body}{body && facts ? " " : ""}{facts}</p>
              <span className={styles.acts}>
                <Link href={href} onClick={() => { if (kind !== "finished") void markRead(group.members); close(); }}>{alertStep(item, href !== MESSAGES)}<ArrowRight aria-hidden /></Link>
                {kind === "work" && !isPartnerSupport(item) && <button type="button" onClick={() => void finish(group)} disabled={Boolean(step)}><Check aria-hidden />{times > 1 ? `Done, all ${times}` : "Done"}</button>}
              </span>
            </div>
          </div>
        </div>
      </li>
    );
  };

  const title = finished ? "Finished" : !items ? (failed ? "Alerts did not load" : "Reading your alerts") : waiting ? `${waiting}${more ? "+" : ""} thing${waiting === 1 ? " needs" : "s need"} you` : "Nothing needs you";
  const under = finished ? "They leave after 7 days" : failed ? (items ? "This list may be old" : "Nothing is lost") : !items ? "" : sorted.news.length ? `${sorted.news.length} piece${sorted.news.length === 1 ? "" : "s"} of news` : "No other news";

  return (
    <div ref={root}>
      <button ref={bell} type="button" onClick={() => (open ? close() : show())} className={styles.bell} data-calm={(items && !waiting && !failed) || undefined} aria-expanded={open} aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"} title={open ? undefined : unread > 0 ? `${unread} unread` : "Notifications"}>
        <Bell aria-hidden />
        {unread > 0 && <span className={styles.dot} aria-hidden />}
      </button>
      {open && (
        <div ref={panel} role="dialog" aria-label="Notifications" tabIndex={-1} className={styles.panel}>
          <header>
            <div aria-live="polite"><b>{title}</b><small>{under}</small></div>
            <button type="button" onClick={() => { setFinished((v) => !v); setPicked(undefined); }} aria-pressed={finished} aria-label="Finished alerts" title="Finished alerts"><CheckCheck aria-hidden /></button>
            <button type="button" onClick={toggleSound} aria-label={sound ? "Turn sound off" : "Turn sound on"} title={sound ? "Sound is on" : "Sound is off"}>{sound ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}</button>
            <button type="button" onClick={() => { close(); bell.current?.focus(); }} aria-label="Close" title="Close"><X aria-hidden /></button>
          </header>
          {items && !finished && (waiting > 0 || sorted.news.length > 0) ? (
            <ul>
              {sorted.needs.map((group) => row(group, "work"))}
              {sorted.older.length > 0 && (
                <li className={styles.fold}><button type="button" onClick={() => setShowOlder((v) => !v)} aria-expanded={showOlder}><i className={styles.node}><ChevronDown aria-hidden /></i>{sorted.older.length} from more than a week ago</button></li>
              )}
              {showOlder && sorted.older.map((group) => row(group, "work"))}
              {sorted.news.length > 0 && waiting > 0 && <li className={styles.label}>News</li>}
              {sorted.news.map((group) => row(group, "news"))}
            </ul>
          ) : items && finished && sorted.finished.length ? (
            <ul>{sorted.finished.map((group) => row(group, "finished"))}</ul>
          ) : items && !failed ? (
            <p className={styles.clear}><i><Check aria-hidden /></i>{finished ? "Nothing finished in the last 7 days" : "All clear"}</p>
          ) : null}
          <footer>
            {failed ? <button type="button" onClick={() => void load()}>Try again</button> : <span />}
            <Link href={MESSAGES} onClick={close}>See all<ArrowRight aria-hidden /></Link>
          </footer>
        </div>
      )}
    </div>
  );
}
