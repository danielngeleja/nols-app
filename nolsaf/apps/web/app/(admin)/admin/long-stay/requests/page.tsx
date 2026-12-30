"use client";

/**
 * Long stay for assisted listings (docs/LONG_STAY_RENTALS.md section 15).
 * A Sales Partner listing a home for an owner asks NoLSAF to switch long stay
 * on for that owner. Approving switches it on for the owner (all their homes,
 * like the owner page switch) and texts the owner with a "Not expecting
 * this?" link; declining needs a reason the partner sees.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock3, Handshake, Inbox, KeyRound, Loader2, ShieldAlert, UserRound, X, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import SalesCard, { Dot, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import AdminNotificationTarget from "@/components/longStay/AdminNotificationTarget";

type View = "PENDING" | "APPROVED" | "DECLINED" | "ALL";
type Request = {
  ref: string;
  status: "PENDING" | "APPROVED" | "DECLINED" | "WITHDRAWN";
  /** The owner's long-stay switch right now (one switch for all their homes). */
  ownerSwitch?: "ON" | "PAUSED" | "OFF";
  reason: string;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  decidedBy: string | null;
  listingStatus: string | null;
  visitRecorded: boolean;
  property: { title: string | null; type: string | null; area: string | null };
  owner: { name: string | null; phone: string | null; newAccount: boolean; phoneVerified: boolean };
  partner: { name: string | null; code: string | null };
  regionalRecommendation?: { regionName: string; leadName: string; note: string | null; at: string } | null;
};
type Payload = { view: View; counts: Record<string, number>; requests: Request[]; migrationNeeded?: boolean };

const STATUS: Record<Request["status"], { label: string; tone?: "good" | "held" | "bad" }> = {
  PENDING: { label: "Waiting", tone: "held" }, APPROVED: { label: "Approved", tone: "good" }, DECLINED: { label: "Declined", tone: "bad" }, WITHDRAWN: { label: "Withdrawn" },
};

const SWITCH: Record<"ON" | "PAUSED" | "OFF", { label: string; tone?: "good" | "held" }> = {
  ON: { label: "On", tone: "good" }, PAUSED: { label: "Paused", tone: "held" }, OFF: { label: "Off" },
};

