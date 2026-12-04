"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowLeft, ArrowRight, ClipboardCheck, ExternalLink,
  BadgeCheck, Car, Check, Copy, Flag, FileText, IdCard, Loader2, Mail, MapPin, Phone, Printer, Route, ShieldX, Trophy, WifiOff,
} from "lucide-react";
import DriverBehaviourPanel from "@/components/admin/drivers/DriverBehaviourPanel";
import DriverToolDialog, { DRIVER_TOOLS, type DriverToolKey } from "@/components/admin/drivers/DriverToolDialog";
import { printDriverStatement } from "@/components/admin/drivers/printDriverStatement";
import apiClient from "@/lib/apiClient";
import AdminRecordGate from "@/components/admin/AdminRecordGate";
import { adminRefOrId, useAdminHref } from "@/lib/adminRecordRefs";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, driverStage, initials, titleCase, vehicleLabel } from "@/components/admin/drivers/DriversHeader";

type Doc = { id: number; type: string; url?: string | null; status?: string | null; reason?: string | null; metadata?: any; createdAt?: string };
type Driver = {
  id: number; name: string | null; email: string | null; phone: string | null; createdAt: string;
  suspendedAt: string | null; isDisabled?: boolean; available?: boolean | null; isAvailable?: boolean | null;
  kycStatus: string | null; kycNote?: string | null; kycFieldApprovals?: Record<string, string> | null;
  licenseNumber?: string | null; plateNumber?: string | null; vehicleType?: string | null; isVipDriver?: boolean;
  gender?: string | null; nationality?: string | null; dateOfBirth?: string | null; nin?: string | null;
  region?: string | null; district?: string | null; operationArea?: string | null;
  paymentPhone?: string | null; paymentVerified?: boolean | null;
  documents?: Doc[]; revocationReason?: string | null; revocationCaseRef?: string | null;
};
type Performance = { totalTrips: number; completedTrips: number; canceledTrips: number; avgRating: number | null; lastTripAt: string | null };
type TripEnd = { place: string | null; area: string | null };
type Trip = {
  status: string; createdAt: string; scheduledDate?: string | null; totalAmount: number; currency?: string;
  tripCode?: string | null; vehicleType?: string | null; paymentStatus?: string | null; rating?: number | null;
  from?: TripEnd; to?: TripEnd;
};
type AuditEntry = { id: number; action: string; note: string | null; createdAt: string; adminName?: string | null };

const EAT = "Africa/Dar_es_Salaam";
const eatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT }) : "";
const eatDateTime = (iso: string) =>
  `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT })} EAT`;
const tzs = (n: number) => `TZS ${Math.round(n || 0).toLocaleString("en-US")}`;

const DOCS: Array<{ key: string; label: string; types: string[] }> = [
  { key: "drivingLicense", label: "Driving licence", types: ["DRIVER_LICENSE", "DRIVING_LICENSE", "LICENSE"] },
  { key: "nationalId", label: "National ID", types: ["NATIONAL_ID"] },
  { key: "latra", label: "LATRA registration", types: ["VEHICLE_REGISTRATION", "LATRA"] },
  { key: "insurance", label: "Insurance", types: ["INSURANCE"] },
];

const ACTION_LABELS: Record<string, string> = {
  approve: "Approved",
  reject: "Rejected",
  request_info: "Changes requested",
  resubmitted: "Driver sent changes",
  submitted: "Application submitted",
  revoke: "Access revoked",
  unrevoke: "Access restored",
};

export default function DriverFilePage({ params }: { params: Promise<{ driverId: string }> }) {
  const { driverId } = use(params);
  return (
    <AdminRecordGate kind="driver" param={driverId} backHref="/admin/drivers/all">
      {(id) => <DriverFile id={id} />}
    </AdminRecordGate>
  );
}

