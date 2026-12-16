"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarClock, ChevronLeft, ChevronRight, Loader2, RefreshCw } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { label, span } from "@/components/events/admin/eventAdmin";
import { Pill } from "@/components/events/admin/ui";
import { EVENT_TYPES } from "@/components/events/eventHireTypes";

type View = "open" | "closed";
type Assignment = {
  reference: string;
  propertyTitle: string;
  eventType: string;
  people: number;
  startsAt: string;
  endsAt: string;
  status: string;
  confirmationVia: string | null;
  partnerAccepted: boolean;
};
type Assignments = { requests: Assignment[]; openCount: number; closedCount: number; page: number; pageSize: number; paymentsEnabled: boolean };

export function usePartnerHiredEvents(partner: { id: number } | null) {
  const [selection, setSelection] = useState<{ partnerId?: number; view: View; page: number }>();
  const [result, setResult] = useState<{ partnerId: number; key: string; data?: Assignments; error?: string }>();
  const [refresh, setRefresh] = useState(0);
  const partnerId = partner?.id;
  const selected = selection?.partnerId === partnerId ? selection : undefined;
  const view = selected?.view ?? "open";
  const page = selected?.page ?? 1;
  const key = `${view}:${page}`;
  const current = result?.partnerId === partnerId ? result : undefined;
  const visible = current?.key === key ? current : undefined;

  useEffect(() => {
    if (!partner) return;
    const controller = new AbortController();
    apiClient.get<Assignments>(`/api/admin/event-requests/assignment/partners/${partner.id}/requests`, {
      params: { view, page }, signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ partnerId: partner.id, key, data });
    }).catch((error) => {
      if (controller.signal.aborted) return;
      const message = error?.response?.status === 404 && error?.response?.data?.code !== "PARTNER_NOT_FOUND"
        ? "Event date requests are currently unavailable."
        : error?.response?.data?.error || "Could not load this partner’s venue requests.";
      setResult({ partnerId: partner.id, key, error: message });
    });
    return () => controller.abort();
  }, [key, page, partner, refresh, view]);

  return {
    view, visible, counts: current?.data,
    select: (nextView: View, nextPage = 1) => setSelection({ partnerId, view: nextView, page: nextPage }),
    reload: () => { setResult(undefined); setRefresh((current) => current + 1); },
  };
}

const nextStep = (row: Assignment, paymentsEnabled: boolean) => {
  switch (row.status) {
    case "WAITING_OWNER": return row.partnerAccepted ? "Partner checks with owner" : "Partner accepts assignment";
    case "OWNER_CONFIRMED": return row.confirmationVia === "PARTNER_CALL" ? "NoLSAF verifies owner callback"
      : row.partnerAccepted ? "Partner approves availability" : "Partner accepts assignment";
    case "READY_TO_PAY": return paymentsEnabled ? "Client completes checkout" : "Online checkout unavailable";
    case "PAYMENT_PENDING": return "Payment verification";
    case "PAYMENT_REVIEW": return "NoLSAF reviews payment";
    default: return null;
  }
};

const control = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-40";

export default function PartnerHiredEvents({ state, onOpen }: { state: ReturnType<typeof usePartnerHiredEvents>; onOpen: () => void }) {
  const { view, visible, counts, select, reload } = state;
  const data = visible?.data;
  const total = data ? view === "open" ? data.openCount : data.closedCount : 0;
  const pages = data ? Math.ceil(total / data.pageSize) : 0;

  return (
    <section aria-labelledby="partner-event-assignments" className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-teal-50 text-teal-800"><CalendarClock size={17} aria-hidden /></span>
          <div>
            <h3 id="partner-event-assignments" className="m-0 text-sm font-bold text-neutral-900">Hired events</h3>
            <p className="m-0 text-xs text-neutral-600">Venue requests assigned to this partner</p>
          </div>
        </div>
        <button type="button" onClick={reload} disabled={!visible} className={control}><RefreshCw size={13} aria-hidden /> Refresh</button>
      </header>

      <div className="flex gap-4 border-0 border-b border-t border-solid border-neutral-100 px-4" aria-label="Assignment status">
        {(["open", "closed"] as const).map((filter) => (
          <button key={filter} type="button" aria-pressed={view === filter} onClick={() => select(filter)} className={`inline-flex min-h-10 items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent px-1 text-xs font-semibold ${view === filter ? "border-teal-700 text-teal-800" : "border-transparent text-neutral-600 hover:text-neutral-900"}`}>
            {filter === "open" ? "Open" : "Closed"}
            {counts && <span className="rounded bg-neutral-100 px-1.5 py-0.5 tabular-nums text-neutral-700">{filter === "open" ? counts.openCount : counts.closedCount}</span>}
          </button>
        ))}
      </div>

      {!visible ? (
        <p className="m-0 flex items-center gap-2 px-4 py-5 text-sm text-neutral-600" role="status"><Loader2 size={15} className="animate-spin" aria-hidden /> Loading assignments</p>
      ) : visible.error ? (
        <p className="m-0 px-4 py-5 text-sm text-neutral-700" role="alert">{visible.error}</p>
      ) : !data?.requests.length ? (
        <p className="m-0 px-4 py-5 text-sm text-neutral-600">No {view} venue assignments for this partner.</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
          {data.requests.map((row) => {
            const step = nextStep(row, data.paymentsEnabled);
            const occasion = EVENT_TYPES.find((type) => type.key === row.eventType)?.label ?? label(row.eventType);
            return (
              <li key={row.reference}>
                <Link href={`/admin/event-hire/requests?request=${encodeURIComponent(row.reference)}`} onNavigate={onOpen}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 text-neutral-900 no-underline hover:bg-teal-50/60 hover:no-underline focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-teal-700 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <p className="m-0 break-words text-sm font-semibold text-neutral-900">{row.propertyTitle}</p>
                    <p className="m-0 mt-0.5 text-xs text-neutral-600">{occasion} · {row.people} {row.people === 1 ? "guest" : "guests"}</p>
                  </div>
                  <p className="col-start-1 row-start-2 m-0 min-w-0 text-xs tabular-nums text-neutral-600 md:col-start-2 md:row-start-1">{span(row.startsAt, row.endsAt)} EAT</p>
                  <div className="col-start-1 row-start-3 md:col-start-3 md:row-start-1">
                    <Pill status={row.status}>{label(row.status)}</Pill>
                    {row.partnerAccepted && <p className="m-0 mt-1 text-xs text-neutral-600">Accepted by partner</p>}
                    {step && <p className="m-0 mt-0.5 text-xs font-semibold text-teal-800">{step}</p>}
                  </div>
                  <span className="col-start-2 row-start-1 inline-flex min-h-8 items-center gap-1 rounded-md bg-teal-50 px-2 text-xs font-semibold text-teal-900 md:col-start-4">Open request <ArrowUpRight size={13} aria-hidden /></span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {data && pages > 1 && (
        <footer className="flex items-center justify-between gap-2 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 text-xs text-neutral-600">
          <span>Page {data.page} of {pages}</span>
          <div className="flex gap-1.5">
            <button type="button" className={control} aria-label="Previous page" disabled={data.page <= 1} onClick={() => select(view, data.page - 1)}><ChevronLeft size={15} /></button>
            <button type="button" className={control} aria-label="Next page" disabled={data.page >= pages} onClick={() => select(view, data.page + 1)}><ChevronRight size={15} /></button>
          </div>
        </footer>
      )}
    </section>
  );
}
