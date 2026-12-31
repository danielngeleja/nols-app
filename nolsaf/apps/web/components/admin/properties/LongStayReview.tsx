"use client";

/**
 * Admin moderation of a long-stay home (docs/LONG_STAY_RENTALS.md sections 3
 * and 13). Everything the admin needs before approving, in one place:
 *   1. Readiness: landlord switch, monthly terms, on-site inspection, living rules.
 *   2. How it is let (FurnishingReview).
 *   3. Rent, money, terms, rules and the lease (MonthlyTerms).
 *   4. The Sales Partner's on-site inspection and its decision (SiteInspection).
 * Renders nothing for nightly listings, unless the nightly listing has a
 * monthly add-on (section 16): then the same review shows, with the add-on's
 * room split and its own decision (the nightly listing is never touched).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, ClipboardCheck, KeyRound, ScrollText, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import DocumentViewer from "@/components/admin/DocumentViewer";
import { Dot, Waiting } from "@/components/admin/sales/SalesCard";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { LEASE_PDF_FLOW, leaseDocumentHtml } from "@/lib/leaseDocument";
import AddonReview, { ADDON_HEADLINE, ADDON_STATUS } from "./AddonReview";
import FurnishingReview, { FurnishingBadge } from "./FurnishingReview";
import MonthlyTerms from "./MonthlyTerms";
import ReviewRoad, { type RoadStop } from "./ReviewRoad";
import SiteInspection from "./SiteInspection";
import { INSPECTION_STATUS, day, money, type Data } from "./longStayReviewModel";
import css from "./long-stay-review.module.css";

/** The long-stay steps that count toward the review progress bar. */
export type ReviewCheck = { label: string; ok: boolean };

function longStayChecks(data: Data | null): ReviewCheck[] {
  if (!data || data.rentalMode !== "LONG_STAY") return [];
  return [
    { label: "Landlord switched on for long stays", ok: Boolean(data.landlord?.granted && !data.landlord?.paused) },
    { label: "Monthly terms saved", ok: Boolean(data.terms) },
    ...(data.inspectionRequiredForApproval !== false ? [
      { label: "Sales Partner assigned to inspect", ok: Boolean(data.inspection?.partner) },
      { label: "On-site report received", ok: Boolean(data.inspection?.report?.submittedAt) },
      { label: "Inspection passed and current", ok: Boolean(data.inspection?.current && !data.monthlyVerificationPending) },
    ] : []),
    { label: "Living rules set", ok: (data.livingRules?.length ?? 0) > 0 },
  ];
}