/** "JAMESON APARTMENT" reads "Jameson Apartment"; mixed case is kept. */
function titleCase(value: string | null) {
  const text = String(value || "").trim();
  if (!text || text !== text.toUpperCase() || !/[A-Z]/.test(text)) return text;
  return text.toLowerCase().replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

function initials(value: string | null) {
  return String(value || "").split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("") || "LS";
}

function eat(iso: string | null) {
  return iso ? `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : "";
}

function readable(value: string | null) {
  if (!value) return "";
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export default function LongStayRequestsPage() {
  const target = useSearchParams()?.get("ref") ?? null;
  const [view, setView] = useState<View>(target ? "ALL" : "PENDING");
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState<string | null>(target);
  const looked = useRef(Boolean(target));

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void apiClient.get<Payload>("/api/admin/long-stay/access-requests", { params: { view }, signal: controller.signal })
      .then(({ data: result }) => { if (!controller.signal.aborted) { setData(result); setError(""); } })
      .catch((e) => { if (!controller.signal.aborted) setError(e?.response?.data?.error || "Could not load requests."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [view, version]);

  const count = (key: Exclude<View, "ALL">) => data?.counts?.[key] ?? 0;
  const pending = count("PENDING"), approved = count("APPROVED"), declined = count("DECLINED");
  // Nothing waits: open on everything instead of an empty list.
  useEffect(() => {
    if (!data || looked.current) return;
    looked.current = true;
    if (!pending && Object.values(data.counts ?? {}).some((n) => n > 0)) setView("ALL");
  }, [data, pending]);
  const show = (next: View) => { setView(next); setNotice(""); };
  const rows = (data?.requests ?? []).filter((r) => !target || r.ref === target || view !== "ALL");
  const opened = open ? (data?.requests ?? []).find((r) => r.ref === open) ?? null : null;

  return (
    <div className="w-full min-w-0">
      <SalesCard title="Long stay requests" says="Sales Partners ask here to switch long stay on for an owner they are listing." onRefresh={() => setVersion((v) => v + 1)} loading={loading}>
        <Note text={error} bad onClose={() => setError("")} />
        <Note text={notice} onClose={() => setNotice("")} />
        <Note text={data?.migrationNeeded ? "Long-stay requests need a database update before they can be used." : ""} bad />
        {target ? <div className={css.inset}><AdminNotificationTarget href="/admin/long-stay/requests">Request from Notifications</AdminNotificationTarget></div> : null}
        <SalesLead label="Waiting for a decision" big={!data ? "Counting" : pending ? `${pending} to decide` : "Nothing waits"}
          says={pending ? "Approving switches long stay on for all of that owner's homes." : approved ? `${approved} approved so far.` : "New requests show here as partners send them."}>
          {pending && view !== "PENDING" ? <button type="button" className={pay.go} onClick={() => show("PENDING")}>See {pending > 1 ? "them" : "it"}</button> : null}
        </SalesLead>
        <MoneyLine<View> label="Where every request stands" open={view === "ALL" || !count(view) ? null : view} onOpen={(key) => show(key ?? "ALL")} stops={[
          { key: "PENDING", label: "Waiting", Icon: Inbox, amount: pending, count: pending, held: true },
          { key: "APPROVED", label: "Approved", Icon: CheckCircle2, amount: approved, count: approved, strong: true },
          { key: "DECLINED", label: "Declined", Icon: XCircle, amount: declined, count: declined, tone: "bad" },
        ]} />
        <section className={pay.part} aria-label="Requests" aria-busy={loading}>
          <div className={css.bar}>
            <h2>{view === "ALL" ? "Every request" : STATUS[view].label}</h2><span>{rows.length}</span>
            {view !== "ALL" ? <button type="button" onClick={() => show("ALL")}>Show every request</button> : null}
          </div>
          {loading && !rows.length ? <Waiting label="Loading requests" /> : !rows.length ? (
            <p className={css.empty}><b>{view === "PENDING" ? "No requests waiting" : "Nothing here yet"}</b>A request shows here when a partner lists a home for an owner.</p>
          ) : (
            <div className={css.scroll} data-sheet>
              <table>
                <thead><tr><th>Home</th><th>Owner</th><th>Partner</th><th>Requested</th><th>Owner&apos;s switch</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.ref} data-open-row onClick={() => setOpen(r.ref)}>
                      <td data-wide><div className={css.name}><i data-held={r.status === "PENDING" || undefined} aria-hidden>{initials(r.property.title)}</i><div><button type="button" aria-haspopup="dialog">{titleCase(r.property.title) || "Assisted listing"}</button><small>{[readable(r.property.type), r.property.area].filter(Boolean).join(", ") || "Details not set"}</small></div></div></td>
                      <td data-name="Owner">{r.owner.name || "Owner"}<small>{r.owner.phone || "No phone"}</small></td>
                      <td data-name="Partner">{r.partner.name || "Partner"}<small>{r.partner.code || ""}</small></td>
                      <td data-name="Requested">{eat(r.createdAt)}</td>
                      <td data-name="Owner's switch"><Dot tone={SWITCH[r.ownerSwitch ?? "OFF"].tone}>{SWITCH[r.ownerSwitch ?? "OFF"].label}</Dot></td>
                      <td data-name="Status"><Dot tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Dot></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </SalesCard>

      {opened ? (
        <RequestCard
          key={opened.ref}
          request={opened}
          onClose={() => setOpen(null)}
          onDecided={(message) => { setNotice(message); setOpen(null); setVersion((v) => v + 1); }}
        />
      ) : null}
    </div>
  );
}

/** One request, opened from the eye: everything needed to decide, centered. */
function RequestCard({ request: r, onClose, onDecided }: { request: Request; onClose: () => void; onDecided: (message: string) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "APPROVED" | "DECLINED">("");
  const [error, setError] = useState("");
  const status = STATUS[r.status];
  const sw = SWITCH[r.ownerSwitch ?? "OFF"];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const decide = async (decision: "APPROVED" | "DECLINED") => {
    if (decision === "DECLINED" && note.trim().length < 10) { setError("Write the partner a reason (at least 10 characters) to decline."); return; }
    setBusy(decision);
    setError("");
    try {
      const { data } = await apiClient.post(`/api/admin/long-stay/access-requests/${r.ref}/decide`, { decision, note: note.trim() || null });
      window.dispatchEvent(new Event("nols:admin-long-stay-queue-change"));
      const others = Number(data?.alsoSettled || 0);
      onDecided(decision === "APPROVED"
        ? `Long stay is on for ${r.owner.name || "the owner"}, for all their homes.${data?.ownerTold === false ? " The owner SMS could not be sent; call them." : " The owner was told by SMS."}${others ? ` ${others} other waiting request${others === 1 ? " for this owner was" : "s for this owner were"} approved too.` : ""}`
        : "Request declined. The partner was told why.");
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not save the decision.");
    } finally {
      setBusy("");
    }
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div id="ls-request-card" role="dialog" aria-modal="true" aria-labelledby="ls-request-title" className="relative max-h-[92vh] w-full max-w-[520px] overflow-y-auto rounded-xl bg-white shadow-2xl">
        <style>{`#ls-request-card, #ls-request-card * { box-sizing: border-box; }`}</style>

        {/* Header: the home and where it stands */}
        <div className={css.popTop}>
          <div><h2 id="ls-request-title">{titleCase(r.property.title) || "Assisted listing"}</h2><p>{[readable(r.property.type), r.property.area].filter(Boolean).join(", ") || "Details not set yet"}</p></div>
          <div><Dot tone={status.tone}>{status.label}</Dot><Dot tone={sw.tone}>Owner&apos;s switch: {sw.label.toLowerCase()}</Dot><button type="button" className={css.shut} onClick={onClose} disabled={Boolean(busy)} aria-label="Close"><X aria-hidden /></button></div>
        </div>

        <div className="space-y-4 px-5 py-4">
          {/* The partner's reason */}
          <div>
            <p className="m-0 text-xs font-semibold text-slate-600">Why the partner asks</p>
            <blockquote className="m-0 mt-1.5 rounded-md bg-[#f1f8f5] px-3 py-2 text-[13.5px] leading-relaxed text-slate-800">{r.reason}</blockquote>
            {r.regionalRecommendation && (
              <p className="m-0 mt-2 inline-flex items-start gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="mt-px size-3.5 shrink-0" aria-hidden />
                <span>Recommended by the {r.regionalRecommendation.regionName} lead, {r.regionalRecommendation.leadName}{r.regionalRecommendation.note ? <span className="font-normal">: {r.regionalRecommendation.note}</span> : null}</span>
              </p>
            )}
          </div>

          {/* Who is involved */}
          <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-solid border-slate-200 bg-slate-200 text-[12.5px]">
            <Fact icon={UserRound} label="Owner" value={r.owner.name || "Owner"} sub={`${r.owner.phone || "No phone"} · ${r.owner.newAccount ? (r.owner.phoneVerified ? "has signed in" : "not signed in yet") : "existing owner"}`} />
            <Fact icon={Handshake} label="Partner" value={r.partner.name || "Partner"} sub={r.partner.code || ""} />
            <Fact icon={ShieldAlert} label="Checks" value={r.visitRecorded ? "Visit recorded" : "No visit recorded"} sub={`Listing ${readable(r.listingStatus).toLowerCase() || "unknown"}`} />
            <Fact icon={Clock3} label="Requested" value={eat(r.createdAt)} sub={r.decidedAt ? `${status.label} ${eat(r.decidedAt)}${r.decidedBy ? ` by ${r.decidedBy}` : ""}` : "Waiting for a decision"} />
          </dl>
          {r.decisionNote ? <p className="m-0 rounded-md bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600">Decision note: {r.decisionNote}</p> : null}

          {r.status === "PENDING" ? (
            <div className="space-y-2.5">
              <p className="m-0 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-[12.5px] leading-5 text-amber-900">
                <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Approving switches long stay on for this owner, for all their homes, texts them, and approves any other waiting request for the same owner. Call the owner first if anything looks off.
              </p>
              <textarea
                value={note}
                onChange={(e) => { setNote(e.target.value); setError(""); }}
                maxLength={300}
                rows={2}
                placeholder="Note to the partner (required to decline)"
                className="w-full rounded-md border border-solid border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
              />
              {error && <p role="alert" className="m-0 text-xs text-red-700">{error}</p>}
            </div>
          ) : null}
        </div>

        {r.status === "PENDING" ? (
          <div className="flex flex-wrap gap-2 border-0 border-t border-solid border-slate-100 px-5 py-4">
            <button type="button" disabled={Boolean(busy)} onClick={() => decide("DECLINED")} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {busy === "DECLINED" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <XCircle className="size-4" aria-hidden />}
              Decline
            </button>
            <button type="button" disabled={Boolean(busy)} onClick={() => decide("APPROVED")} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-sm font-semibold text-white hover:bg-[#014d47] disabled:opacity-50">
              {busy === "APPROVED" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CheckCircle2 className="size-4" aria-hidden />}
              Approve and switch on
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function Fact({ icon: Icon, label, value, sub }: { icon: typeof UserRound; label: string; value: string; sub: string }) {
  return (
    <div className="bg-white px-3 py-2.5">
      <dt className="flex items-center gap-1.5 text-[11px] text-slate-400"><Icon className="size-3.5" aria-hidden />{label}</dt>
      <dd className="m-0 mt-0.5 truncate font-semibold text-slate-900">{value}</dd>
      {sub ? <dd className="m-0 truncate text-[11.5px] text-slate-500">{sub}</dd> : null}
    </div>
  );
}