function DriverFile({ id }: { id: number }) {
  useAdminHref(); // re-render when the driver's reference lands, for the tool links
  const [driver, setDriver] = useState<Driver | null>(null);
  const [perf, setPerf] = useState<Performance | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [history, setHistory] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [openTool, setOpenTool] = useState<DriverToolKey | null>(null);
  const closeTool = useCallback(() => setOpenTool(null), []);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const print = async () => {
    setPrintError(null);
    setPrinting(true);
    const err = await printDriverStatement(id);
    setPrinting(false);
    if (err) setPrintError(err);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const [detail, audit] = await Promise.allSettled([
        apiClient.get(`/api/admin/drivers/${id}`),
        apiClient.get(`/api/admin/drivers/${id}/kyc-audit`),
      ]);
      if (detail.status === "fulfilled" && detail.value.data?.driver) {
        setDriver(detail.value.data.driver);
        setPerf(detail.value.data.performance ?? null);
        setTrips(detail.value.data.snapshot?.recentBookings ?? []);
      } else {
        setFailed(true);
      }
      if (audit.status === "fulfilled") {
        setHistory(((audit.value.data?.logs ?? []) as AuditEntry[]).filter((e) => e.action !== "field_review"));
      }
    } finally {
      setLoading(false);
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const ref = adminRefOrId("driver", id);
  const name = titleCase(driver?.name || "Driver");
  const approvals = driver?.kycFieldApprovals ?? {};
  const flagged = Object.values(approvals).some((v) => v === "flagged");
  const stage = driverStage({
    kycStatus: driver?.kycStatus ?? null,
    revoked: Boolean(driver?.suspendedAt),
    needsKycFix: driver?.kycStatus === "PENDING_KYC" && flagged,
    kycResubmitted: driver?.kycStatus === "PENDING_KYC" && !flagged && Object.keys(approvals).length > 0,
  });
  const offline = driver && !driver.suspendedAt && (driver.available ?? driver.isAvailable ?? true) === false;
  const vettingHref = `/admin/drivers/vetting?driver=${encodeURIComponent(ref)}`;

  const figures = [
    { label: "Trips", value: perf?.totalTrips ?? 0, hint: perf?.lastTripAt ? `last ${eatDate(perf.lastTripAt)}` : "none yet" },
    { label: "Completed", value: perf?.completedTrips ?? 0 },
    { label: "Cancelled", value: perf?.canceledTrips ?? 0, warn: (perf?.canceledTrips ?? 0) > 0 },
    { label: "Rating", value: perf?.avgRating != null ? perf.avgRating.toFixed(1) : "None" },
  ];

  const docs = DOCS.map((d) => {
    const doc = (driver?.documents ?? []).find((x) => d.types.includes(String(x.type ?? "").toUpperCase())) ?? null;
    const expires = String(doc?.metadata?.expiresOn ?? doc?.metadata?.expiresAt ?? "").split("T")[0] || null;
    return { ...d, doc, expires, review: approvals[d.key] ?? null };
  });

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <Link href="/admin/drivers/all" className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-neutral-500 no-underline hover:text-[#02665e]">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> All drivers
      </Link>

      <DriversHeader
        kicker="Driver file"
        title={loading && !driver ? "Loading" : name}
        subtitle={driver ? (
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-medium text-neutral-700"><span className={`h-1.5 w-1.5 rounded-full ${stage.dot}`} aria-hidden />{stage.label}</span>
            {driver.isVipDriver ? <span className="rounded bg-amber-50 px-1.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">VIP</span> : null}
            {offline ? <span className="inline-flex items-center gap-1"><WifiOff className="h-3 w-3" aria-hidden /> Offline</span> : null}
            <span>Joined {eatDate(driver.createdAt)}</span>
          </span>
        ) : undefined}
        lead={<span className="inline-flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e] text-[15px] font-bold text-white" aria-hidden>{initials(name)}</span>}
        figures={figures}
        loading={loading && !perf}
        onRefresh={() => void load()}
        activeHref="/admin/drivers/all"
        showTabs={false}
        tone="light"
        actions={
          <button
            type="button"
            onClick={() => void print()}
            disabled={printing || !driver}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border-0 bg-[#02665e] px-3.5 text-[13px] font-semibold text-white [font-family:inherit] transition-colors hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {printing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Printer className="h-4 w-4" aria-hidden />}
            Print statement
          </button>
        }
      />

      {printError ? (
        <div className="flex items-center gap-3 rounded-lg border border-solid border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden />
          <span className="flex-1">{printError}</span>
        </div>
      ) : null}

      {failed ? (
        <div className="flex items-center gap-3 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden />
          <span className="flex-1">This driver's file did not load.</span>
          <button type="button" onClick={() => void load()} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-rose-800 underline">Retry</button>
        </div>
      ) : null}

      {driver ? <StatusNote driver={driver} stage={stage.label} vettingHref={vettingHref} /> : null}

      {driver ? (
        <div className="drv-grid grid items-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <ProfilePanel driver={driver} name={name} approvals={approvals} docs={docs} />

          <div className="drv-rise flex min-w-0 flex-col gap-4">
            <DriverPanel title="Documents" action={<PanelLink href={vettingHref} label="Review" />}>
              <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
                {docs.map((d) => {
                  const status = String(d.doc?.status ?? "").toUpperCase();
                  const pill = !d.doc ? { t: "Missing", c: "bg-neutral-100 text-neutral-500" }
                    : d.review === "flagged" || status === "REJECTED" ? { t: "Needs a new copy", c: "bg-amber-50 text-amber-800" }
                    : d.review === "approved" || status === "APPROVED" ? { t: "Approved", c: "bg-emerald-50 text-emerald-700" }
                    : { t: "Not checked", c: "bg-sky-50 text-sky-700" };
                  const expired = d.expires ? new Date(`${d.expires}T23:59:59+03:00`).getTime() < Date.now() : false;
                  return (
                    <li key={d.key} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-neutral-100 text-neutral-500" aria-hidden><FileText className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-neutral-900">{d.label}</span>
                        <span className={`block text-[11.5px] ${expired ? "text-rose-600" : "text-neutral-500"}`}>
                          {d.expires ? `${expired ? "Expired" : "Expires"} ${eatDate(`${d.expires}T12:00:00Z`)}` : d.doc?.createdAt ? `Uploaded ${eatDate(d.doc.createdAt)}` : "Not uploaded"}
                        </span>
                      </span>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${pill.c}`}>{pill.t}</span>
                      {d.doc?.url ? (
                        <a href={d.doc.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${d.label}`} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 hover:text-[#02665e]">
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : <span className="w-7" />}
                    </li>
                  );
                })}
              </ul>
            </DriverPanel>

            <DriverPanel title="Tools" meta="opens here">
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-b-lg bg-neutral-200">
                {DRIVER_TOOLS.map(({ key, label, hint, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setOpenTool(key)}
                    className="group flex min-w-0 cursor-pointer items-center gap-2.5 border-0 bg-white px-3.5 py-2.5 text-left [font-family:inherit] transition-colors hover:bg-[#02665e]/[0.04]"
                  >
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-neutral-100 text-neutral-500 transition-colors group-hover:bg-[#02665e] group-hover:text-white" aria-hidden>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-neutral-900 group-hover:text-[#02665e]">{label}</span>
                      <span className="block truncate text-[11px] text-neutral-500">{hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </DriverPanel>
          </div>
        </div>
      ) : null}

      {driver ? <DriverBehaviourPanel driverId={id} /> : null}

      {openTool ? (
        <DriverToolDialog tool={openTool} driverId={id} driverRef={ref} driverName={name} onTool={setOpenTool} onClose={closeTool} />
      ) : null}

      {driver ? (
        <div className="drv-grid grid gap-4 lg:grid-cols-2">
          <RecentTrips trips={trips} allHref={`/admin/drivers/trips?driverId=${ref}`} />

          <DriverPanel title="Review history" action={<PanelLink href={vettingHref} label="Vetting" />}>
            {history.length === 0 ? (
              <p className="m-0 px-4 py-6 text-[13px] text-neutral-500">No review decisions yet.</p>
            ) : (
              <ol className="m-0 list-none p-0 px-4 py-3">
                {history.slice(0, 8).map((e, i) => (
                  <li key={e.id} className="relative flex gap-3 pb-3 last:pb-0">
                    {i < Math.min(history.length, 8) - 1 ? <span className="absolute left-[5px] top-4 h-full w-px bg-neutral-200" aria-hidden /> : null}
                    <span className={`relative mt-1.5 h-[11px] w-[11px] flex-shrink-0 rounded-full border-2 border-solid border-white ring-1 ${e.action === "revoke" || e.action === "reject" ? "bg-rose-500 ring-rose-200" : e.action === "approve" || e.action === "unrevoke" ? "bg-emerald-500 ring-emerald-200" : e.action === "request_info" ? "bg-amber-400 ring-amber-200" : "bg-violet-500 ring-violet-200"}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-neutral-900">{ACTION_LABELS[e.action] ?? titleCase(e.action.replace(/_/g, " "))}</span>
                      <span className="block text-[11.5px] text-neutral-500">{eatDateTime(e.createdAt)}{e.adminName ? `, ${e.adminName}` : ""}</span>
                      {e.note ? <span className="mt-1 block text-[12px] leading-snug text-neutral-600">{e.note}</span> : null}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </DriverPanel>
        </div>
      ) : null}
    </div>
  );
}

function StatusNote({ driver, stage, vettingHref }: { driver: Driver; stage: string; vettingHref: string }) {
  const map: Record<string, { tone: string; Icon: typeof ShieldX; text: string; cta: string }> = {
    Revoked: { tone: "border-rose-200 bg-rose-50 text-rose-900", Icon: ShieldX, text: `Access revoked${driver.revocationCaseRef ? ` (case ${driver.revocationCaseRef})` : ""}.${driver.revocationReason ? ` Reason: ${driver.revocationReason}` : ""}`, cta: "Restore or review" },
    "In review": { tone: "border-sky-200 bg-sky-50 text-sky-900", Icon: ClipboardCheck, text: "This application is waiting for your review.", cta: "Review now" },
    "Changes sent": { tone: "border-violet-200 bg-violet-50 text-violet-900", Icon: ClipboardCheck, text: "The driver sent the changes you asked for.", cta: "Check changes" },
    "Changes requested": { tone: "border-amber-200 bg-amber-50 text-amber-900", Icon: AlertTriangle, text: `Waiting for the driver to fix flagged items.${driver.kycNote ? ` Your note: ${driver.kycNote}` : ""}`, cta: "Open review" },
    Rejected: { tone: "border-neutral-200 bg-neutral-50 text-neutral-800", Icon: ShieldX, text: `Application rejected.${driver.kycNote ? ` Reason: ${driver.kycNote}` : ""}`, cta: "Open review" },
  };
  const m = map[stage];
  if (!m) return null;
  return (
    <div className={`drv-rise flex flex-col gap-2 rounded-lg border border-solid px-4 py-3 text-[13px] sm:flex-row sm:items-center ${m.tone}`}>
      <m.Icon className="h-4 w-4 flex-shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{m.text}</span>
      <Link href={vettingHref} className="inline-flex flex-shrink-0 items-center gap-1 text-[12.5px] font-semibold text-current no-underline hover:underline">
        {m.cta} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </div>
  );
}

type FieldDef = {
  key?: string;            // review key, when the field is part of vetting
  label: string;
  value: string | null | undefined;
  sub?: string | null;
  href?: string;           // mailto: / tel:
  copy?: boolean;
  plate?: boolean;
  secret?: boolean;
  wide?: boolean;
  badge?: "vip";
};

const REVIEW_LABELS: Record<string, string> = {
  name: "Full name", email: "Email", phone: "Phone", gender: "Gender", nationality: "Nationality",
  dateOfBirth: "Date of birth", nin: "National ID number", region: "Region", district: "District",
  operationArea: "Area", vehicleType: "Vehicle type", plateNumber: "Plate", licenseNumber: "Licence number",
  drivingLicense: "Driving licence", nationalId: "National ID", latra: "LATRA", insurance: "Insurance",
};

function ageOf(iso: string | null | undefined) {
  if (!iso) return null;
  const b = new Date(iso);
  if (Number.isNaN(b.getTime())) return null;
  const now = new Date();
  let a = now.getUTCFullYear() - b.getUTCFullYear();
  if (now.getUTCMonth() < b.getUTCMonth() || (now.getUTCMonth() === b.getUTCMonth() && now.getUTCDate() < b.getUTCDate())) a -= 1;
  return a >= 0 && a < 120 ? `${a} years old` : null;
}

function ProfilePanel({ driver, name, approvals, docs }: {
  driver: Driver;
  name: string;
  approvals: Record<string, string>;
  docs: Array<{ key: string; doc: Doc | null }>;
}) {
  const sections: Array<{ title: string; Icon: typeof IdCard; fields: FieldDef[] }> = [
    { title: "Identity", Icon: IdCard, fields: [
      { key: "name", label: "Full name", value: name, wide: true },
      { key: "gender", label: "Gender", value: driver.gender ? titleCase(driver.gender) : null },
      { key: "nationality", label: "Nationality", value: driver.nationality ? titleCase(driver.nationality) : null },
      { key: "dateOfBirth", label: "Date of birth", value: eatDate(driver.dateOfBirth) || null, sub: ageOf(driver.dateOfBirth) },
      { key: "nin", label: "National ID number", value: driver.nin ?? null, secret: true },
    ] },
    { title: "Contact", Icon: Mail, fields: [
      { key: "email", label: "Email", value: driver.email, href: driver.email ? `mailto:${driver.email}` : undefined, copy: true, wide: true },
      { key: "phone", label: "Phone", value: driver.phone, href: driver.phone ? `tel:${driver.phone}` : undefined, copy: true },
      { label: "Payout number", value: driver.paymentPhone ?? null, sub: driver.paymentPhone ? (driver.paymentVerified ? "Verified" : "Not verified") : "Needed before payouts", copy: true },
    ] },
    { title: "Vehicle", Icon: Car, fields: [
      { key: "vehicleType", label: "Type", value: vehicleLabel(driver.vehicleType) || null },
      { key: "plateNumber", label: "Plate", value: driver.plateNumber ?? null, plate: true },
      { key: "licenseNumber", label: "Licence number", value: driver.licenseNumber ?? null, copy: true },
      { label: "Service", value: driver.isVipDriver ? "VIP" : "Standard", badge: driver.isVipDriver ? "vip" : undefined },
    ] },
    { title: "Where they drive", Icon: MapPin, fields: [
      { key: "region", label: "Region", value: driver.region ? titleCase(driver.region) : null },
      { key: "district", label: "District", value: driver.district ? titleCase(driver.district) : null },
      { key: "operationArea", label: "Area", value: driver.operationArea ? titleCase(driver.operationArea) : null, wide: true },
    ] },
  ];

  // Review tracking over the 17 vetted items (13 details + 4 documents).
  const keys = Object.keys(REVIEW_LABELS);
  const hasValue: Record<string, boolean> = {};
  sections.forEach((s) => s.fields.forEach((f) => { if (f.key) hasValue[f.key] = Boolean(String(f.value ?? "").trim()); }));
  docs.forEach((d) => { hasValue[d.key] = Boolean(d.doc); });
  // An approved driver with no per-item record was approved as a whole: count every provided item.
  const wholeApproval = String(driver.kycStatus ?? "").toUpperCase() === "APPROVED_KYC" && !keys.some((k) => approvals[k]);
  const approved = wholeApproval ? keys.filter((k) => hasValue[k]).length : keys.filter((k) => approvals[k] === "approved").length;
  const flaggedKeys = keys.filter((k) => approvals[k] === "flagged");
  const missingKeys = keys.filter((k) => !hasValue[k]);
  const unchecked = Math.max(0, keys.length - approved - flaggedKeys.length);
  const pct = (n: number) => `${(n / keys.length) * 100}%`;

  return (
    <DriverPanel title="Profile" meta={`${approved} of ${keys.length} checked`}>
      {/* Review progress */}
      <div className="border-0 border-b border-solid border-neutral-200 px-4 py-3">
        <div className="flex h-1.5 overflow-hidden rounded-full bg-neutral-100" role="img" aria-label={`${approved} approved, ${flaggedKeys.length} flagged, ${unchecked} not checked`}>
          {approved ? <span className="drv-seg h-full bg-emerald-500" style={{ width: pct(approved) }} /> : null}
          {flaggedKeys.length ? <span className="drv-seg h-full bg-amber-400" style={{ width: pct(flaggedKeys.length) }} /> : null}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-neutral-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-emerald-500" aria-hidden />Approved <b className="font-semibold tabular-nums text-neutral-800">{approved}</b></span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-amber-400" aria-hidden />Flagged <b className="font-semibold tabular-nums text-neutral-800">{flaggedKeys.length}</b></span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-neutral-200" aria-hidden />Not checked <b className="font-semibold tabular-nums text-neutral-800">{unchecked}</b></span>
          {flaggedKeys.length || missingKeys.length ? (
            <span className="ml-auto truncate text-amber-700" title={[...flaggedKeys, ...missingKeys].map((k) => REVIEW_LABELS[k]).join(", ")}>
              {flaggedKeys.length ? `Flagged: ${flaggedKeys.map((k) => REVIEW_LABELS[k]).join(", ")}` : `Missing: ${missingKeys.map((k) => REVIEW_LABELS[k]).join(", ")}`}
            </span>
          ) : (
            <span className="ml-auto inline-flex items-center gap-1 text-emerald-700"><BadgeCheck className="h-3.5 w-3.5" aria-hidden />Everything provided</span>
          )}
        </div>
      </div>

      {/* 1px gaps over a grey ground draw full-length dividers between sections */}
      <div className="grid gap-px overflow-hidden rounded-b-lg bg-neutral-200 sm:grid-cols-2">
        {sections.map(({ title, Icon, fields }) => (
          <section key={title} className="min-w-0 bg-white px-4 py-3.5">
            <h3 className="m-0 mb-2.5 flex items-center gap-2 text-[12.5px] font-semibold text-neutral-800">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#02665e]/10 text-[#02665e]" aria-hidden><Icon className="h-3.5 w-3.5" /></span>
              {title}
            </h3>
            <dl className="m-0 grid grid-cols-2 gap-2">
              {fields.map((f) => <Field key={f.label} f={f} review={f.key ? approvals[f.key] ?? (wholeApproval && hasValue[f.key] ? "approved" : null) : null} />)}
            </dl>
          </section>
        ))}
      </div>
    </DriverPanel>
  );
}

function Field({ f, review }: { f: FieldDef; review: string | null }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const has = Boolean(String(f.value ?? "").trim());
  const text = has && f.secret && !shown ? `•••• ${String(f.value).slice(-4)}` : f.value;
  const doCopy = async () => {
    try { await navigator.clipboard.writeText(String(f.value)); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* clipboard blocked */ }
  };
  const ring = review === "flagged" ? "ring-amber-300 bg-amber-50/60" : "ring-transparent bg-neutral-50";
  return (
    <div className={`group/f relative min-w-0 rounded-md px-2.5 py-2 ring-1 transition-colors hover:bg-neutral-100/70 ${ring} ${f.wide ? "col-span-2" : ""}`}>
      <dt className="flex items-center gap-1.5 text-[11px] text-neutral-500">
        <span className="truncate">{f.label}</span>
        {review === "approved" ? <span title="Approved in review" className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-white"><Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden /></span> : null}
        {review === "flagged" ? <span title="Flagged in review" className="inline-flex items-center text-amber-600"><Flag className="h-3 w-3" aria-hidden /></span> : null}
      </dt>
      <dd className="m-0 mt-0.5 flex min-w-0 items-center gap-1.5">
        {!has ? (
          <span className="text-[13px] text-neutral-400">Not set</span>
        ) : f.plate ? (
          <span className="rounded-[3px] bg-amber-300/90 px-1.5 py-px font-mono text-[12.5px] font-bold tracking-[0.12em] text-neutral-900 ring-1 ring-neutral-900/20">{String(f.value).toUpperCase()}</span>
        ) : f.badge === "vip" ? (
          <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 text-[12px] font-semibold text-amber-800 ring-1 ring-amber-200"><Trophy className="h-3 w-3" aria-hidden />VIP</span>
        ) : f.href ? (
          <a href={f.href} className="min-w-0 truncate text-[13px] font-medium text-neutral-900 no-underline hover:text-[#02665e] hover:underline" title={String(f.value)}>
            {f.href.startsWith("tel:") ? <Phone className="mr-1 inline h-3 w-3 text-neutral-400" aria-hidden /> : null}{text}
          </a>
        ) : (
          <span className={`min-w-0 truncate text-[13px] font-medium text-neutral-900 ${f.secret ? "font-mono tracking-wide" : ""}`} title={f.secret && !shown ? undefined : String(f.value)}>{text}</span>
        )}
        {has && f.secret ? (
          <button type="button" onClick={() => setShown((v) => !v)} className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-semibold text-[#02665e] [font-family:inherit] hover:underline">{shown ? "Hide" : "Show"}</button>
        ) : null}
        {has && f.copy ? (
          <button type="button" onClick={doCopy} aria-label={`Copy ${f.label.toLowerCase()}`} title={copied ? "Copied" : "Copy"} className="ml-auto inline-flex h-5 w-5 flex-shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 opacity-0 transition-opacity hover:text-[#02665e] focus-visible:opacity-100 group-hover/f:opacity-100">
            {copied ? <Check className="h-3 w-3 text-emerald-600" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
          </button>
        ) : null}
      </dd>
      {f.sub ? <dd className={`m-0 mt-0.5 truncate text-[11px] ${f.label === "Payout number" && !f.value ? "text-amber-700" : "text-neutral-500"}`}>{f.sub}</dd> : null}
    </div>
  );
}

const TRIP_STATUS: Record<string, { label: string; chip: string }> = {
  IN_PROGRESS: { label: "On the road", chip: "bg-sky-50 text-sky-700" },
  CONFIRMED: { label: "Confirmed", chip: "bg-emerald-50 text-emerald-700" },
  PENDING: { label: "Waiting", chip: "bg-neutral-100 text-neutral-600" },
  COMPLETED: { label: "Completed", chip: "bg-emerald-50 text-emerald-700" },
  CANCELED: { label: "Cancelled", chip: "bg-orange-50 text-orange-700" },
};
const ACTIVE_TRIP = new Set(["IN_PROGRESS", "CONFIRMED", "PENDING"]);

function RecentTrips({ trips, allHref }: { trips: Trip[]; allHref: string }) {
  const at = (t: Trip) => new Date(t.scheduledDate || t.createdAt).getTime();
  const up = (t: Trip) => ACTIVE_TRIP.has(String(t.status).toUpperCase());
  // Live trips first, then the soonest upcoming; past trips newest first.
  const upcoming = trips.filter(up).sort((a, b) =>
    (String(b.status).toUpperCase() === "IN_PROGRESS" ? 1 : 0) - (String(a.status).toUpperCase() === "IN_PROGRESS" ? 1 : 0) || at(a) - at(b));
  const past = trips.filter((t) => !up(t)).sort((a, b) => at(b) - at(a));
  const sections = [
    { title: "On the road and upcoming", items: upcoming },
    { title: "Past trips", items: past },
  ].filter((s) => s.items.length);

  return (
    <DriverPanel title="Recent trips" meta={trips.length ? `latest ${trips.length}` : ""} action={<PanelLink href={allHref} label="All trips" />}>
      {trips.length === 0 ? (
        <p className="m-0 flex items-center gap-2 px-4 py-6 text-[13px] text-neutral-500"><Route className="h-4 w-4 text-neutral-400" aria-hidden /> No trips yet.</p>
      ) : (
        sections.map((s) => (
          <div key={s.title}>
            <p className="m-0 flex items-center justify-between border-0 border-b border-solid border-neutral-100 bg-neutral-50 px-4 py-1.5 text-[11.5px] font-semibold text-neutral-500">
              {s.title}<span className="tabular-nums">{s.items.length}</span>
            </p>
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {s.items.map((t, i) => <TripRow key={`${t.tripCode ?? t.createdAt}-${i}`} t={t} />)}
            </ul>
          </div>
        ))
      )}
    </DriverPanel>
  );
}

function TripRow({ t }: { t: Trip }) {
  const s = String(t.status ?? "").toUpperCase();
  const st = TRIP_STATUS[s] ?? { label: titleCase(s.replace(/_/g, " ")), chip: "bg-neutral-100 text-neutral-600" };
  const when = new Date(t.scheduledDate || t.createdAt);
  const part = (o: Intl.DateTimeFormatOptions) => when.toLocaleString("en-GB", { ...o, timeZone: EAT });
  const time = t.scheduledDate ? part({ hour: "2-digit", minute: "2-digit", hour12: false }) : null;
  const paid = String(t.paymentStatus ?? "").toUpperCase();
  const end = (e: TripEnd | undefined) => ({
    main: e?.place || e?.area || "Not recorded",
    sub: e?.place && e?.area ? e.area : null,
  });
  const from = end(t.from);
  const to = end(t.to);

  return (
    <li className="flex gap-3 px-4 py-3">
      {/* Date */}
      <span className="flex w-11 flex-shrink-0 flex-col items-center rounded-md border border-solid border-neutral-200 bg-white py-1" aria-hidden>
        <span className="text-[10px] font-semibold uppercase leading-none text-[#02665e]">{part({ month: "short" })}</span>
        <span className="mt-0.5 text-[17px] font-bold leading-none tabular-nums text-neutral-900">{part({ day: "numeric" })}</span>
        {time && time !== "00:00" && time !== "03:00" ? <span className="mt-1 text-[9.5px] tabular-nums leading-none text-neutral-400">{time}</span> : null}
      </span>

      {/* Route */}
      <span className="min-w-0 flex-1">
        <span className="relative block pl-4">
          <span className="absolute left-[3px] top-[7px] h-[calc(100%-14px)] w-px bg-neutral-200" aria-hidden />
          <span className="block min-w-0">
            <span className="absolute left-0 top-[5px] h-[7px] w-[7px] rounded-full bg-[#02665e]" aria-hidden />
            <span className="block truncate text-[13px] font-medium text-neutral-900" title={[from.main, from.sub].filter(Boolean).join(", ")}>{from.main}</span>
            {from.sub ? <span className="block truncate text-[11px] text-neutral-500">{from.sub}</span> : null}
          </span>
          <span className="relative mt-1 block min-w-0">
            <span className="absolute -left-4 top-[5px] h-[7px] w-[7px] rounded-[1px] bg-orange-500" aria-hidden />
            <span className="block truncate text-[13px] font-medium text-neutral-900" title={[to.main, to.sub].filter(Boolean).join(", ")}>{to.main}</span>
            {to.sub ? <span className="block truncate text-[11px] text-neutral-500">{to.sub}</span> : null}
          </span>
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className={`rounded px-1.5 py-px font-semibold ${st.chip}`}>{st.label}</span>
          {t.vehicleType ? <span className="rounded bg-neutral-100 px-1.5 py-px text-neutral-600">{titleCase(t.vehicleType)}</span> : null}
          {t.tripCode ? <span className="font-mono text-neutral-400">{t.tripCode}</span> : null}
        </span>
      </span>

      {/* Money */}
      <span className="flex flex-shrink-0 flex-col items-end gap-1">
        <span className="text-[13px] font-semibold tabular-nums text-neutral-900">{tzs(t.totalAmount)}</span>
        <span className={`text-[11px] font-medium ${paid === "PAID" ? "text-emerald-700" : paid === "REFUNDED" ? "text-violet-700" : "text-neutral-400"}`}>
          {paid === "PAID" ? "Paid" : paid === "REFUNDED" ? "Refunded" : "Not paid"}
        </span>
        {t.rating != null ? (
          <span className="inline-flex items-center gap-0.5 text-[11px] text-neutral-600"><span className="text-amber-500" aria-hidden>★</span>{t.rating.toFixed(1)}</span>
        ) : null}
      </span>
    </li>
  );
}

function PanelLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#02665e] no-underline hover:underline">
      {label} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
    </Link>
  );
}