export default function LongStayReview({ propertyId, expectLongStay, onMode, onChecks }: {
  propertyId: number;
  /** The list says this is a long stay: show the review's skeleton while it loads. */
  expectLongStay?: boolean;
  onMode?: (rentalMode: string | null) => void;
  /** Long-stay steps for the review progress bar (empty for nightly homes). */
  onChecks?: (checks: ReviewCheck[]) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [unitCode, setUnitCode] = useState("");
  const [leaseOpen, setLeaseOpen] = useState(false);
  const checksKey = JSON.stringify(longStayChecks(data));
  useEffect(() => {
    onChecks?.(JSON.parse(checksKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checksKey]);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const response = await apiClient.get<Data>(`/api/admin/long-stay/properties/${propertyId}`);
      setData(response.data);
      onMode?.(response.data.rentalMode);
    } catch (error: any) {
      setData(null);
      setLoadError(error?.response?.data?.error || "");
      onMode?.(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);
  useEffect(() => { void load(); }, [load]);

  if (!data && !loadError && expectLongStay) return <section className={`${pay.card} ${css.alone}`}><Waiting label="Loading the monthly review" /></section>;
  if (!data || (data.rentalMode !== "LONG_STAY" && !data.addon)) {
    return loadError ? (
      <div className={`${pay.card} ${css.failed}`} role="alert"><CircleAlert aria-hidden /><p><b>The monthly review could not be read</b>{loadError}</p><button type="button" className={pay.ghost} onClick={() => void load()}>Try again</button></div>
    ) : null;
  }

  const unit = data.units?.find((item) => item.code === unitCode) ?? data.units?.[0];
  const terms = data.terms, landlord = data.landlord, inspection = data.inspection ?? null, addon = data.addon ?? null;
  const inspectionRequired = data.inspectionRequiredForApproval !== false, rules = data.livingRules?.length ?? 0;
  const inspected = Boolean(inspection?.current && !data.monthlyVerificationPending), landlordOk = Boolean(landlord?.granted && !landlord.paused);
  const missing = [
    !landlordOk && "the landlord switched on", !terms && "the monthly terms", inspectionRequired && !inspected && "a passed inspection", data.furnishing?.refusal && "a furnishing list that matches",
  ].filter((one): one is string => Boolean(one));
  const stops: RoadStop[] = [
    { key: "landlord", Icon: KeyRound, big: "Landlord", says: landlord?.paused ? "Paused" : landlord?.granted ? "Long stays allowed" : "Not switched on", tone: landlordOk ? "good" : landlord?.paused ? "bad" : "held" },
    { key: "terms", Icon: Wallet, big: "Monthly terms", says: terms ? `${money(terms.monthlyRent, terms.currency)} a month` : "Not saved yet", tone: terms ? "good" : "held" },
    { key: "visit", Icon: ClipboardCheck, big: "Inspection", says: data.monthlyVerificationPending ? "Monthly items not checked yet" : inspection?.current ? `Passed, valid to ${day(inspection.validUntil)}` : inspection ? INSPECTION_STATUS[inspection.status]?.label ?? inspection.status : "Not opened", tone: inspected ? "good" : inspection?.status === "FAILED" ? "bad" : inspectionRequired ? "held" : undefined },
    { key: "rules", Icon: ScrollText, big: "Living rules", says: rules ? `${rules} set` : "Only the standard ones", tone: rules ? "good" : undefined },
  ];
  const deciding = !addon || addon.status === "PENDING";
  const headline = !addon ? (missing.length ? "Not ready to approve" : "Ready to approve") : addon.status === "PENDING" ? (missing.length ? "Waiting, but not ready yet" : "Ready for your decision") : ADDON_HEADLINE[addon.status];

  return (
    <div id="ls-review" className={css.review}>
      <section className={pay.card} aria-label={addon ? "Monthly add-on review" : "Long-stay review"}>
        <header className={css.lead}>
          <div>
            <p className={css.what}>{addon ? "Monthly add-on" : "Long-stay review"}{addon ? <Dot tone={ADDON_STATUS[addon.status].tone}>{ADDON_STATUS[addon.status].label}</Dot> : null}</p>
            <h2>{headline}</h2>
            {deciding
              ? <p data-warm={missing.length ? "" : undefined}>{missing.length ? `Still needed: ${missing.join(", ")}.` : inspected ? "Everything needed is done." : "The visit can follow after approval."}</p>
              : <p>The nightly listing stays as it is. Only the monthly part is decided here.</p>}
            {landlord?.paused && landlord.pauseReason ? <p data-warm="">Landlord paused: {landlord.pauseReason}</p> : null}
          </div>
          <FurnishingBadge kind={terms?.furnished} />
        </header>
        <ReviewRoad label="What is ready" stops={stops} />
        {addon ? <AddonReview addon={addon} pendingChecks={data.monthlyVerificationPending} currency={terms?.currency ?? "TZS"} onDecided={load} /> : null}
      </section>

      {data.furnishing ? <FurnishingReview data={data.furnishing} /> : null}
      <MonthlyTerms data={data} unit={unit} onUnit={setUnitCode} onLease={() => setLeaseOpen(true)} />
      <SiteInspection propertyId={propertyId} data={data} onChanged={load} />
      {leaseOpen ? <AdminLeasePreview key={unit?.code} room={unit?.code} propertyId={propertyId} onClose={() => setLeaseOpen(false)} /> : null}
    </div>
  );
}

function AdminLeasePreview({ propertyId, room, onClose }: { room?: string; propertyId: number; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [version, setVersion] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    apiClient.get<{ text: string; version: string }>(`/api/admin/long-stay/properties/${propertyId}/lease-preview`, { params: { room } })
      .then((r) => { if (active) { setText(r.data.text); setVersion(r.data.version); } })
      .catch((e) => { if (active) setError(e?.response?.data?.error || "Could not build the lease."); });
    return () => { active = false; };
  }, [propertyId, room]);
  const html = useMemo(() => (text ? leaseDocumentHtml({ text, version, reference: "SAMPLE", sample: true }) : ""), [text, version]);
  return (
    <DocumentViewer open title="The lease a tenant would sign" subtitle={version ? `Sample · version ${version}` : "Sample"} html={html}
      loading={!text && !error} error={error || null} filename="NoLSAF lease sample.pdf" pdfFormat="a4" pdfFlow={LEASE_PDF_FLOW} printOnly onClose={onClose} />
  );
}
