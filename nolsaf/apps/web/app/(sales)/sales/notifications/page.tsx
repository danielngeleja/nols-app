"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Bell,
  Building2,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSignature,
  Mail,
  MailOpen,
  WalletCards,
} from "lucide-react";
import Link from "next/link";
import SalesShell from "@/components/SalesShell";
import apiClient from "@/lib/apiClient";
import SalesPageHeader from "@/components/sales/SalesPageHeader";

type NotificationItem = {
  id: number | string;
  title: string;
  body: string;
  createdAt: string;
  unread: boolean;
  meta?: { actionPath?: string; notificationKind?: string; action?: string } | null;
};

const pageSize = 20;

function getNotificationVisual(item: NotificationItem) {
  if (item.meta?.notificationKind === "event_hire_request") {
    return { icon: CalendarClock, iconClassName: "bg-teal-50 text-teal-800 ring-teal-100" };
  }
  if (item.meta?.notificationKind?.startsWith("long_stay_inspection_")) {
    return { icon: ClipboardCheck, iconClassName: "bg-emerald-50 text-emerald-700 ring-emerald-100" };
  }
  const content = `${item.title} ${item.body}`.toLowerCase();

  if (content.includes("agreement") || content.includes("contract")) {
    return {
      icon: FileSignature,
      iconClassName: "bg-violet-50 text-violet-700 ring-violet-100",
    };
  }

  if (content.includes("earning") || content.includes("payout") || content.includes("commission")) {
    return {
      icon: WalletCards,
      iconClassName: "bg-amber-50 text-amber-700 ring-amber-100",
    };
  }

  if (content.includes("property") || content.includes("attribution") || content.includes("lead")) {
    return {
      icon: Building2,
      iconClassName: "bg-sky-50 text-sky-700 ring-sky-100",
    };
  }

  return {
    icon: Bell,
    iconClassName: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  };
}

function formatNotificationDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("en-TZ", {
    timeZone: "Africa/Dar_es_Salaam",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default function SalesNotificationsPage() {
  const [tab, setTab] = useState<"unread" | "viewed">("unread");
  const [topic, setTopic] = useState<"all" | "hired-events">("all");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalUnread, setTotalUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setError("");
      try {
        const response = await apiClient.get("/api/sales/notifications", {
          params: { tab, page, pageSize, topic }, signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const nextTotal = Number(response.data?.total || 0);
        const lastPage = Math.max(1, Math.ceil(nextTotal / pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setItems(response.data?.items || []);
        setTotal(nextTotal);
        setTotalUnread(Number(response.data?.totalUnread || 0));
      } catch (cause: any) {
        if (!controller.signal.aborted) setError(cause?.response?.data?.error || "Could not load notifications.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [page, refresh, tab, topic]);

  useEffect(() => {
    const reload = () => setRefresh((current) => current + 1);
    window.addEventListener("sales-notification-arrived", reload);
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("sales-notification-arrived", reload);
      window.removeEventListener("focus", reload);
    };
  }, []);

  const markRead = async (item: NotificationItem) => {
    setMarkingId(String(item.id));
    try {
      await apiClient.post(`/api/sales/notifications/${item.id}/read`, {});
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setRefresh((current) => current + 1);
      // Let the sidebar and header badges update without waiting for their poll.
      window.dispatchEvent(new Event("sales-notifications-changed"));
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not update this notification.");
    } finally {
      setMarkingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <SalesShell>
      <div className="space-y-5">
        <SalesPageHeader
          icon={Bell}
          title="Notifications"
          description="Venue assignments, inspections and updates from your sales workspace."
        />

        {error && (
          <p className="m-0 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-2 shadow-[0_10px_30px_-26px_rgba(15,23,42,0.45)]">
          <div className="inline-flex rounded-xl bg-neutral-100 p-1" role="tablist" aria-label="Notification status">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "unread"}
              onClick={() => { if (tab !== "unread" || page !== 1) setLoading(true); setTab("unread"); setPage(1); }}
              className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition ${
                tab === "unread"
                  ? "bg-white text-emerald-800 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-800"
              }`}
            >
              <Mail className="h-4 w-4" />
              Unread
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                tab === "unread" ? "bg-emerald-100 text-emerald-800" : "bg-neutral-200 text-neutral-600"
              }`}>
                {totalUnread}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "viewed"}
              onClick={() => { if (tab !== "viewed" || page !== 1) setLoading(true); setTab("viewed"); setPage(1); }}
              className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition ${
                tab === "viewed"
                  ? "bg-white text-emerald-800 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-800"
              }`}
            >
              <MailOpen className="h-4 w-4" />
              Read
            </button>
          </div>
          <button
            type="button"
            aria-pressed={topic === "hired-events"}
            onClick={() => { setLoading(true); setTopic(topic === "all" ? "hired-events" : "all"); setPage(1); }}
            className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition ${topic === "hired-events" ? "border-teal-200 bg-teal-50 text-teal-900" : "border-neutral-200 text-neutral-700 hover:bg-neutral-50"}`}
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Hired events
          </button>
        </div>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_40px_-34px_rgba(15,23,42,0.55)]">
          <div className="flex items-center justify-between gap-4 border-b border-neutral-100 px-5 py-4 sm:px-6">
            <div>
              <h2 className="m-0 text-sm font-bold text-neutral-900">
                {topic === "hired-events" ? "Venue assignments and updates" : tab === "unread" ? "Unread notifications" : "Read notifications"}
              </h2>
            </div>
            {!loading && (
              <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-bold text-neutral-600">
                {total} total
              </span>
            )}
          </div>

          {loading ? (
            <div className="divide-y divide-neutral-100" aria-label="Loading notifications">
              {[0, 1, 2].map((placeholder) => (
                <div key={placeholder} className="grid animate-pulse grid-cols-[44px_minmax(0,1fr)] gap-4 px-5 py-5 sm:px-6">
                  <span className="h-11 w-11 rounded-xl bg-neutral-100" />
                  <div className="space-y-2.5">
                    <span className="block h-4 w-44 max-w-full rounded bg-neutral-100" />
                    <span className="block h-3 w-full rounded bg-neutral-100" />
                    <span className="block h-3 w-2/3 rounded bg-neutral-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="grid min-h-44 place-items-center px-6 py-8 text-center">
              <div>
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
                  {tab === "unread" ? <Check className="h-6 w-6" /> : <MailOpen className="h-6 w-6" />}
                </span>
                <p className="mb-0 mt-4 text-sm font-bold text-neutral-800">
                  {topic === "hired-events" ? `No ${tab === "unread" ? "unread" : "read"} Hired Events notifications` : tab === "unread" ? "You are all caught up" : "No read notifications yet"}
                </p>
                <p className="mb-0 mt-1 text-xs text-neutral-500">
                  {topic === "hired-events" && tab === "unread" ? "Venue requests assigned to you will appear here." : tab === "unread" ? "New sales workspace updates will appear here." : "Notifications move here after you mark them as read."}
                </p>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-neutral-100">
              {items.map((item) => {
                const visual = getNotificationVisual(item);
                const ItemIcon = visual.icon;
                const isMarking = markingId === String(item.id);
                const hiredEvent = item.meta?.notificationKind === "event_hire_request";
                const assignment = hiredEvent && item.meta?.action === "ASSIGN";
                const actionPath = item.meta?.actionPath;
                const actionHref = actionPath?.startsWith("/") && !actionPath.startsWith("//") ? actionPath : null;
                const actionLabel = hiredEvent ? (assignment ? "Review assignment" : "Open venue request")
                  : item.meta?.notificationKind?.startsWith("long_stay_inspection_") ? "Open inspection" : "View details";

                return (
                  <article
                    key={String(item.id)}
                    className={`grid grid-cols-[36px_minmax(0,1fr)] items-start gap-x-3 gap-y-2 border-l-2 px-3 py-3.5 transition-colors lg:grid-cols-[36px_minmax(0,1fr)_auto] sm:px-5 ${
                      item.unread ? "border-l-teal-600 bg-teal-50/35" : "border-l-transparent hover:bg-neutral-50/80"
                    }`}
                  >
                    <span className={`grid h-9 w-9 place-items-center rounded-lg ring-1 ${visual.iconClassName}`}>
                      <ItemIcon className="h-4 w-4" aria-hidden="true" />
                    </span>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-600">
                        {hiredEvent && <span className="font-semibold text-teal-800">Hired events</span>}
                        <time dateTime={item.createdAt}>{formatNotificationDate(item.createdAt)} EAT</time>
                      </div>
                      <h3 className="mb-0 mt-1 break-words text-sm font-bold text-neutral-900">{item.title}</h3>
                      <p className="mb-0 mt-0.5 break-words text-sm leading-snug text-neutral-600">{item.body}</p>
                    </div>

                    {(actionHref || item.unread) && (
                      <div className="col-start-2 flex flex-wrap items-center gap-2 lg:col-start-3 lg:row-start-1 lg:self-center">
                        {actionHref && (
                          <Link
                            href={actionHref}
                            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold no-underline transition hover:no-underline ${assignment && item.unread ? "bg-[#00645e] text-white hover:bg-[#004d48] hover:text-white" : "border border-neutral-200 bg-white text-teal-800 hover:bg-teal-50"}`}
                          >
                            {actionLabel}
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        )}
                        {item.unread && (
                          <button
                            type="button"
                            onClick={() => void markRead(item)}
                            disabled={markingId !== null}
                            aria-label={`Mark ${item.title} as read`}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-100 disabled:opacity-60"
                          >
                            <Check className={`h-4 w-4 ${isMarking ? "animate-pulse" : ""}`} aria-hidden="true" />
                            {isMarking ? "Updating" : "Mark read"}
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {totalPages > 1 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white px-3 py-2.5">
          <p className="m-0 text-xs text-neutral-500">
            Showing {total ? (page - 1) * pageSize + 1 : 0}&ndash;{Math.min(page * pageSize, total)} of {total}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setLoading(true); setPage(page - 1); }}
              disabled={page <= 1}
              className="grid h-9 w-9 place-items-center rounded-lg border border-neutral-200 bg-white text-neutral-600 transition hover:border-emerald-300 hover:text-emerald-800 disabled:pointer-events-none disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-16 text-center text-xs font-semibold text-neutral-600">{page} / {totalPages}</span>
            <button
              type="button"
              onClick={() => { setLoading(true); setPage(page + 1); }}
              disabled={page >= totalPages}
              className="grid h-9 w-9 place-items-center rounded-lg border border-neutral-200 bg-white text-neutral-600 transition hover:border-emerald-300 hover:text-emerald-800 disabled:pointer-events-none disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>}
      </div>
    </SalesShell>
  );
}
