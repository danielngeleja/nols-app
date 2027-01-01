"use client";

/** The visit to the home by a Sales Partner: how far it is, who goes, their report and our decision. */
import { useEffect, useState, type ReactNode } from "react";
import { CalendarCheck, Check, CircleAlert, ClipboardCheck, FileText, Gavel, Handshake, House, Loader2, Phone, Send, ShieldAlert, ShieldCheck, UserRoundCheck, UserRoundPlus } from "lucide-react";
import { Dot } from "@/components/admin/sales/SalesCard";
import { InspectionHistory } from "@/components/longStay/InspectionHistory";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import InspectionReportReview from "./InspectionReportReview";
import ReviewRoad, { type RoadStop } from "./ReviewRoad";
import { INSPECTION_STATUS, day, eat, initials, many, money, shortEat, type Candidate, type Data } from "./longStayReviewModel";
import css from "./long-stay-review.module.css";

const REASONS: Record<string, string> = { REINSPECTION: "Another visit", FIRST: "First inspection", YEARLY: "Yearly check", AFTER_DISPUTE: "After an upheld complaint", RELISTED: "Relisted home" };
const closeness = ({ match, region }: Candidate) => (match === "AREA" ? "Works this area" : match === "REGION" ? "Same region" : region || "Other region");

export default function SiteInspection({ propertyId, data, onChanged }: { propertyId: number; data: Data; onChanged: () => void }) {
  const item = data.inspection ?? null, report = item?.report ?? null, brought = data.onboardedBy ?? [], candidates = data.candidates ?? [];
  const [code, setCode] = useState(item?.partner?.code ?? ""), [busy, setBusy] = useState<string | null>(null), [error, setError] = useState("");
  useEffect(() => { setCode(item?.partner?.code ?? ""); }, [item?.ref, item?.status, item?.partner?.code]);

  const run = async (key: string, url: string, body: unknown) => {
    setBusy(key); setError("");
    try { await apiClient.post(url, body); onChanged(); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not save."); }
    finally { setBusy(null); }
  };
  const openVisit = () => void run("open", `/api/admin/long-stay/properties/${propertyId}/inspection`, {});
  const canReview = item?.status === "SUBMITTED" && Boolean(report), choosing = item && ["REQUESTED", "INVITED", "ASSIGNED"].includes(item.status);
  const decided = item?.status === "PASSED" || item?.status === "FAILED", accepted = Boolean(item?.assignedAt) && item?.status !== "REQUESTED" && item?.status !== "INVITED";
  const status = item ? (item.status === "PASSED" && !item.current ? { label: "Expired", tone: "held" as const } : INSPECTION_STATUS[item.status]) : null;

  const stops: RoadStop[] = item ? [
    { key: "asked", Icon: ClipboardCheck, big: "Requested", says: shortEat(item.createdAt), tone: "good" },
    { key: "invited", Icon: Send, big: "Partner invited", says: item.assignedAt ? shortEat(item.assignedAt) : "Choose one below", tone: item.assignedAt ? "good" : "held" },
    { key: "accepted", Icon: Handshake, big: "Accepted", says: item.status === "INVITED" ? `Reply by ${shortEat(item.dueBy)}` : accepted ? undefined : "Not yet", tone: accepted ? "good" : item.status === "INVITED" ? (item.overdue ? "bad" : "held") : undefined },
    { key: "visited", Icon: House, big: item.status === "ASSIGNED" && item.reviewedAt ? "Return visit" : report?.capturedAt ? "Home visited" : "Home visit", says: report?.capturedAt ? shortEat(report.capturedAt) : item.status === "ASSIGNED" && item.dueBy ? `${item.overdue ? "Late, was due" : "Due"} ${shortEat(item.dueBy)}` : "Not yet", tone: report?.capturedAt ? "good" : item.status === "ASSIGNED" ? (item.overdue ? "bad" : "held") : undefined },
    { key: "report", Icon: FileText, big: "Report", says: report?.submittedAt ? shortEat(report.submittedAt) : "Not yet", tone: report?.submittedAt ? "good" : undefined },
    { key: "decision", Icon: Gavel, big: decided ? (item.status === "PASSED" ? "Passed" : "Failed") : "Our decision", says: decided ? shortEat(item.reviewedAt) : canReview ? "Waiting for you" : "Not yet", tone: decided ? (item.status === "PASSED" ? "strong" : "bad") : canReview ? "held" : undefined },
  ] : [];

  return (
    <section className={pay.card} aria-label="On-site inspection">
      <header className={css.top}>
        <div><h3>On-site inspection{item ? <small>{REASONS[item.reason] || item.reason}</small> : null}</h3><p>{data.inspectionRequiredForApproval === false ? "You can approve before the visit. Tenants can reserve once it has passed." : "It must pass before approval and before tenants can reserve."}</p></div>
        {status ? <Dot tone={status.tone}>{status.label}</Dot> : null}
      </header>

      {!item ? (
        <div className={css.start}><p>No visit has been asked for yet.</p><button type="button" className={pay.go} disabled={busy !== null} onClick={openVisit}>{busy === "open" ? <Loader2 className={css.spin} aria-hidden /> : <ClipboardCheck aria-hidden />}Open an inspection</button></div>
      ) : (
        <>
          <ReviewRoad label="How far the visit is, times in EAT" stops={stops} />
          {data.monthlyVerificationPending && ["PASSED", "EXPIRED"].includes(item.status) ? <div className={css.start}><p data-warm="">The monthly items were never checked on site.</p><button type="button" className={pay.go} disabled={busy !== null} onClick={openVisit}>{busy === "open" ? <Loader2 className={css.spin} aria-hidden /> : <ClipboardCheck aria-hidden />}Ask for that check</button></div> : null}

          <div className={css.pair}>
            <div>
              <h3>Who inspects</h3>
              {item.partner ? <Person name={item.partner.name} code={item.partner.code} phone={item.partner.phone} strong>{item.overdue ? <em data-bad="">Late</em> : item.status === "INVITED" ? "Has not replied yet" : item.status === "ASSIGNED" ? `Visits by ${eat(item.dueBy)}` : null}</Person>
                : <p className={css.empty}><i aria-hidden><UserRoundPlus /></i><span><b>Nobody yet</b>Choose a partner below. They have 5 days to visit.</span></p>}
            </div>
            <div>
              <h3>Who brought this home</h3>
              {brought.length ? <>{brought.map((one) => <Person key={one.code} name={one.name} code={one.code} phone={one.phone}>{[one.source === "ASSISTED_LISTING" ? "Listed it for the owner" : `Brought the owner${one.verified ? ", verified" : ""}`, `since ${day(one.since)}`, one.partnerStatus !== "ACTIVE" ? one.partnerStatus.toLowerCase() : null].filter(Boolean).join(", ")}</Person>)}<p className={css.barred}><ShieldAlert aria-hidden />Cannot inspect a home they brought.</p></>
                : <p className={css.empty}><i aria-hidden><House /></i><span><b>The owner, directly</b>Any active partner may inspect it.</span></p>}
            </div>
          </div>

          {choosing ? (
            <div className={css.choose}>
              <h3>{item.partner ? "Give the visit to someone else" : "Choose who inspects"}<small>Nearest first, then the least busy</small></h3>
              {candidates.length ? (
                <div role="radiogroup" aria-label="Sales partner">{candidates.map((one) => (
                  <button key={one.code} type="button" role="radio" aria-checked={code === one.code} disabled={one.assigned} onClick={() => setCode(one.code)}>
                    <i aria-hidden>{code === one.code && !one.assigned ? <Check /> : initials(one.name || one.code)}</i>
                    <span><b>{one.name || "Partner"}</b><small>{one.code}</small></span>
                    <span data-near={one.match === "OTHER" ? undefined : ""}>{one.assigned ? "Has it now" : closeness(one)}<small>{one.openVisits ? `${many(one.openVisits, "visit")} open` : "Free"}, {one.doneInspections} done</small></span>
                  </button>
                ))}</div>
              ) : <p className={css.none}>No other active partner is free. Write a code instead.</p>}
              <div className={css.invite}>
                <label>Partner code<input value={code} maxLength={30} placeholder="NSA-DAR-0042" onChange={(event) => setCode(event.target.value.toUpperCase())} /></label>
                <button type="button" className={pay.go} disabled={code.trim().length < 3 || busy !== null || code === item.partner?.code} onClick={() => void run("assign", `/api/admin/long-stay/inspections/${encodeURIComponent(item.ref)}/assign`, { partnerCode: code.trim() })}>{busy === "assign" ? <Loader2 className={css.spin} aria-hidden /> : <UserRoundCheck aria-hidden />}{item.partner ? "Reassign and tell them" : "Invite partner"}</button>
              </div>
            </div>
          ) : null}

          {report ? <InspectionReportReview key={report.submittedAt ?? item.ref} inspectionRef={item.ref} report={report} checklist={data.checklist ?? []} pin={data.pin ?? null} busy={busy !== null} error={error}
            onDecision={canReview ? (decision, note) => void run(decision, `/api/admin/long-stay/inspections/${encodeURIComponent(item.ref)}/review`, { decision, note }) : undefined} /> : null}

          {!canReview && item.reviewedAt ? (
            <div className={css.verdict} data-tone={item.status === "PASSED" ? "good" : item.status === "FAILED" ? "bad" : undefined}>
              {item.status === "PASSED" ? <ShieldCheck aria-hidden /> : item.status === "FAILED" ? <ShieldAlert aria-hidden /> : <CalendarCheck aria-hidden />}
              <p><b>Decided{item.reviewedBy ? ` by ${item.reviewedBy}` : ""}, {eat(item.reviewedAt)}</b>{item.reviewNote}</p>
              {item.validUntil || item.feeAmount ? <p>{item.validUntil ? <span>Valid to {day(item.validUntil)}</span> : null}{item.feeAmount ? <span>Partner fee {money(item.feeAmount, "TZS")}</span> : null}</p> : null}
            </div>
          ) : null}
        </>
      )}

      {data.inspectionVisits?.length ? <InspectionHistory visits={data.inspectionVisits} selected={item?.ref} onView={(ref) => { window.location.assign(`/admin/long-stay/inspections?ref=${encodeURIComponent(ref)}`); }} /> : null}
      {error && !canReview ? <p className={css.warn} data-bad="" role="alert"><CircleAlert aria-hidden />{error}</p> : null}
    </section>
  );
}

function Person({ name, code, phone, strong, children }: { name: string | null; code: string; phone: string | null; strong?: boolean; children?: ReactNode }) {
  return (
    <div className={css.person} data-strong={strong || undefined}>
      <i aria-hidden>{initials(name || code)}</i>
      <p><b>{name || "Partner"}</b><span>{code}{phone ? <a href={`tel:${phone}`}><Phone aria-hidden />{phone}</a> : null}</span>{children ? <span>{children}</span> : null}</p>
    </div>
  );
}
