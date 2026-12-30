"use client";

/**
 * Ask NoLSAF (docs/LONG_STAY_RENTALS.md section 13). Tenants' questions about
 * long-stay homes, and requests to visit one with a Sales Partner. NoLSAF is
 * the bridge: staff may call the landlord for an answer, but the tenant only
 * ever hears from NoLSAF until the booking is paid.
 */
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import AdminNotificationTarget from "@/components/longStay/AdminNotificationTarget";
import { CalendarClock, CheckCircle2, Inbox, Loader2, Lock, MessageCircleQuestion, Phone, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import SalesCard, { Dot, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import TablePagination from "@/components/TablePagination";

type View = "open" | "answered" | "closed";
type Item = {
  ref: string;
  kind: "QUESTION" | "VISIT";
  text: string;
  slots: string[];
  status: "OPEN" | "ANSWERED" | "CLOSED";
  answer: string | null;
  answeredAt: string | null;
  visitAt: string | null;
  partnerCode: string | null;
  home: { title: string | null; area: string };
  landlord: { name: string | null; phone: string | null };
  tenant: { name: string | null; phone: string | null };
  createdAt: string;
};
type EnquiryPage = { items: Item[]; openCount: number; pagination: { page: number; pageSize: number; total: number } };
const STATUS: Record<Item["status"], { label: string; tone?: "good" | "held" }> = {
  OPEN: { label: "Waiting", tone: "held" }, ANSWERED: { label: "Answered", tone: "good" }, CLOSED: { label: "Closed" },
};
const fieldClass = "mt-1 block min-h-9 w-full min-w-0 rounded-md border border-solid border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15";

function eat(iso: string | null) {
  return iso ? `${new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : "";
}

export default function LongStayEnquiriesPage() {
  const target = useSearchParams()?.get("ref");
  return <EnquiryQueue key={target ?? ""} target={target} />;
}

function EnquiryQueue({ target }: { target: string | null | undefined }) {
  const [view, setView] = useState<View>("open");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<EnquiryPage | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const openedFromNotification = useRef(false);

  function refresh() {
    setLoading(true);
    setError("");
    setVersion((current) => current + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    void apiClient.get<EnquiryPage>("/api/admin/long-stay/enquiries", { params: { view, page, ref: target }, signal: controller.signal })
      .then(({ data: result }) => {
        if (controller.signal.aborted) return;
        setData(result);
        if (target && result.items[0] && !openedFromNotification.current) {
          openedFromNotification.current = true;
          setSelected(result.items[0]);
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError?.response?.data?.error || "Could not load enquiries.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [view, page, version, target]);
  const openCount = data?.openCount;

  return (
    <div className="w-full min-w-0">
      <SalesCard<View> title="Ask NoLSAF" says="Tenants' questions about long-stay homes, and visits with a Sales Partner." onRefresh={refresh} loading={loading}
        tabs={target ? undefined : [
          { key: "open", label: "Waiting", Icon: Inbox, count: openCount },
          { key: "answered", label: "Answered", Icon: CheckCircle2 },
          { key: "closed", label: "Closed", Icon: MessageCircleQuestion },
        ]}
        tab={view} onTab={(next) => { if (next !== view) { setPage(1); setView(next); setLoading(true); setError(""); setNotice(""); } }}>
        <Note text={error} bad onClose={() => setError("")} />
        <Note text={notice} onClose={() => setNotice("")} />
        {target ? <div className={css.inset}><AdminNotificationTarget href="/admin/long-stay/enquiries">Enquiry from Notifications</AdminNotificationTarget></div> : null}
        <SalesLead label="Waiting for an answer" big={openCount == null ? "Counting" : openCount ? `${openCount} to answer` : "All answered"} warm={Boolean(openCount)}
          says={openCount ? "The tenant only hears from NoLSAF, so they wait for you." : "New questions show here as tenants ask them."}>
          {!target && view === "open" && data?.items[0] ? <button type="button" className={pay.go} onClick={() => { setNotice(""); setSelected(data.items[0]); }}>Answer {data.items.length > 1 ? "the next one" : "it"}</button> : null}
        </SalesLead>
        <section className={pay.part} aria-label="Enquiry queue" aria-busy={loading}>
          {loading ? <Waiting label="Loading enquiries" /> : data?.items.length ? (
            <>
              <div className={css.scroll} data-sheet>
                <table>
                  <thead><tr><th>Home and enquiry</th><th>Tenant</th><th>Status</th><th>Received</th></tr></thead>
                  <tbody>
                    {data.items.map((item) => {
                      const Icon = item.kind === "VISIT" ? CalendarClock : MessageCircleQuestion;
                      const title = item.home.title || "Long-stay home", show = () => { setNotice(""); setSelected(item); };
                      return (
                        <tr key={item.ref} data-open-row onClick={show}>
                          <td data-wide><div className={css.name}><i data-held={item.status === "OPEN" || undefined} data-off={item.status === "CLOSED" || undefined} aria-hidden><Icon /></i><div><button type="button" aria-haspopup="dialog">{title}</button><small className="line-clamp-2">{item.kind === "VISIT" ? "Visit" : "Question"}: {item.text}</small></div></div></td>
                          <td data-name="Tenant">{item.tenant.name || "Tenant"}</td>
                          <td data-name="Status"><StatusBadge status={item.status} />{item.status === "ANSWERED" && item.visitAt ? <small>Visit {eat(item.visitAt)}</small> : null}</td>
                          <td data-name="Received"><time dateTime={item.createdAt}>{eat(item.createdAt)}</time></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {data.pagination.total > data.pagination.pageSize ? <div className={css.pages}><TablePagination {...data.pagination} onPageChange={(next) => { setPage(next); setLoading(true); setError(""); }} /></div> : null}
            </>
          ) : error ? null : <p className={css.empty}><b>{target ? "Enquiry unavailable" : view === "open" ? "Nobody is waiting" : "Nothing here yet"}</b>{target ? "It may have been removed." : view === "open" ? "Answered questions are in the next tab." : "Pick another tab above."}</p>}
        </section>
      </SalesCard>
      {selected && <EnquiryCard key={selected.ref} item={selected} onDismiss={() => setSelected(null)} onChanged={(message) => { setNotice(message); refresh(); window.dispatchEvent(new Event("nols:admin-long-stay-queue-change")); }} />}
    </div>
  );
}

function StatusBadge({ status }: { status: Item["status"] }) {
  return <Dot tone={STATUS[status].tone}>{STATUS[status].label}</Dot>;
}

function EnquiryCard({ item, onDismiss, onChanged }: { item: Item; onDismiss: () => void; onChanged: (message: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal(); }, []);
  const [answer, setAnswer] = useState(item.answer ?? "");
  const [visitSlot, setVisitSlot] = useState(item.visitAt ?? "");
  const [partnerCode, setPartnerCode] = useState(item.partnerCode ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const post = async (path: "answer" | "close", body: unknown) => {
    setBusy(path);
    setError("");
    try {
      await apiClient.post(`/api/admin/long-stay/enquiries/${encodeURIComponent(item.ref)}/${path}`, body);
      dialog.current?.close();
      onChanged(path === "close" ? "Enquiry closed." : item.status === "ANSWERED" ? "Answer updated." : "Answer sent.");
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || "Could not save.");
    } finally {
      setBusy(null);
    }
  };

  const btn = "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 [font-family:inherit]";
  const Icon = item.kind === "VISIT" ? CalendarClock : MessageCircleQuestion;

  return (
    <dialog ref={dialog} onClose={onDismiss} onCancel={(event) => { if (busy) event.preventDefault(); }} aria-labelledby="enquiry-title"
      className="fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-[46rem] overflow-hidden rounded-lg border border-solid border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45">
      <div className="flex max-h-[inherit] min-w-0 flex-col">
        <header className="flex shrink-0 items-start gap-3 border-0 border-b border-solid border-[#dfebe7] bg-white p-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-[#02665e]/10 text-[#02665e]"><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 id="enquiry-title" className="m-0 break-words text-base font-bold text-slate-950">{item.home.title || "Long-stay home"}</h2>
              <StatusBadge status={item.status} />
            </div>
            <p className="m-0 mt-1 text-xs text-slate-600">{item.home.area || (item.kind === "VISIT" ? "Visit request" : "Question")}</p>
          </div>
          <button type="button" aria-label="Dismiss enquiry details" onClick={() => dialog.current?.close()} disabled={busy !== null}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md border border-solid border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"><X className="size-4" aria-hidden /></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-y-contain">
          <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.55fr)]">
            <section className="min-w-0 rounded-md bg-slate-50 p-3">
              <h3 className="m-0 text-sm font-semibold text-slate-900">{item.kind === "VISIT" ? "Visit request" : "Tenant question"}</h3>
              <p className="m-0 mt-1 text-xs text-slate-600">Received <time dateTime={item.createdAt}>{eat(item.createdAt)}</time></p>
              <p className="m-0 mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{item.text}</p>
              {item.slots.length > 0 && <ul aria-label="Suggested visit times" className="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0">{item.slots.map((slot) => <li key={slot} className="rounded border border-solid border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700"><time dateTime={slot}>{eat(slot)}</time></li>)}</ul>}
            </section>
            <dl aria-label="Contact details" className="m-0 min-w-0 divide-y divide-slate-100 rounded-md border border-solid border-slate-200">
              <Contact label="Tenant" person={item.tenant} />
              <Contact label="Landlord" person={item.landlord} privateContact />
            </dl>
          </div>
          {item.status !== "CLOSED" ? (
            <div className="space-y-2 border-0 border-t border-solid border-slate-100 px-4 py-3">
              <label htmlFor={`a-${item.ref}`} className="block text-sm font-semibold text-slate-900">Reply to tenant</label>
              <p id="enquiry-reply-help" className="m-0 text-xs text-slate-600">The tenant sees this reply. Keep the landlord&apos;s contact details private.</p>
              {item.answeredAt && <p className="m-0 text-xs text-slate-500">Last answered <time dateTime={item.answeredAt}>{eat(item.answeredAt)}</time></p>}
              <textarea id={`a-${item.ref}`} aria-describedby="enquiry-reply-help" value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={1000} disabled={busy !== null}
                className={`${fieldClass} box-border min-h-24 resize-y py-2 [font-family:inherit]`} />
              {item.kind === "VISIT" ? (
                <div className="grid items-end gap-2 sm:grid-cols-2">
                  <label className="block min-w-0 text-xs font-semibold text-slate-700">Agreed time
                    <select value={visitSlot} disabled={busy !== null} onChange={(e) => setVisitSlot(e.target.value)} className={`${fieldClass} font-normal`}>
                      <option value="">Choose one the tenant suggested</option>
                      {item.visitAt && !item.slots.includes(item.visitAt) && <option value={item.visitAt}>{eat(item.visitAt)}</option>}
                      {item.slots.map((s) => <option key={s} value={s}>{eat(s)}</option>)}
                    </select>
                  </label>
                  <label className="block min-w-0 text-xs font-semibold text-slate-700">Sales Partner code
                    <input value={partnerCode} disabled={busy !== null} onChange={(e) => setPartnerCode(e.target.value.toUpperCase())} placeholder="NSA-DAR-0042" maxLength={30}
                      className={`${fieldClass} font-mono font-normal`} />
                  </label>
                </div>
              ) : null}
              {error ? <p role="alert" className="m-0 rounded-md bg-rose-50 px-2.5 py-2 text-xs text-rose-800">{error}</p> : null}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
                <button type="button" disabled={busy !== null} onClick={() => post("close", {})} className={`${btn} border border-solid border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}>{busy === "close" ? "Closing…" : "Close enquiry"}</button>
                <button type="button" disabled={answer.trim().length < 5 || busy !== null || (item.kind === "VISIT" && Boolean(visitSlot) !== Boolean(partnerCode.trim()))}
                  onClick={() => post("answer", { answer: answer.trim(), visitAt: item.kind === "VISIT" && visitSlot ? visitSlot : null, partnerCode: item.kind === "VISIT" && partnerCode.trim() ? partnerCode.trim() : null })}
                  className={`${btn} border-0 bg-[#02665e] text-white hover:bg-[#014e47]`}>
                  {busy === "answer" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}{item.status === "ANSWERED" ? "Update answer" : "Send answer"}
                </button>
              </div>
            </div>
          ) : item.answer || item.visitAt ? (
            <div className="space-y-1 border-0 border-t border-solid border-slate-100 px-4 py-3 text-sm text-slate-700">
              {item.answer && <p className="m-0 whitespace-pre-wrap break-words"><strong>Reply to tenant</strong><br />{item.answer}</p>}
              {item.visitAt && <p className="m-0"><strong>Agreed visit</strong> <time dateTime={item.visitAt}>{eat(item.visitAt)}</time>{item.partnerCode && ` · ${item.partnerCode}`}</p>}
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}

function Contact({ label, person, privateContact }: { label: string; person: Item["tenant"]; privateContact?: boolean }) {
  return (
    <div className="px-3 py-2.5">
      <dt className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-600">
        {label}{privateContact && <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 text-amber-900"><Lock className="size-3" aria-hidden />NoLSAF only</span>}
      </dt>
      <dd className="m-0 mt-1 break-words text-sm font-semibold text-slate-900">{person.name || "Name unavailable"}</dd>
      {person.phone && <dd className="m-0 mt-0.5"><a href={`tel:${person.phone}`} className="inline-flex items-center gap-1 text-xs font-semibold text-[#02665e] no-underline hover:underline"><Phone className="size-3.5 shrink-0" aria-hidden />{person.phone}</a></dd>}
    </div>
  );
}
