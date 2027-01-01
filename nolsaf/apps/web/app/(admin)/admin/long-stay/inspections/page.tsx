"use client";

/**
 * Long-stay home inspections (docs/LONG_STAY_RENTALS.md section 13).
 * No long-stay home goes live without a NoLSAF Sales Partner's on-site check.
 * Assign a partner (not the owner, not the partner who brought the home in),
 * then review the report: PASS for a year, FAIL, or REDO with no fee.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import AdminNotificationTarget from "@/components/longStay/AdminNotificationTarget";
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, ClipboardCheck, Clock3, Loader2, MapPin, Phone, UserRoundCheck, X, XCircle } from "lucide-react";
import { InspectionHistory, type Visit } from "@/components/longStay/InspectionHistory";
import apiClient from "@/lib/apiClient";
import SalesCard, { Dot, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import TablePagination from "@/components/TablePagination";
import InspectionReportReview, { type InspectionCheck, type InspectionPoint, type InspectionReport } from "@/components/admin/properties/InspectionReportReview";

type View = "todo" | "review" | "passed" | "failed";
type SortKey = "property" | "landlord" | "partner" | "status" | "date";
type Sort = { key: SortKey; direction: "asc" | "desc" };
type QueueRow = {
  correctionCount?: number;
  followUp?: string | null;
  ref: string;
  status: "REQUESTED" | "INVITED" | "ASSIGNED" | "SUBMITTED" | "PASSED" | "FAILED" | "CANCELLED";
  reason: string;
  home: { title: string | null; area: string; hasPin: boolean };
  landlord: { name: string | null };
  partner: { code: string; name: string | null } | null;
  assignedAt: string | null;
  dueBy: string | null;
  overdue: boolean;
  submittedAt: string | null;
  reviewedAt: string | null;
  validUntil: string | null;
  current: boolean;
  createdAt: string;
};
type Item = QueueRow & {
  history: Visit[];
  candidates: { code: string; name: string | null; region: string | null; territory: string | null; openVisits: number; assigned: boolean }[];
  landlord: { name: string | null; phone: string | null };
  pin: InspectionPoint | null;
  report: InspectionReport | null;
  reviewNote: string | null;
  feeAmount: number | null;
};
type Data = { counts: Record<View, number>; items: QueueRow[]; pagination: { page: number; pageSize: number; total: number }; inspectionRequiredForApproval?: boolean };
type Detail = { item: Item; checklist: InspectionCheck[] };
const dateColumns = {
  todo: { label: "Requested", field: "createdAt" },
  review: { label: "Submitted", field: "submittedAt" },
  passed: { label: "Valid until", field: "validUntil" },
  failed: { label: "Reviewed", field: "reviewedAt" },
} as const;

const STOPS: Array<{ key: View; label: string; Icon: typeof Clock3; held?: boolean; strong?: boolean; tone?: "bad" }> = [
  { key: "todo", label: "To assign or visit", Icon: Clock3, held: true },
  { key: "review", label: "To review", Icon: ClipboardCheck, held: true },
  { key: "passed", label: "Passed", Icon: CheckCircle2, strong: true },
  { key: "failed", label: "Failed", Icon: XCircle, tone: "bad" },
];

function eat(iso: string | null) {
  return iso ? `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : "";
}
function day(iso: string | null) {
  return iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
}

function statusOf(item: QueueRow): { label: string; dot?: "good" | "held" | "bad" | "moving"; date: string | null; dateLabel: string } {
  switch (item.status) {
    case "REQUESTED": return { label: "Unassigned", dot: "held", date: item.createdAt, dateLabel: "Requested" };
    case "INVITED": return { label: "Invited, awaiting reply", dot: "moving", date: item.dueBy, dateLabel: "Reply by" };
    case "ASSIGNED": return item.overdue
      ? { label: "Visit overdue", dot: "bad", date: item.dueBy, dateLabel: "Was due" }
      : { label: "Visit pending", dot: "moving", date: item.dueBy, dateLabel: "Due" };
    case "SUBMITTED": return { label: "Ready for review", dot: "held", date: item.submittedAt, dateLabel: "Submitted" };
    case "PASSED": return item.current
      ? { label: "Passed", dot: "good", date: item.validUntil, dateLabel: "Valid to" }
      : { label: "Expired", date: item.validUntil, dateLabel: "Expired" };
    case "FAILED": return { label: "Failed", dot: "bad", date: item.reviewedAt, dateLabel: "Reviewed" };
    case "CANCELLED": return { label: "Cancelled", date: null, dateLabel: "" };
  }
}

export default function LongStayInspectionsPage() {
  const params = useSearchParams();
  const target = params?.get("ref");
  const view = params?.get("view") === "review" ? "review" : "todo";
  return <InspectionQueue key={`${view}:${target ?? ""}`} target={target} initialView={view} chosen={Boolean(target || params?.get("view"))} />;
}

function InspectionQueue({ target, initialView, chosen }: { target: string | null | undefined; initialView: View; chosen: boolean }) {
  const [view, setView] = useState<View>(initialView);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<Sort | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [selected, setSelected] = useState<QueueRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const openedFromNotification = useRef(false);
  const looked = useRef(chosen);
  const sortKey = sort?.key ?? "date";
  const sortDirection = sort?.direction ?? (view === "todo" ? "asc" : "desc");
  const dateColumn = dateColumns[view];
  const columns: Array<{ key: SortKey; label: string }> = [
    { key: "property", label: "Property" }, { key: "landlord", label: "Landlord" }, { key: "partner", label: "Sales Partner" },
    { key: "status", label: "Status" }, { key: "date", label: dateColumn.label },
  ];

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await apiClient.get<Data>("/api/admin/long-stay/inspections", { params: { view, page, sort: sortKey, direction: sortDirection, ref: target }, signal: controller.signal });
      if (controller.signal.aborted) return;
      setData(response.data);
      if (target && response.data.items[0] && !openedFromNotification.current) {
        openedFromNotification.current = true;
        setSelected(response.data.items[0]);
      }
    } catch (requestError: any) {
      if (!controller.signal.aborted) setError(requestError?.response?.data?.error || "Could not load inspections.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [view, page, sortKey, sortDirection, target]);
  useEffect(() => { void load(); return () => request.current?.abort(); }, [load]);

  const counts = data?.counts;
  const count = (key: View) => counts?.[key] ?? 0;
  const todo = count("todo"), review = count("review");
  function show(next: View) {
    if (next === view) return;
    setPage(1);
    setData((current) => current ? { ...current, items: [], pagination: { ...current.pagination, page: 1, total: 0 } } : null);
    setLoading(true);
    setView(next);
  }
  // Open where there is something to see.
  useEffect(() => {
    if (!counts || looked.current) return;
    looked.current = true;
    const first = (["review", "todo", "passed", "failed"] as View[]).find((key) => counts[key] > 0);
    if (first) show(first);
    // Once, on the first answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counts]);
  function changeSort(key: SortKey) {
    setPage(1);
    setLoading(true);
    setSort({ key, direction: key === sortKey && sortDirection === "asc" ? "desc" : "asc" });
  }

  return (
    <div className="w-full min-w-0">
      <SalesCard title="Inspections" says="A Sales Partner visits each long-stay home; NoLSAF checks the report." onRefresh={() => void load()} loading={loading}>
        <Note text={error} bad onClose={() => setError("")} />
        {target ? <div className={css.inset}><AdminNotificationTarget href={`/admin/long-stay/inspections?view=${view}`}>Inspection from Notifications</AdminNotificationTarget></div> : (
          <>
            <SalesLead label="Home visits" big={!counts ? "Counting" : review ? `${review} to review` : todo ? `${todo} to assign or visit` : "Nothing waits"}
              says={data?.inspectionRequiredForApproval === true ? "A home needs a current pass before it is approved or reserved."
                : data?.inspectionRequiredForApproval === false ? "A home can be approved while its visit is pending. It needs a pass before anyone reserves it."
                : "Assign Sales Partners and review their reports."}>
              {review && view !== "review" ? <button type="button" className={pay.go} onClick={() => show("review")}>Review {review > 1 ? "the reports" : "the report"}</button> : null}
            </SalesLead>
            <MoneyLine<View> label="Where every visit stands" open={count(view) ? view : null} onOpen={(key) => { if (key) show(key); }}
              stops={STOPS.map((stop) => ({ ...stop, amount: count(stop.key), count: count(stop.key) }))} />
          </>
        )}
        <section className={pay.part} aria-label="Inspection queue" aria-busy={loading}>
          <div className={css.bar}><h2>{target ? "This visit" : STOPS.find((stop) => stop.key === view)?.label}</h2><span>{data?.pagination.total ?? ""}</span></div>
          {loading && !data?.items.length ? <Waiting label="Loading inspections" /> : data?.items.length ? (
            <>
              <div className={css.scroll} data-sheet>
                <table>
                  <thead><tr>
                    {columns.map(({ key, label }) => {
                      const active = key === sortKey;
                      const Indicator = !active ? ArrowUpDown : sortDirection === "asc" ? ArrowUp : ArrowDown;
                      return <th key={key} scope="col" aria-sort={active ? sortDirection === "asc" ? "ascending" : "descending" : undefined}><button type="button" onClick={() => changeSort(key)}>{label}<Indicator aria-hidden /></button></th>;
                    })}
                  </tr></thead>
                  <tbody>
                    {data.items.map((item) => {
                      const status = statusOf(item), rowDate = item[dateColumn.field];
                      return (
                        <tr key={item.ref} data-open-row onClick={() => setSelected(item)}>
                          <td data-wide><div className={css.name}><i data-held={status.dot === "held" || status.dot === "bad" || undefined} aria-hidden><MapPin /></i><div><button type="button" aria-haspopup="dialog">{item.home.title || "Long-stay home"}</button><small>{item.home.area || "No area"}</small></div></div></td>
                          <td data-name="Landlord">{item.landlord.name || "Not set"}</td>
                          <td data-name="Sales Partner">{item.partner ? <>{item.partner.name || "Assigned partner"}<small>{item.partner.code}</small></> : "Nobody yet"}</td>
                          <td data-name="Status">
                            <Dot tone={status.dot}>{status.label}</Dot>
                            {item.status === "FAILED" ? <small>{item.followUp ? `Follow-up: ${item.followUp.toLowerCase()}` : item.correctionCount ? "Corrections submitted" : "Review for reinspection"}</small> : item.reason === "REINSPECTION" ? <small>Reinspection</small> : null}
                            {(item.status === "ASSIGNED" || item.status === "INVITED") && item.dueBy ? <small data-bad={item.overdue || undefined}>{status.dateLabel} {eat(item.dueBy)}</small> : null}
                          </td>
                          <td data-name={dateColumn.label}>{rowDate ? <time dateTime={rowDate}>{rowDate.length === 10 ? day(rowDate) : eat(rowDate)}</time> : "Not yet"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {data.pagination.total > data.pagination.pageSize ? <div className={css.pages}><TablePagination {...data.pagination} disabled={loading} onPageChange={setPage} /></div> : null}
            </>
          ) : error ? null : <p className={css.empty}><b>{target ? "Inspection unavailable" : view === "todo" ? "No homes waiting" : view === "review" ? "No reports to review" : "Nothing here yet"}</b>{target ? "It may have been removed." : "A visit opens when a landlord submits a long-stay home."}</p>}
        </section>
      </SalesCard>
      {selected ? <InspectionDialog key={selected.ref} row={selected} onClose={() => setSelected(null)} onChanged={() => { window.dispatchEvent(new Event("nols:admin-long-stay-queue-change")); return load(); }} /> : null}
    </div>
  );
}

function InspectionDialog({ row, onClose, onChanged }: { row: QueueRow; onClose: () => void; onChanged: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [activeRef, setActiveRef] = useState(row.ref);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const reload = () => { setDetail(null); setError(""); setVersion((value) => value + 1); };
  useEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    void apiClient.get<Detail>(`/api/admin/long-stay/inspections/${encodeURIComponent(activeRef)}`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setDetail(data); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure?.response?.data?.error || "Could not load inspection details."); });
    return () => controller.abort();
  }, [activeRef, version]);

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="inspection-dialog-title"
      className="fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-[72rem] overflow-hidden rounded-lg border border-solid border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45">
      <div className="flex max-h-[inherit] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-0 border-b border-solid border-slate-200 bg-white px-4 py-2.5">
          <h2 id="inspection-dialog-title" className="m-0 text-base font-semibold">Inspection details</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close inspection details"
            className="grid size-8 cursor-pointer place-items-center rounded-md border border-solid border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><X className="size-4" aria-hidden /></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-y-contain [scrollbar-color:#86a89f_#edf3f1] [scrollbar-gutter:stable]">
          {detail ? <InspectionCard key={detail.item.ref} onView={ref => {
            setActiveRef(ref);
            reload();
            onChanged();
            dialog.current?.querySelector(".overflow-y-auto")?.scrollTo(0,0);
          }} item={detail.item} checklist={detail.checklist} onChanged={() => { reload(); onChanged(); }} /> : error ? (
            <div className="p-4"><p role="alert" className="m-0 text-sm text-red-700">{error}</p><button type="button" onClick={reload} className="mt-2 min-h-8 cursor-pointer rounded-md border border-solid border-slate-200 bg-white px-2.5 text-sm font-semibold text-[#02665e] hover:bg-slate-50">Try again</button></div>
          ) : <p role="status" className="m-0 p-4 text-sm text-slate-600">Loading inspection details</p>}
        </div>
      </div>
    </dialog>
  );
}

function InspectionCard({ item, checklist, onChanged, onView }: { onView: (ref: string) => void; item: Item; checklist: InspectionCheck[]; onChanged: () => void }) {
  const visit = item.history.find(v => v.ref === item.ref);
  const previous = item.history.find(v => v.ref === visit?.parent)?.partner;
  const [partnerCode, setPartnerCode] = useState(item.partner?.code ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const post = async (key: string, path: string, body: unknown) => {
    setBusy(key);
    setError("");
    try {
      await apiClient.post(`/api/admin/long-stay/inspections/${encodeURIComponent(item.ref)}/${path}`, body);
      onChanged();
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || "Could not save.");
    } finally {
      setBusy(null);
    }
  };

  const r = item.report;
  const status = statusOf(item);
  const canReview = item.status === "SUBMITTED" && Boolean(r);
  const btn = "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 [font-family:inherit]";

  return (
    <article className="bg-white">
      <div className="flex flex-wrap items-start gap-3 p-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-[#02665e]/10 text-[#02665e]"><MapPin className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-[15px] font-bold text-slate-900">{item.home.title || "Long-stay home"}</p>
          <p className="m-0 mt-0.5 text-[13px] text-slate-500">
            {item.home.area}{!item.home.hasPin ? " · no map pin" : ""} · {visit?.reason === "REINSPECTION" ? "reinspection" : item.reason === "RELISTED" ? "relisted" : item.reason === "AFTER_DISPUTE" ? "after an upheld complaint" : item.reason === "YEARLY" ? "yearly check" : "first inspection"}
          </p>
          <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-slate-600">
            <span>Landlord: {item.landlord.name || "-"}</span>
            {item.landlord.phone ? <a href={`tel:${item.landlord.phone}`} className="inline-flex items-center gap-1 text-[#02665e] no-underline"><Phone className="h-3.5 w-3.5" />{item.landlord.phone}</a> : null}
            {item.partner ? <span className="inline-flex items-center gap-1"><UserRoundCheck className="h-3.5 w-3.5 text-slate-400" />{item.partner.name || "Partner"} ({item.partner.code})</span> : null}
          </p>
        </div>
        <div className="text-right text-[12px]">
          <Dot tone={status.dot}>{status.label}</Dot>
          {status.date ? <p className="m-0 mt-1 text-slate-600">{status.dateLabel} {status.date.length === 10 ? day(status.date) : eat(status.date)}</p> : null}
          {item.feeAmount ? <p className="m-0 mt-1 text-slate-500">Partner fee TZS {item.feeAmount.toLocaleString("en-US")}</p> : null}
        </div>
      </div>

      {(item.status === "REQUESTED" || item.status === "INVITED" || item.status === "ASSIGNED") ? (
        <div className="flex flex-wrap items-end gap-2 border-0 border-t border-solid border-slate-100 px-4 py-3">
          {previous && !item.partner && <div className="flex w-full flex-wrap items-center gap-x-3 rounded bg-teal-50 px-3 py-2 text-xs text-teal-900">
            <span>Previous inspector · <strong>{previous.name || previous.code}</strong></span>
            <button type="button" className="cursor-pointer border-0 bg-transparent font-semibold text-teal-800 underline" onClick={() => setPartnerCode(previous.code)}>Use same partner</button>
            <span>or enter another partner’s code below</span>
          </div>}
          {item.candidates.some(c => !c.assigned) && <div className="w-full">
            <p className="mb-1.5 mt-0 text-xs font-semibold text-slate-700">Suggested partners</p>
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {item.candidates.filter(c => !c.assigned).map(c => <button type="button" key={c.code} aria-pressed={partnerCode === c.code}
                onClick={() => setPartnerCode(c.code)} className="min-w-0 cursor-pointer rounded border border-solid border-slate-200 bg-white px-2.5 py-2 text-left text-xs hover:border-teal-600 aria-pressed:border-teal-700 aria-pressed:bg-teal-50">
                <span className="block truncate font-semibold text-slate-900">{c.name || c.code}{c.code === previous?.code ? " · Previous inspector" : ""}</span>
                <span className="mt-1 block truncate text-slate-600">{c.code} · {c.territory || c.region || "Other area"} · {c.openVisits} open</span>
              </button>)}
            </div>
          </div>}
          <label className="block text-xs font-semibold text-slate-700">{item.partner ? "Give it to another partner" : "Sales Partner code"}
            <input value={partnerCode} onChange={(e) => setPartnerCode(e.target.value.toUpperCase())} placeholder="NSA-DAR-0042" maxLength={30}
              className="mt-1 block h-9 w-48 rounded-md border border-solid border-slate-300 px-2.5 font-mono text-sm outline-none focus:border-[#02665e]" />
          </label>
          <button type="button" disabled={partnerCode.trim().length < 3 || partnerCode.trim() === item.partner?.code || busy === "assign"} onClick={() => post("assign", "assign", { partnerCode: partnerCode.trim() })} className={`${btn} border-0 bg-[#02665e] text-white hover:bg-[#014e47]`}>
            {busy === "assign" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRoundCheck className="h-4 w-4" />}{item.partner ? "Reassign and notify" : "Invite partner"}
          </button>
          <p className="m-0 w-full text-[12px] text-slate-500">The partner receives an invitation in Sales Notifications. The five-day visit period starts when they accept.</p>
        </div>
      ) : null}

      <InspectionHistory visits={item.history} selected={item.ref} onView={onView} />
      {r && (
        <InspectionReportReview key={r.submittedAt ?? item.ref} inspectionRef={item.ref} report={r} checklist={checklist} pin={item.pin ?? null}
          busy={busy !== null} error={error} onDecision={canReview ? (decision, note) => post(decision, "review", { decision, note }) : undefined} />
      )}

      {!canReview && item.reviewNote && item.status !== "FAILED" ? (
        <p className="m-0 border-0 border-t border-solid border-slate-100 px-4 py-2.5 text-[12.5px] text-slate-600">NoLSAF: {item.reviewNote} · {eat(item.reviewedAt)}</p>
      ) : null}
      {error && !canReview ? <p role="alert" className="m-0 px-4 pb-3 text-xs text-red-700">{error}</p> : null}
    </article>
  );
}
