"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import apiClient from "@/lib/apiClient";
import { useAdminQueryId } from "@/lib/adminRecordRefs";
import TableRow from "@/components/TableRow";
import {
  ShieldCheck,
  ShieldX,
  Clock,
  ChevronRight,
  X,
  CheckCircle2,
  XCircle,
  MessageSquare,
  Car,
  FileText,
  User,
  MapPin,
  CreditCard,
  Eye,
  AlertCircle,
  AlertTriangle,
  Send,
  Loader2,
  History,
  ChevronLeft,
  Mail,
  Phone,
  UserCircle2,
  Globe,
  IdCard,
  Calendar,
  Star,
  BadgeCheck,
  Users,
  TrendingUp,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  RefreshCw,
  Check,
  Flag,
} from "lucide-react";

const api = apiClient;

type KycStatus = "PENDING_KYC" | "APPROVED_KYC" | "REJECTED_KYC";
type Tab = "PENDING_KYC" | "APPROVED_KYC" | "REJECTED_KYC" | "REVOKED";

type DriverRow = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  kycStatus: KycStatus | null;
  kycNote?: string | null;
  needsKycFix?: boolean;
  kycResubmitted?: boolean;
  suspendedAt?: string | null;
  isRevoked?: boolean;
  revocationReason?: string | null;
  revocationCaseRef?: string | null;
  vehicleType: string | null;
  plateNumber: string | null;
  licenseNumber: string | null;
  operationArea: string | null;
  region: string | null;
  district: string | null;
  isVipDriver: boolean;
  createdAt: string;
  paymentVerified: boolean | null;
};

type FieldApprovalStatus = 'approved' | 'flagged';
type FieldApprovalsMap = Record<string, FieldApprovalStatus>;
type AuditEntry = { id: number; action: string; note: string | null; fieldApprovals: FieldApprovalsMap | null; createdAt: string; adminId: number | null; adminName?: string | null; };

const FIELD_LABELS: Record<string, string> = {
  name: 'Full Name',
  email: 'Email',
  phone: 'Phone Number',
  gender: 'Gender',
  nationality: 'Nationality',
  dateOfBirth: 'Date of Birth',
  nin: 'National ID Number',
  region: 'Region',
  district: 'District',
  operationArea: 'Operation Area',
  vehicleType: 'Vehicle Type',
  plateNumber: 'Plate Number',
  licenseNumber: 'Licence Number',
  paymentPhone: 'Payment Phone',
  drivingLicense: 'Driving Licence',
  nationalId: 'National ID',
  latra: 'LATRA Certificate',
  insurance: 'Insurance',
};

type DriverDetail = DriverRow & {
  gender: string | null;
  nationality: string | null;
  dateOfBirth?: string | null;
  nin: string | null;
  district: string | null;
  isDisabled?: boolean;
  paymentPhone: string | null;
  payout: any;
  kycFieldApprovals?: FieldApprovalsMap | null;
  documents?: any[];
};

function formatDate(iso: string | null | undefined) {
  if (!iso) return "Not recorded";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
}

function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "Not recorded";
  const d = new Date(iso);
  const date = d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${date}, ${time}`;
}

function formatStoredDate(value: string | null | undefined) {
  if (!value) return "";
  return String(value).split('T')[0];
}

function formatFieldLabel(key: string) {
  return FIELD_LABELS[key] ?? key;
}

/** Collapse consecutive field_review entries with identical fieldApprovals — keep only the latest. */
function deduplicateAuditLogs(logs: AuditEntry[]): AuditEntry[] {
  const result: AuditEntry[] = [];
  for (const entry of logs) {
    if (
      entry.action === "field_review" &&
      result.length > 0 &&
      result[result.length - 1].action === "field_review" &&
      JSON.stringify(result[result.length - 1].fieldApprovals) === JSON.stringify(entry.fieldApprovals)
    ) {
      // Replace with the newer entry (logs are newest-first, so keep the first seen)
      continue;
    }
    result.push(entry);
  }
  return result;
}

// One status vocabulary for the list, the drawer and the avatar ring. Classes spelled out for Tailwind.
function statusTone(status: KycStatus | null, needsFix?: boolean, suspendedAt?: string | null, resubmitted?: boolean) {
  if (suspendedAt) return { label: "Revoked", text: "text-rose-700", dot: "bg-rose-600", ring: "ring-rose-400" };
  if (status === "APPROVED_KYC") return { label: "Approved", text: "text-emerald-700", dot: "bg-emerald-500", ring: "ring-emerald-500" };
  if (status === "REJECTED_KYC") return { label: "Rejected", text: "text-rose-600", dot: "bg-rose-500", ring: "ring-rose-400" };
  if (status === "PENDING_KYC" && needsFix) return { label: "Changes requested", text: "text-amber-700", dot: "bg-amber-500", ring: "ring-amber-400" };
  if (status === "PENDING_KYC" && resubmitted) return { label: "Changes sent", text: "text-violet-700", dot: "bg-violet-500", ring: "ring-violet-400" };
  if (status === "PENDING_KYC") return { label: "New",text: "text-sky-700", dot: "bg-sky-500", ring: "ring-sky-400" };
  return { label: "No status", text: "text-neutral-500", dot: "bg-neutral-400", ring: "ring-neutral-300" };
}

function VettingStatusPill({ status, needsFix, suspendedAt, resubmitted }: { status: KycStatus | null; needsFix?: boolean; suspendedAt?: string | null; resubmitted?: boolean }) {
  const tone = statusTone(status, needsFix, suspendedAt, resubmitted);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-medium ${tone.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden />
      {tone.label}
    </span>
  );
}

function initialsOf(name: string | null | undefined) {
  return String(name ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "D";
}

function timeAgo(iso: string | null | undefined) {
  if (!iso) return "";
  const hours = Math.floor((Date.now() - new Date(iso).getTime()) / 3.6e6);
  if (hours < 1) return "Just now";
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

// A field as a compact cell with its own approve and flag controls.
// What the driver did with an item that was flagged in the last change request.
function ChangeTag({ change }: { change?: "updated" | "unchanged" | null }) {
  if (!change) return null;
  return change === "updated" ? (
    <span className="ml-1.5 inline-flex flex-shrink-0 items-center gap-0.5 rounded bg-sky-100 px-1.5 py-px align-middle text-[10px] font-semibold text-sky-800">
      <RefreshCw className="h-2.5 w-2.5" aria-hidden /> Updated
    </span>
  ) : (
    <span className="ml-1.5 inline-flex flex-shrink-0 items-center rounded bg-neutral-100 px-1.5 py-px align-middle text-[10px] font-semibold text-neutral-600">
      Not changed
    </span>
  );
}

function InfoRow({ label, value, fieldKey, fieldStatus, onToggle, change }: {
  label: string;
  value: string | null | undefined;
  fieldKey?: string;
  fieldStatus?: FieldApprovalStatus | null;
  onToggle?: (key: string, status: FieldApprovalStatus) => void;
  change?: "updated" | "unchanged" | null;
}) {
  const v = String(value ?? "").trim();
  // A required value the driver never gave: nothing to approve, it is simply missing.
  const missing = Boolean(fieldKey) && !v;
  return (
    <div
      className={`min-w-0 rounded border border-solid px-3 py-2 transition-colors ${
        missing ? "border-dashed border-amber-300 bg-amber-50/50" :
        fieldStatus === "approved" ? "border-emerald-200 bg-emerald-50/50" :
        fieldStatus === "flagged" ? "border-orange-200 bg-orange-50/70" :
        change === "updated" ? "border-sky-200 bg-sky-50/50" :
        "border-neutral-200 bg-white"
      }`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="m-0 flex min-w-0 items-center text-[11px] text-neutral-500"><span className="truncate">{label}</span><ChangeTag change={change} /></p>
          <p className={`m-0 mt-0.5 break-words text-[13px] leading-snug ${v ? "font-medium text-neutral-900" : missing ? "font-semibold text-amber-700" : "italic text-neutral-400"}`}>{v || (missing ? "Missing" : "Not provided")}</p>
        </div>
        {fieldKey && onToggle && !missing ? (
          <div className="flex flex-shrink-0 items-center gap-1">
            <button
              type="button"
              title={fieldStatus === "approved" ? "Approved. Click to undo" : "Approve"}
              aria-label={`Approve ${label}`}
              aria-pressed={fieldStatus === "approved"}
              onClick={() => onToggle(fieldKey, "approved")}
              className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-solid transition-colors ${
                fieldStatus === "approved"
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-neutral-200 bg-white text-neutral-400 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
              }`}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
            </button>
            {fieldStatus !== "approved" && (
              <button
                type="button"
                title={fieldStatus === "flagged" ? "Flagged. Click to undo" : "Flag for correction"}
                aria-label={`Flag ${label}`}
                aria-pressed={fieldStatus === "flagged"}
                onClick={() => onToggle(fieldKey, "flagged")}
                className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-solid transition-colors ${
                  fieldStatus === "flagged"
                    ? "border-orange-500 bg-orange-500 text-white"
                    : "border-neutral-200 bg-white text-neutral-400 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-600"
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ) : fieldStatus === "approved" ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" aria-label="Approved" />
        ) : null}
      </div>
    </div>
  );
}

// A document as a tile: what it is, its state, open it, approve or flag it.
function DocLink({ label, url, expiryInfo, docId, docStatus, rejectionReason, fieldKey, fieldStatus, onToggle, onReviewDoc, change }: {
  change?: "updated" | "unchanged" | null;
  label: string;
  url?: string | null;
  expiryInfo?: string | null;
  docId?: number | null;
  docStatus?: string | null;
  rejectionReason?: string | null;
  fieldKey?: string;
  fieldStatus?: FieldApprovalStatus | null;
  onToggle?: (key: string, status: FieldApprovalStatus) => void;
  onReviewDoc?: (docId: number, action: "approve" | "reject" | "pending") => void;
}) {
  const normalizedDocStatus = String(docStatus ?? "").toUpperCase();
  const canReviewDoc = typeof docId === "number" && docId > 0;
  const visual = normalizedDocStatus === "APPROVED" ? "approved" : normalizedDocStatus === "REJECTED" ? "flagged" : fieldStatus;
  const reviewable = Boolean(url && fieldKey && (onToggle || onReviewDoc));
  const act = (kind: "approve" | "reject" | "pending", fallback: FieldApprovalStatus) => {
    if (canReviewDoc) onReviewDoc?.(docId as number, kind);
    else if (fieldKey) onToggle?.(fieldKey, fallback);
  };

  return (
    <div
      className={`flex min-w-0 flex-col rounded border border-solid p-3 transition-colors ${
        visual === "approved" ? "border-emerald-200 bg-emerald-50/50" :
        visual === "flagged" ? "border-orange-200 bg-orange-50/70" :
        change === "updated" && url ? "border-sky-300 bg-sky-50/60" :
        url ? "border-neutral-200 bg-white" : "border-dashed border-neutral-300 bg-neutral-50/60"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span className={`inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md ${
          visual === "approved" ? "bg-emerald-600 text-white" : visual === "flagged" ? "bg-orange-100 text-orange-700" : change === "updated" ? "bg-sky-100 text-sky-700" : "bg-neutral-100 text-neutral-500"
        }`} aria-hidden>
          {visual === "approved" ? <Check className="h-4 w-4" strokeWidth={3} /> : <FileText className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="m-0 flex min-w-0 items-center text-[13px] font-semibold text-neutral-900"><span className="truncate">{label}</span><ChangeTag change={change} /></p>
          <p className={`m-0 mt-0.5 truncate text-[11.5px] ${url ? "text-neutral-500" : "italic text-neutral-400"}`}>
            {!url ? "Not uploaded" : visual === "approved" ? "Approved" : visual === "flagged" ? "Flagged" : change === "updated" ? "New copy, check it again" : "Awaiting check"}
            {url && expiryInfo ? ` · Expires ${expiryInfo}` : ""}
          </p>
        </div>
      </div>
      {normalizedDocStatus === "REJECTED" && rejectionReason && (
        <p className="m-0 mt-2 text-[11.5px] font-medium text-orange-700">{rejectionReason}</p>
      )}
      {(url || reviewable) && (
        <div className="mt-2.5 flex items-center gap-1.5">
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-solid border-neutral-200 bg-white px-2 text-[12px] font-semibold text-neutral-700 no-underline transition-colors hover:border-neutral-300 hover:bg-neutral-50"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden />
              Open
            </a>
          )}
          {reviewable && (
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                title={visual === "approved" ? "Approved. Click to undo" : "Approve document"}
                aria-label={`Approve ${label}`}
                onClick={() => (visual === "approved" ? act("pending", "approved") : act("approve", "approved"))}
                className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-solid transition-colors ${
                  visual === "approved"
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-neutral-200 bg-white text-neutral-400 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                }`}
              >
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
              </button>
              {visual !== "approved" && (
                <button
                  type="button"
                  title="Flag document for correction"
                  aria-label={`Flag ${label}`}
                  onClick={() => act("reject", "flagged")}
                  className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-solid transition-colors ${
                    visual === "flagged"
                      ? "border-orange-500 bg-orange-500 text-white"
                      : "border-neutral-200 bg-white text-neutral-400 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-600"
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function DriverVettingPage() {
  const [tab, setTab] = useState<Tab>("PENDING_KYC");
  const [items, setItems] = useState<DriverRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [counts, setCounts] = useState<Record<Tab, number>>({ PENDING_KYC: 0, APPROVED_KYC: 0, REJECTED_KYC: 0, REVOKED: 0 });

  const [selected, setSelected] = useState<DriverDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  // Set when the full record did not load; fatal means only the list row is on screen.
  const [detailError, setDetailError] = useState<{ text: string; fatal: boolean } | null>(null);

  const [actionLoading, setActionLoading] = useState(false);
  const [actionNote, setActionNote] = useState("");
  const [showNoteInput, setShowNoteInput] = useState<"reject" | "request_info" | "revoke" | "unrevoke" | null>(null);
  const [revokeReason, setRevokeReason] = useState<string>("");
  const [revokePolicyAgreed, setRevokePolicyAgreed] = useState(false);
  const [unrevokeReason, setUnrevokeReason] = useState<string>("");
  // Free text for the "Other" reason on revoke or restore.
  const [reasonDetail, setReasonDetail] = useState<string>("");
  const [unrevokePolicyAgreed, setUnrevokePolicyAgreed] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [fieldApprovals, setFieldApprovals] = useState<FieldApprovalsMap>({});
  const [_saveFieldsLoading, _setSaveFieldsLoading] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [totalItems, setTotalItems] = useState(0);

  // Search: typed text, applied after a short pause.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Audit history
  const [detailTab, setDetailTab] = useState<"details" | "audit">("details");
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  function toggleSort(col: string) {
    if (sortCol === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortCol(col); setSortDir("asc"); }
  }

  const sortedItems = [...items].sort((a, b) => {
    if (!sortCol) return 0;
    let av: any, bv: any;
    if (sortCol === "createdAt") {
      av = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      bv = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    } else {
      av = (a as any)[sortCol] ?? "";
      bv = (b as any)[sortCol] ?? "";
    }
    if (typeof av === "string") av = av.toLowerCase();
    if (typeof bv === "string") bv = bv.toLowerCase();
    if (av < bv) return sortDir === "asc" ? -1 : 1;
    if (av > bv) return sortDir === "asc" ? 1 : -1;
    return 0;
  });

  function toggleFieldApproval(fieldKey: string, status: FieldApprovalStatus) {
    setFieldApprovals(prev => {
      const next = prev[fieldKey] === status
        ? (() => { const n = { ...prev }; delete n[fieldKey]; return n; })()
        : { ...prev, [fieldKey]: status };
      // Auto-save silently after each toggle (field_review = no notification)
      if (selected) {
        api.patch(`/api/admin/drivers/${selected.id}/kyc`, { action: "field_review", fieldApprovals: next })
          .catch(() => {/* non-fatal */});
      }
      return next;
    });
  }

  async function reviewDriverDoc(docId: number, action: 'approve' | 'reject' | 'pending', fieldKey?: string) {
    if (!selected) return;
    try {
      const base = `/api/admin/drivers/${selected.id}/documents/${docId}`;
      let resp: any;
      if (action === 'approve') resp = await api.post(`${base}/approve`);
      else if (action === 'reject') {
        resp = await api.post(`${base}/reject`, { reason: "" });
      } else resp = await api.post(`${base}/pending`);

      const updatedDoc = resp?.data?.doc ?? resp?.data?.data?.doc ?? null;
      if (updatedDoc) {
        setSelected(prev => {
          if (!prev) return prev;
          const docs: any[] = Array.isArray((prev as any).documents) ? (prev as any).documents : [];
          const nextDocs = docs.map((d: any) => (d?.id === updatedDoc.id ? { ...d, ...updatedDoc } : d));
          return { ...prev, documents: nextDocs } as any;
        });
      }

      // Keep the legacy fieldApprovals map in sync for docs
      if (fieldKey) {
        setFieldApprovals(prev => {
          const next = { ...(prev ?? {}) } as any;
          if (action === 'approve') next[fieldKey] = 'approved';
          else if (action === 'reject') next[fieldKey] = 'flagged';
          else delete next[fieldKey];
          return next;
        });
      }
    } catch (e: any) {
      setActionMsg({ type: 'error', text: e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Document review failed' });
    }
  }

  const load = useCallback(async (activeTab: Tab, currentPage = 1, q = "") => {
    setLoading(true);
    try {
      const r = await api.get("/api/admin/drivers", {
        params: { status: activeTab, page: currentPage, pageSize, ...(q ? { q } : {}) },
      });
      setItems(r.data?.items ?? []);
      setTotalItems(r.data?.total ?? 0);
    } catch {
      setItems([]);
      setTotalItems(0);
    } finally {
      setLoading(false);
    }
  }, [pageSize]);

  const loadCounts = useCallback(async () => {
    try {
      const [p, a, r, revoked] = await Promise.all([
        api.get("/api/admin/drivers", { params: { status: "PENDING_KYC", page: 1, pageSize: 1 } }),
        api.get("/api/admin/drivers", { params: { status: "APPROVED_KYC", page: 1, pageSize: 1 } }),
        api.get("/api/admin/drivers", { params: { status: "REJECTED_KYC", page: 1, pageSize: 1 } }),
        api.get("/api/admin/drivers", { params: { status: "REVOKED", page: 1, pageSize: 1 } }),
      ]);
      setCounts({
        PENDING_KYC: p.data?.total ?? 0,
        APPROVED_KYC: a.data?.total ?? 0,
        REJECTED_KYC: r.data?.total ?? 0,
        REVOKED: revoked.data?.total ?? 0,
      });
    } catch { /* best-effort */ }
  }, []);

  // A driver file links here as ?driver=<ref>; open that driver's review once.
  const [deepRef, setDeepRef] = useState<string | null>(null);
  useEffect(() => { setDeepRef(new URLSearchParams(window.location.search).get("driver")); }, []);
  const deepId = useAdminQueryId("driver", deepRef, "driver");
  const deepOpened = useRef(false);
  useEffect(() => {
    if (!deepId || deepOpened.current) return;
    deepOpened.current = true;
    void openDetail({ id: deepId } as DriverRow);
  }, [deepId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => { setPage(1); load(tab, 1, search); }, [tab, search, load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(tab, page, search); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadAudit = useCallback(async (driverId: number) => {
    setAuditLoading(true);
    try {
      const r = await api.get(`/api/admin/drivers/${driverId}/kyc-audit`);
      setAuditLogs(r.data?.logs ?? []);
    } catch {
      setAuditLogs([]);
    } finally {
      setAuditLoading(false);
    }
  }, []);

  async function openDetail(row: DriverRow) {
    setSelected(row as DriverDetail);
    setDetailLoading(true);
    setDetailTab("details");
    setDetailError(null);
    setActionMsg(null);
    setActionNote("");
    setShowNoteInput(null);
    setFieldApprovals({});
    setAuditLogs([]);
    setRevokeReason("");
    setRevokePolicyAgreed(false);
    setUnrevokeReason("");
    setReasonDetail("");
    setUnrevokePolicyAgreed(false);
    try {
      const [detailRes] = await Promise.all([
        api.get(`/api/admin/drivers/${row.id}`),
        loadAudit(row.id),
      ]);
      const d = detailRes.data?.driver;
      if (d) {
        setSelected({ ...row, ...d });
        const saved = d.kycFieldApprovals;
        if (saved && typeof saved === "object") setFieldApprovals(saved as FieldApprovalsMap);
        const unavailable: string[] = Array.isArray(d.unavailableFields) ? d.unavailableFields : [];
        if (unavailable.length) {
          setDetailError({ text: `These fields could not be read from the database: ${unavailable.map(formatFieldLabel).join(", ")}. Check that the latest migrations are applied.`, fatal: false });
        }
      } else {
        setDetailError({ text: "The full record did not load, so details and documents are not shown.", fatal: true });
      }
    } catch (e: any) {
      const status = e?.response?.status;
      setDetailError({ text: `The full record did not load${status ? ` (error ${status})` : ""}, so details and documents are not shown.`, fatal: true });
    } finally {
      setDetailLoading(false);
    }
  }

  async function doAction(action: "approve" | "reject" | "request_info" | "revoke" | "unrevoke", overrideNote?: string, opts?: { resend?: boolean }) {
    if (!selected) return;
    setActionLoading(true);
    setActionMsg(null);
    try {
      const response = await api.patch(`/api/admin/drivers/${selected.id}/kyc`, {
        action,
        reason: (action === "reject" || action === "revoke" || action === "unrevoke") ? (overrideNote ?? actionNote) : undefined,
        note: action === "request_info" ? (overrideNote ?? actionNote) : undefined,
        fieldApprovals: (action === "request_info" || action === "approve") ? fieldApprovals : undefined,
        ...(opts?.resend ? { resend: true } : {}),
      });
      const newStatus =
        (action === "approve" || action === "unrevoke") ? "APPROVED_KYC" :
        (action === "reject" || action === "revoke") ? "REJECTED_KYC" : "PENDING_KYC";
      const suspendedAt = action === "revoke" ? (response.data?.suspendedAt ?? new Date().toISOString()) : null;
      const revocationCaseRef = action === "revoke" ? (response.data?.revocationCaseRef ?? null) : null;
      const resolutionNote = overrideNote ?? actionNote;
      setSelected(prev => prev ? {
        ...prev,
        kycStatus: newStatus as KycStatus,
        suspendedAt,
        isRevoked: action === "revoke",
        revocationReason: action === "revoke" ? resolutionNote : null,
        revocationCaseRef,
        kycNote: (action === "reject" || action === "revoke" || action === "request_info") ? resolutionNote : null,
        needsKycFix: action === "request_info",
      } : prev);
      setItems(prev => prev.map(d => d.id === selected.id ? {
        ...d,
        kycStatus: newStatus as KycStatus,
        suspendedAt,
        isRevoked: action === "revoke",
        revocationReason: action === "revoke" ? resolutionNote : null,
        revocationCaseRef,
        kycNote: (action === "reject" || action === "revoke" || action === "request_info") ? resolutionNote : null,
        needsKycFix: action === "request_info",
      } : d));
      if (action !== "request_info") {
        setItems(prev => prev.filter(d => d.id !== selected.id));
        setFieldApprovals({});
      }
      setActionMsg({
        type: "success",
        text: action === "approve" ? "Driver approved successfully." :
              action === "revoke" ? "Driver access revoked. The driver has been notified via SMS and email." :
              action === "unrevoke" ? "Driver suspension lifted. The driver has been notified with a dedicated restoration message." :
              action === "reject" ? "Driver application rejected." :
              "Field reviews saved and driver notified.",
      });
      setShowNoteInput(null);
      setActionNote("");
      setRevokeReason("");
      setRevokePolicyAgreed(false);
            setUnrevokeReason("");
            setReasonDetail("");
            setUnrevokePolicyAgreed(false);
      loadCounts();
      // Reload audit logs to reflect the new action
      if (selected) loadAudit(selected.id);
    } catch (e: any) {
      const payload = e?.response?.data ?? {};
      if (payload?.error === "request_already_sent") {
        setSelected(prev => prev ? { ...prev, kycNote: payload.kycNote ?? prev.kycNote ?? "Change request sent", needsKycFix: true } : prev);
        setActionMsg({ type: "error", text: "Already sent. The driver has an open change request; it clears when they resubmit." });
        return;
      }
      const details = [
        ...(Array.isArray(payload?.missingFields) ? [`Missing fields: ${payload.missingFields.join(', ')}`] : []),
        ...(Array.isArray(payload?.missingDocuments) ? [`Missing documents: ${payload.missingDocuments.join(', ')}`] : []),
        ...(Array.isArray(payload?.missingApprovals) ? [`Missing approvals: ${payload.missingApprovals.join(', ')}`] : []),
      ];
      setActionMsg({
        type: "error",
        text: [payload?.message || payload?.error || e?.message || "Action failed", ...details].filter(Boolean).join(' '),
      });
    } finally {
      setActionLoading(false);
    }
  }

  const total = counts.PENDING_KYC + counts.APPROVED_KYC + counts.REJECTED_KYC + counts.REVOKED;
  const approvalRate = total > 0 ? Math.round((counts.APPROVED_KYC / total) * 100) : 0;
  const payoutObj = (selected?.payout && typeof selected.payout === "object") ? selected.payout as any : {};
  const selectedRevoked = Boolean(selected?.suspendedAt);
  const fieldsLocked = Boolean(selected?.suspendedAt) || selected?.kycStatus === "APPROVED_KYC";
  const selectedDocuments: any[] = Array.isArray(selected?.documents) ? selected.documents : [];
  const getSelectedDoc = (types: string[]) => types.map((t) => selectedDocuments.find((doc) => String(doc?.type ?? '').toUpperCase() === t)).find(Boolean) ?? null;
  const selectedLicenseDoc = getSelectedDoc(['DRIVER_LICENSE', 'DRIVING_LICENSE', 'DRIVER_LICENCE', 'DRIVING_LICENCE', 'LICENSE']);
  const selectedNationalIdDoc = getSelectedDoc(['NATIONAL_ID', 'ID', 'PASSPORT']);
  const selectedLatraDoc = getSelectedDoc(['VEHICLE_REGISTRATION', 'LATRA', 'VEHICLE_REG']);
  const selectedInsuranceDoc = getSelectedDoc(['INSURANCE']);
  const selectedLicenseExpiry = String(selectedLicenseDoc?.metadata?.expiresOn ?? selectedLicenseDoc?.metadata?.expiresAt ?? '').split('T')[0] || null;
  const selectedInsuranceExpiry = String(selectedInsuranceDoc?.metadata?.expiresOn ?? selectedInsuranceDoc?.metadata?.expiresAt ?? '').split('T')[0] || null;
  const resolvedLicenseUrl = selectedLicenseDoc?.url || payoutObj?.drivingLicenseUrl || selected?.payout?.drivingLicenseUrl || null;
  const resolvedNationalIdUrl = selectedNationalIdDoc?.url || payoutObj?.nationalIdUrl || selected?.payout?.nationalIdUrl || null;
  const resolvedLatraUrl = selectedLatraDoc?.url || payoutObj?.latraUrl || payoutObj?.vehicleRegistrationUrl || selected?.payout?.latraUrl || selected?.payout?.vehicleRegistrationUrl || null;
  const resolvedInsuranceUrl = selectedInsuranceDoc?.url || payoutObj?.insuranceUrl || selected?.payout?.insuranceUrl || null;
  const missingRequiredFields = [
    !String(selected?.name ?? '').trim() ? 'full name' : null,
    !String(selected?.email ?? '').trim() ? 'email' : null,
    !String(selected?.phone ?? '').trim() ? 'phone' : null,
    !String(selected?.gender ?? '').trim() ? 'gender' : null,
    !String(selected?.nationality ?? '').trim() ? 'nationality' : null,
    !(selected as DriverDetail | null)?.dateOfBirth ? 'date of birth' : null,
    !String((selected as DriverDetail | null)?.nin ?? '').trim() ? 'NIN' : null,
    !String(selected?.region ?? '').trim() ? 'region' : null,
    !String(selected?.district ?? '').trim() ? 'district' : null,
    !String(selected?.operationArea ?? '').trim() ? 'operation area' : null,
    !String(selected?.vehicleType ?? '').trim() ? 'vehicle type' : null,
    !String(selected?.plateNumber ?? '').trim() ? 'plate number' : null,
    !String(selected?.licenseNumber ?? '').trim() ? 'licence number' : null,
    // Payout account is set up after approval from the driver dashboard.
  ].filter(Boolean) as string[];
  const missingRequiredDocuments = [
    !resolvedLicenseUrl ? 'driving licence' : null,
    !resolvedNationalIdUrl ? 'National ID' : null,
    !resolvedLatraUrl ? 'vehicle registration' : null,
    !resolvedInsuranceUrl ? 'insurance certificate' : null,
  ].filter(Boolean) as string[];
  const approvalBlockedReasons = [
    ...(missingRequiredFields.length > 0 ? [`Missing fields: ${missingRequiredFields.join(', ')}`] : []),
    ...(missingRequiredDocuments.length > 0 ? [`Missing documents: ${missingRequiredDocuments.join(', ')}`] : []),
  ];
  const REQUIRED_FIELDS = [
    'name', 'email', 'phone', 'gender', 'nationality', 'dateOfBirth', 'nin',
    'region', 'district', 'operationArea',
    'vehicleType', 'plateNumber', 'licenseNumber',
    'drivingLicense', 'nationalId', 'latra', 'insurance',
  ];
  const flaggedFields = Object.entries(fieldApprovals).filter(([, v]) => v === "flagged").map(([k]) => k);
  const approvedFields = Object.entries(fieldApprovals).filter(([, v]) => v === "approved").map(([k]) => k);
  const reviewedCount = REQUIRED_FIELDS.filter(k => fieldApprovals[k] === 'approved').length;
  const allFieldsApproved = reviewedCount === REQUIRED_FIELDS.length;
  const canGrantFinalApproval = allFieldsApproved && approvalBlockedReasons.length === 0;
  const fa = (key: string) => fieldApprovals[key] ?? null;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  const tabs: { key: Tab; label: string; title: string }[] = [
    { key: "PENDING_KYC", label: "Pending review", title: "Pending review" },
    { key: "APPROVED_KYC", label: "Approved", title: "Approved drivers" },
    { key: "REJECTED_KYC", label: "Rejected", title: "Rejected applications" },
    { key: "REVOKED", label: "Revoked", title: "Revoked drivers" },
  ];
  const activeTab = tabs.find((t) => t.key === tab) ?? tabs[0];

  // Review sections: one definition drives the grids, the per-section counts and "Approve all details".
  const toggle = !fieldsLocked ? toggleFieldApproval : undefined;
  const sd = selected as DriverDetail | null;
  type ReviewCell = { label: string; value: string | null | undefined; key?: string };
  const reviewSections: { title: string; cells: ReviewCell[] }[] = sd ? [
    {
      title: "Personal",
      cells: [
        { label: "Full name", value: sd.name, key: "name" },
        { label: "Email", value: sd.email, key: "email" },
        { label: "Phone", value: sd.phone, key: "phone" },
        { label: "Date of birth", value: formatStoredDate(sd.dateOfBirth), key: "dateOfBirth" },
        { label: "Gender", value: sd.gender, key: "gender" },
        { label: "Nationality", value: sd.nationality, key: "nationality" },
        { label: "NIN", value: sd.nin, key: "nin" },
      ],
    },
    {
      title: "Driving",
      cells: [
        { label: "Vehicle type", value: sd.vehicleType === "Vehicle" ? "Car or van" : sd.vehicleType, key: "vehicleType" },
        { label: "Plate number", value: sd.plateNumber, key: "plateNumber" },
        { label: "Licence number", value: sd.licenseNumber, key: "licenseNumber" },
        { label: "Licence expiry", value: selectedLicenseExpiry },
        { label: "VIP class", value: sd.isVipDriver ? "VIP declared" : "Standard" },
      ],
    },
    {
      title: "Operating area",
      cells: [
        { label: "Region", value: sd.region, key: "region" },
        { label: "District", value: sd.district, key: "district" },
        { label: "Ward or area", value: sd.operationArea, key: "operationArea" },
      ],
    },
  ] : [];
  const detailKeysWithValues = reviewSections.flatMap((s) => s.cells).filter((c) => c.key && String(c.value ?? "").trim()).map((c) => c.key as string);
  const pendingDetailKeys = detailKeysWithValues.filter((k) => fieldApprovals[k] !== "approved" && fieldApprovals[k] !== "flagged");

  function approveAllDetails() {
    if (!selected || pendingDetailKeys.length === 0) return;
    setFieldApprovals((prev) => {
      const next = { ...prev };
      pendingDetailKeys.forEach((k) => { next[k] = "approved"; });
      api.patch(`/api/admin/drivers/${selected.id}/kyc`, { action: "field_review", fieldApprovals: next }).catch(() => { /* non-fatal */ });
      return next;
    });
  }

  const selectedTone = selected ? statusTone(selected.kycStatus, selected.needsKycFix, selected.suspendedAt, selected.kycResubmitted) : null;
  const displayName = String(selected?.name ?? "").toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase());

  // Scores: how complete the application is, and how much of it has been verified.
  const hasValue = (v: unknown) => Boolean(String(v ?? "").trim());
  const scoreGroups = sd ? [
    { label: "Personal", have: reviewSections[0].cells.filter((c) => hasValue(c.value)).length, total: reviewSections[0].cells.length },
    { label: "Driving", have: [sd.vehicleType, sd.plateNumber, sd.licenseNumber, selectedLicenseExpiry].filter(hasValue).length, total: 4 },
    { label: "Operating area", have: reviewSections[2].cells.filter((c) => hasValue(c.value)).length, total: reviewSections[2].cells.length },
    { label: "Documents", have: [resolvedLicenseUrl, resolvedNationalIdUrl, resolvedLatraUrl, resolvedInsuranceUrl].filter(Boolean).length, total: 4 },
  ] : [];
  const providedCount = scoreGroups.reduce((n, g) => n + g.have, 0);
  const possibleCount = scoreGroups.reduce((n, g) => n + g.total, 0);
  const completeness = possibleCount ? Math.round((providedCount / possibleCount) * 100) : 0;
  const verifiedPct = Math.round((reviewedCount / REQUIRED_FIELDS.length) * 100);
  const missingAll = [...missingRequiredFields, ...missingRequiredDocuments];

  const fieldLabelsForNote: Record<string, string> = {
    name: "Full name", email: "Email", phone: "Phone number", gender: "Gender", nationality: "Nationality",
    dateOfBirth: "Date of birth", nin: "NIN", region: "Region", district: "District", operationArea: "Operating area",
    plateNumber: "Plate number", vehicleType: "Vehicle type", licenseNumber: "Licence number",
    latra: "LATRA certificate", insurance: "Insurance", nationalId: "National ID", drivingLicense: "Driving licence",
  };

  // Decision: every required check as one state, so the bar can show where the review stands.
  const valueByKey: Record<string, unknown> = {
    ...Object.fromEntries(reviewSections.flatMap((sec) => sec.cells).filter((c) => c.key).map((c) => [c.key as string, c.value])),
    drivingLicense: resolvedLicenseUrl, nationalId: resolvedNationalIdUrl, latra: resolvedLatraUrl, insurance: resolvedInsuranceUrl,
  };
  type CheckState = "approved" | "flagged" | "missing" | "open";
  const checks: { key: string; label: string; state: CheckState }[] = REQUIRED_FIELDS.map((key) => ({
    key,
    label: fieldLabelsForNote[key] ?? formatFieldLabel(key),
    state: fieldApprovals[key] === "approved" ? "approved" : fieldApprovals[key] === "flagged" ? "flagged" : !hasValue(valueByKey[key]) ? "missing" : "open",
  }));
  const byState = (st: CheckState) => checks.filter((c) => c.state === st);
  const flaggedChecks = byState("flagged");
  const missingChecks = byState("missing");
  const openChecks = byState("open");
  const fixList = [...missingChecks, ...flaggedChecks];
  const fixNote = fixList.length
    ? `Following our review, please ${missingChecks.length ? `add: ${missingChecks.map((c) => c.label).join(", ")}` : ""}${missingChecks.length && flaggedChecks.length ? "; and " : ""}${flaggedChecks.length ? `correct: ${flaggedChecks.map((c) => c.label).join(", ")}` : ""}. Then submit your application again.`
    : "";
  // A change request is open from when it is sent until the driver resubmits (kycNote is cleared then).
  const requestOpen = selected?.kycStatus === "PENDING_KYC" && hasValue(selected?.kycNote) && !selectedRevoked;
  const lastRequestAt = auditLogs.find((e) => e.action === "request_info")?.createdAt ?? null;
  // The driver's answer to the last change request, until an admin acts again.
  const latestEvent = auditLogs.find((e) => e.action !== "field_review");
  const resubmission = latestEvent?.action === "resubmitted" && lastRequestAt && !requestOpen ? latestEvent : null;
  const changeMap = (resubmission?.fieldApprovals ?? {}) as Record<string, string>;
  const changeOf = (key?: string | null): "updated" | "unchanged" | null =>
    key && (changeMap[key] === "updated" || changeMap[key] === "unchanged") ? (changeMap[key] as "updated" | "unchanged") : null;
  const updatedLabels = Object.keys(changeMap).filter((k) => changeMap[k] === "updated").map((k) => fieldLabelsForNote[k] ?? formatFieldLabel(k));
  const decision = detailError?.fatal
    ? { tone: "rose", headline: "Record not loaded", detail: "Retry before deciding." }
    : requestOpen
      ? { tone: "sky", headline: "Waiting for the driver", detail: `Change request sent${lastRequestAt ? ` ${timeAgo(lastRequestAt).toLowerCase()}` : ""}. This clears when they resubmit.` }
    : fixList.length
      ? { tone: "orange", headline: `${fixList.length} ${fixList.length === 1 ? "fix" : "fixes"} needed`, detail: fixList.map((c) => c.label).join(", ") }
      : openChecks.length && resubmission
        ? { tone: "sky", headline: "Driver sent changes", detail: `${timeAgo(resubmission.createdAt)}${updatedLabels.length ? `. Updated: ${updatedLabels.join(", ")}` : ""}. Check ${openChecks.length === 1 ? "it" : `the ${openChecks.length} items`} again.` }
      : openChecks.length
        ? { tone: "neutral", headline: `${openChecks.length} left to check`, detail: "Approve or flag each item to decide." }
        : { tone: "emerald", headline: "Ready to approve", detail: "Every item is checked and nothing is missing." };
  const ghostBtn = "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-solid border-neutral-200 bg-white px-3.5 text-[13px] font-semibold text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="w-full min-w-0 space-y-5">
      <style>{`
        @keyframes vetModalIn { from { transform: translateY(10px) scale(.98); opacity: 0; } to { transform: none; opacity: 1; } }
        @keyframes vetRingIn { from { stroke-dashoffset: 188.5; } }
        @keyframes vetBarIn { from { width: 0; } }
        @keyframes vetFade { from { opacity: 0; } to { opacity: 1; } }
        .vet-modal { animation: vetModalIn .3s cubic-bezier(.2,.8,.2,1) both; }
        .vet-ring { animation: vetRingIn .9s .15s cubic-bezier(.2,.8,.2,1) both; transition: stroke-dashoffset .5s ease-out; }
        .vet-bar { animation: vetBarIn .7s .2s cubic-bezier(.2,.8,.2,1) both; transition: width .5s ease-out; }
        .vet-backdrop { animation: vetFade .2s ease-out both; }
        @keyframes vetRise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        .vet-history > li { animation: vetRise .35s cubic-bezier(.2,.8,.2,1) both; }
        .vet-confirm { animation: vetRise .25s cubic-bezier(.2,.8,.2,1) both; }
        .vet-history > li:nth-child(2) { animation-delay: .05s; } .vet-history > li:nth-child(3) { animation-delay: .1s; } .vet-history > li:nth-child(n+4) { animation-delay: .15s; }
        @media (prefers-reduced-motion: reduce) { .vet-modal, .vet-backdrop, .vet-ring, .vet-bar, .vet-history > li, .vet-confirm { animation: none !important; } }
      `}</style>

      {/* Header: compact dark band, two figures, underline tabs */}
      <header className="rounded-lg border border-solid border-[#12342f] bg-[#0b2420] text-white">
        <div className="flex flex-col gap-4 px-5 pt-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-300/80">Drivers</p>
            <h1 className="m-0 mt-1 text-xl font-bold tracking-tight text-white">Driver vetting</h1>
            <p className="m-0 mt-0.5 max-w-2xl text-[13px] text-white/60">Check each application once, then approve, request changes or reject.</p>
          </div>
          <div className="flex items-stretch gap-2">
            <dl className="m-0 flex items-stretch overflow-hidden rounded-md border border-solid border-white/15 bg-white/[0.04]">
              <div className="px-4 py-2">
                <dt className="text-[11px] text-white/55">Waiting</dt>
                <dd className={`m-0 text-lg font-bold tabular-nums leading-tight ${counts.PENDING_KYC > 0 ? "text-amber-300" : "text-white"}`}>{counts.PENDING_KYC.toLocaleString()}</dd>
              </div>
              <div className="border-0 border-l border-solid border-white/10 px-4 py-2">
                <dt className="text-[11px] text-white/55">Approved</dt>
                <dd className="m-0 text-lg font-bold tabular-nums leading-tight text-white">
                  {counts.APPROVED_KYC.toLocaleString()}
                  <span className="ml-1.5 text-xs font-semibold text-emerald-300">{approvalRate}%</span>
                </dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => { loadCounts(); load(tab, page, search); }}
              disabled={loading}
              className="grid w-10 cursor-pointer place-items-center rounded-md border border-solid border-white/15 bg-white/[0.04] text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-60"
              aria-label="Refresh"
              title="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
        <div className="mt-3 flex gap-1 overflow-x-auto border-0 border-t border-solid border-white/10 px-3" role="tablist" aria-label="Vetting views">
          {tabs.map(({ key, label }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => { setTab(key); setSelected(null); }}
                className={`relative inline-flex h-10 flex-shrink-0 cursor-pointer items-center gap-2 border-0 bg-transparent px-3 text-[13px] font-semibold transition-colors ${active ? "text-white" : "text-white/50 hover:text-white/80"}`}
              >
                {label}
                <span className={`rounded-full px-1.5 py-px text-[11px] tabular-nums ${active ? "bg-white/15 text-white" : "bg-white/[0.06] text-white/50"}`}>{counts[key].toLocaleString()}</span>
                {active && <span className="absolute inset-x-2 bottom-0 h-0.5 bg-emerald-400" aria-hidden />}
              </button>
            );
          })}
        </div>
      </header>

      {/* Queue */}
      <section className="rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="m-0 text-sm font-bold text-neutral-900">{activeTab.title}</h2>
            <p className="m-0 text-xs tabular-nums text-neutral-400">{loading ? "Loading…" : `${totalItems.toLocaleString()} ${totalItems === 1 ? "driver" : "drivers"}`}</p>
          </div>
          <div className="relative ml-auto w-full min-w-0 sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="box-border h-9 w-full min-w-0 rounded-lg border border-solid border-neutral-200 bg-white pl-9 pr-9 text-sm text-neutral-800 outline-none transition-colors placeholder:text-neutral-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
              placeholder="Search name, email or phone"
              aria-label="Search drivers"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700" aria-label="Clear search">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 border-0 border-t border-solid border-neutral-100 py-16 text-sm text-neutral-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading drivers
          </div>
        ) : items.length === 0 ? (
          <div className="border-0 border-t border-solid border-neutral-100 px-6 py-14 text-center">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-lg bg-[#0b2420] text-emerald-300">
              {tab === "PENDING_KYC" ? <Clock className="h-5 w-5" /> : tab === "APPROVED_KYC" ? <ShieldCheck className="h-5 w-5" /> : <ShieldX className="h-5 w-5" />}
            </span>
            <p className="m-0 mt-3 text-sm font-semibold text-neutral-800">
              {search ? "No matching drivers" : tab === "PENDING_KYC" ? "Queue is clear" : tab === "APPROVED_KYC" ? "No approved drivers yet" : tab === "REJECTED_KYC" ? "No rejected applications" : "No revoked drivers"}
            </p>
            <p className="m-0 mt-1 text-xs text-neutral-500">
              {search ? "Try another name, email or phone." : tab === "PENDING_KYC" ? "New applications appear here as drivers submit them." : "Drivers move here after a decision."}
            </p>
          </div>
        ) : (
          <div className={`overflow-x-auto transition-opacity ${loading ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr>
                  <th scope="col" className="whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700 w-[52px] text-center">S/N</th>
                  {([["name", "Driver"], ["vehicleType", "Vehicle"], ["region", "Area"], ["kycStatus", "Status"], ["createdAt", "Applied"]] as const).map(([col, label]) => (
                    <th key={col} scope="col" className="whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700 text-left">
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold [font-family:inherit] ${sortCol === col ? "text-[#02665e]" : "text-neutral-700 hover:text-[#02665e]"}`}
                      >
                        {label}
                        {sortCol === col ? (sortDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : null}
                      </button>
                    </th>
                  ))}
                  <th scope="col" className="whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700 w-[64px] text-center">Open</th>
                </tr>
              </thead>
              <tbody>
                {sortedItems.map((d, idx) => {
                  const tone = statusTone(d.kycStatus, d.needsKycFix, d.suspendedAt, d.kycResubmitted);
                  const isSelected = selected?.id === d.id;
                  const ageHours = d.createdAt ? (Date.now() - new Date(d.createdAt).getTime()) / 3.6e6 : 0;
                  const overdue = tab === "PENDING_KYC" && ageHours >= 48;
                  return (
                    <tr
                      key={d.id}
                      onClick={() => openDetail(d)}
                      className={`cursor-pointer transition-colors ${isSelected ? "bg-emerald-50/60" : `hover:bg-[#02665e]/[0.04] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}`}
                    >
                      <td className="border border-solid border-neutral-200 px-3 py-2 align-middle text-center text-[12.5px] font-medium tabular-nums text-neutral-500">{(page - 1) * pageSize + idx + 1}</td>
                      <td className="border border-solid border-neutral-200 px-3 py-2 align-middle">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-neutral-900 text-[11px] font-semibold text-white ring-2 ring-offset-2 ${tone.ring}`}>{initialsOf(d.name)}</span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="max-w-[14rem] truncate font-medium text-neutral-900">{d.name}</span>
                              {d.isVipDriver && <span className="rounded-full bg-violet-50 px-1.5 py-px text-[10px] font-semibold text-violet-700">VIP</span>}
                            </div>
                            <div className="max-w-[14rem] truncate text-xs text-neutral-400">{d.phone || d.email || "No contact"}</div>
                          </div>
                        </div>
                      </td>
                      <td className="border border-solid border-neutral-200 px-3 py-2 align-middle">
                        <div className={d.vehicleType ? "text-neutral-800" : "text-neutral-400"}>{d.vehicleType === "Vehicle" ? "Car or van" : d.vehicleType || "Not set"}</div>
                        {d.plateNumber && <div className="font-mono text-[11px] tracking-wide text-neutral-500">{d.plateNumber}</div>}
                      </td>
                      <td className="border border-solid border-neutral-200 px-3 py-2 align-middle">
                        <div className={d.region ? "text-neutral-800" : "text-neutral-400"}>{d.region || "Not set"}</div>
                        {(d.district || d.operationArea) && <div className="max-w-[12rem] truncate text-xs text-neutral-400">{[d.district, d.operationArea].filter(Boolean).join(", ")}</div>}
                      </td>
                      <td className="border border-solid border-neutral-200 px-3 py-2 align-middle"><VettingStatusPill status={d.kycStatus} needsFix={d.needsKycFix} suspendedAt={d.suspendedAt} resubmitted={d.kycResubmitted} /></td>
                      <td className="border border-solid border-neutral-200 px-3 py-2 align-middle whitespace-nowrap" title={formatDateTime(d.createdAt)}>
                        <span className={overdue ? "font-semibold text-amber-700" : "text-neutral-500"}>{timeAgo(d.createdAt)}</span>
                      </td>
                      <td className="border border-solid border-neutral-200 px-3 py-2 align-middle text-center"><ChevronRight className="mx-auto h-4 w-4 text-neutral-400" aria-hidden /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3 sm:px-5">
            <span className="text-xs tabular-nums text-neutral-500">
              {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, totalItems)} of {totalItems.toLocaleString()}
            </span>
            <div className="flex items-center gap-1">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40" aria-label="Previous page">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 text-xs tabular-nums text-neutral-600">{page} / {totalPages}</span>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40" aria-label="Next page">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Review window: centered, score panel on the left, the record on the right */}
      {selected && selectedTone && (
        <>
          <div className="vet-backdrop fixed inset-0 z-40 bg-neutral-900/45 backdrop-blur-[2px]" onClick={() => setSelected(null)} aria-hidden />
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Review ${displayName}`}
              className="vet-modal pointer-events-auto flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-[0_40px_90px_-30px_rgba(11,36,32,0.55)]"
            >
              <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)]">
                {/* Score panel */}
                <div className="min-h-0 overflow-y-auto border-0 border-b border-solid border-neutral-200 bg-[#0b2420] px-5 py-5 text-white lg:border-b-0">
                  <div className="flex items-start gap-3">
                    <span className={`inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white text-[13px] font-bold text-[#0b2420] ring-2 ring-offset-2 ring-offset-[#0b2420] ${selectedTone.ring}`}>{initialsOf(selected.name)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h2 className="m-0 truncate text-[16px] font-bold tracking-tight text-white">{displayName}</h2>
                        {selected.isVipDriver && <span className="rounded-full bg-violet-400/20 px-1.5 py-px text-[10px] font-semibold text-violet-200">VIP</span>}
                      </div>
                      <p className="m-0 mt-0.5 truncate text-[12px] text-white/55">
                        {[selected.vehicleType === "Vehicle" ? "Car or van" : selected.vehicleType, selected.plateNumber].filter(Boolean).join(" · ") || "No vehicle details"}
                      </p>
                      <p className="m-0 mt-1 flex items-center gap-1.5 text-[11.5px] text-white/55">
                        <span className={`h-1.5 w-1.5 rounded-full ${selectedTone.dot}`} aria-hidden />
                        {selectedTone.label} · {timeAgo(selected.createdAt) || formatDate(selected.createdAt)}
                      </p>
                    </div>
                    <button type="button" onClick={() => setSelected(null)} className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-white/50 transition-colors hover:bg-white/10 hover:text-white lg:hidden" aria-label="Close">
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {detailError?.fatal ? (
                    <p className="m-0 mt-5 rounded-md border border-solid border-white/10 bg-white/[0.04] px-3 py-3 text-[12.5px] text-white/65">Scores appear once the full record loads.</p>
                  ) : (<>
                  {/* Two scores: what the driver gave us, and what we have checked */}
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    {[
                      { label: "Application", sub: `${providedCount} of ${possibleCount} provided`, pct: completeness },
                      { label: "Verified", sub: `${reviewedCount} of ${REQUIRED_FIELDS.length} checked`, pct: verifiedPct },
                    ].map((sc) => {
                      const r = 30;
                      const c = 2 * Math.PI * r;
                      const color = sc.pct >= 100 ? "#34d399" : sc.pct >= 60 ? "#fbbf24" : "#fb7185";
                      return (
                        <div key={sc.label} className="rounded-md border border-solid border-white/10 bg-white/[0.04] px-3 py-3 text-center">
                          <div className="relative mx-auto h-[76px] w-[76px]">
                            <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90" aria-hidden>
                              <circle cx="38" cy="38" r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="7" />
                              <circle
                                cx="38" cy="38" r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
                                strokeDasharray={c}
                                strokeDashoffset={c * (1 - Math.min(sc.pct, 100) / 100)}
                                className="vet-ring"
                              />
                            </svg>
                            <span className="absolute inset-0 flex items-center justify-center text-[18px] font-bold tabular-nums text-white">{sc.pct}%</span>
                          </div>
                          <p className="m-0 mt-2 text-[12.5px] font-semibold text-white">{sc.label}</p>
                          <p className="m-0 text-[11px] text-white/50">{sc.sub}</p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Where the gaps are */}
                  <ul className="m-0 mt-4 list-none space-y-2.5 p-0">
                    {scoreGroups.map((g) => {
                      const pct = g.total ? Math.round((g.have / g.total) * 100) : 0;
                      return (
                        <li key={g.label}>
                          <div className="flex items-baseline justify-between text-[12px]">
                            <span className="text-white/75">{g.label}</span>
                            <span className={`tabular-nums ${g.have === g.total ? "text-emerald-300" : "text-amber-300"}`}>{g.have}/{g.total}</span>
                          </div>
                          <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                            <div className={`vet-bar h-full rounded-full ${g.have === g.total ? "bg-emerald-400" : "bg-amber-400"}`} style={{ width: `${pct}%` }} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {missingAll.length > 0 && !fieldsLocked && (
                    <div className="mt-4 rounded-md border border-solid border-amber-300/20 bg-amber-400/10 px-3 py-2.5">
                      <p className="m-0 text-[11.5px] font-semibold text-amber-200">Missing {missingAll.length}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {missingAll.map((m) => (
                          <span key={m} className="rounded bg-amber-300/15 px-2 py-0.5 text-[11px] text-amber-100">{m}</span>
                        ))}
                      </div>
                      <p className="m-0 mt-2 text-[11px] text-amber-100/70">Approval stays locked until these are in. Send them to the driver from the decision bar.</p>
                    </div>
                  )}

                  {pendingDetailKeys.length > 0 && !fieldsLocked && (
                    <button
                      type="button"
                      onClick={approveAllDetails}
                      className="mt-4 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-solid border-white/15 bg-white/[0.06] text-[12.5px] font-semibold text-white transition-colors hover:bg-white/[0.12]"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                      Approve {pendingDetailKeys.length} provided {pendingDetailKeys.length === 1 ? "detail" : "details"}
                    </button>
                  )}
                  </>)}
                </div>

                {/* Record */}
                <div className="flex min-h-0 flex-col">
                  <div className="flex flex-shrink-0 items-center gap-1 border-0 border-b border-solid border-neutral-200 px-4" role="tablist" aria-label="Driver record">
                    {([["details", "Review"], ["audit", "History"]] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={detailTab === key}
                        onClick={() => setDetailTab(key)}
                        className={`relative inline-flex h-11 cursor-pointer items-center gap-1.5 border-0 bg-transparent px-2.5 text-[13px] font-semibold transition-colors ${detailTab === key ? "text-neutral-900" : "text-neutral-400 hover:text-neutral-700"}`}
                      >
                        {label}
                        {key === "audit" && auditLogs.length > 0 && <span className="rounded-full bg-neutral-100 px-1.5 py-px text-[11px] tabular-nums text-neutral-600">{auditLogs.length}</span>}
                        {detailTab === key && <span className="absolute inset-x-1 -bottom-px h-0.5 bg-emerald-600" aria-hidden />}
                      </button>
                    ))}
                    <button type="button" onClick={() => setSelected(null)} className="ml-auto hidden h-8 w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700 lg:inline-flex" aria-label="Close">
                      <X className="h-4 w-4" />
                    </button>
                  </div>

            {/* Review tab */}
            {detailTab === "details" && (
              <div className="flex-1 overflow-y-auto bg-neutral-50/70">
                {detailLoading ? (
                  <div className="flex items-center justify-center gap-2 py-16 text-sm text-neutral-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> Loading full record
                  </div>
                ) : (
                  <div className="space-y-3 p-5">
                    {actionMsg && (
                      <div role={actionMsg.type === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded border border-solid px-3 py-2.5 text-[13px] ${actionMsg.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
                        {actionMsg.type === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" /> : <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-rose-600" />}
                        <span className="flex-1">{actionMsg.text}</span>
                      </div>
                    )}

                    {selectedRevoked && (
                      <div className="rounded-lg border border-solid border-rose-200 bg-white">
                        <p className="m-0 flex items-center gap-2 border-0 border-b border-solid border-rose-100 bg-rose-50 px-3 py-2 text-[13px] font-semibold text-rose-800">
                          <ShieldX className="h-4 w-4" aria-hidden /> Access revoked
                        </p>
                        <dl className="m-0 grid grid-cols-1 gap-3 px-3 py-2.5 text-[12.5px] sm:grid-cols-3">
                          <div><dt className="text-[11px] text-neutral-500">Revoked on</dt><dd className="m-0 mt-0.5 font-medium text-neutral-900">{formatDateTime(selected.suspendedAt)}</dd></div>
                          <div><dt className="text-[11px] text-neutral-500">Reference</dt><dd className="m-0 mt-0.5 break-all font-mono text-[12px] text-neutral-900">{selected.revocationCaseRef ?? "Pending"}</dd></div>
                          <div><dt className="text-[11px] text-neutral-500">Reason</dt><dd className="m-0 mt-0.5 font-medium text-neutral-900">{selected.revocationReason ?? selected.kycNote ?? "Not specified"}</dd></div>
                        </dl>
                      </div>
                    )}

                    {selected.kycStatus === "APPROVED_KYC" && !selectedRevoked && (
                      <p className="m-0 flex items-start gap-2 rounded-lg border border-solid border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[12.5px] text-emerald-900">
                        <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" aria-hidden />
                        Approved and active. Fields are locked; History shows who approved and when.
                      </p>
                    )}

                    {detailError && (
                      <div role="alert" className={`flex items-start gap-2.5 rounded-md border border-solid px-3.5 py-3 ${detailError.fatal ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50"}`}>
                        <AlertCircle className={`mt-0.5 h-4 w-4 flex-shrink-0 ${detailError.fatal ? "text-rose-600" : "text-amber-600"}`} aria-hidden />
                        <div className="min-w-0 flex-1">
                          <p className={`m-0 text-[13px] font-semibold ${detailError.fatal ? "text-rose-800" : "text-amber-900"}`}>{detailError.fatal ? "Could not load this application" : "Some fields are unavailable"}</p>
                          <p className={`m-0 mt-0.5 text-[12.5px] ${detailError.fatal ? "text-rose-700" : "text-amber-800"}`}>{detailError.text}</p>
                        </div>
                        <button type="button" onClick={() => openDetail(selected as DriverRow)} className="inline-flex h-8 flex-shrink-0 cursor-pointer items-center gap-1.5 rounded border border-solid border-neutral-200 bg-white px-2.5 text-[12px] font-semibold text-neutral-700 hover:bg-neutral-50">
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry
                        </button>
                      </div>
                    )}

                    {!detailError?.fatal && (<>
                    {reviewSections.map((section) => {
                      const keyed = section.cells.filter((c) => c.key);
                      const done = keyed.filter((c) => fieldApprovals[c.key as string] === "approved").length;
                      return (
                        <section key={section.title} className="rounded-md border border-solid border-neutral-200 bg-white p-3.5">
                          <div className="mb-2.5 flex items-center gap-2">
                            <h3 className="m-0 flex-1 text-[13px] font-semibold text-neutral-900">{section.title}</h3>
                            {keyed.length > 0 && (
                              <span className={`text-[11.5px] tabular-nums ${done === keyed.length ? "font-semibold text-emerald-700" : "text-neutral-400"}`}>{done}/{keyed.length}</span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {section.cells.map((c) => (
                              <InfoRow key={c.label} label={c.label} value={c.value} fieldKey={c.key} fieldStatus={c.key ? fa(c.key) : null} onToggle={c.key ? toggle : undefined} change={changeOf(c.key)} />
                            ))}
                          </div>
                        </section>
                      );
                    })}

                    {/* Payment: read-only, only for drivers who entered one before payout moved to the dashboard */}
                    {String(sd?.paymentPhone ?? "").trim() ? (
                      <section className="rounded-md border border-solid border-neutral-200 bg-white p-3.5">
                        <h3 className="m-0 mb-2.5 text-[13px] font-semibold text-neutral-900">Legacy payment phone</h3>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <InfoRow label="Payment phone" value={sd?.paymentPhone} />
                          <InfoRow label="Phone verified" value={selected.paymentVerified ? "Verified" : "Not verified"} />
                        </div>
                      </section>
                    ) : null}

                    <section className="rounded-md border border-solid border-neutral-200 bg-white p-3.5">
                      <div className="mb-2.5 flex items-center gap-2">
                        <h3 className="m-0 flex-1 text-[13px] font-semibold text-neutral-900">Documents</h3>
                        <span className={`text-[11.5px] tabular-nums ${["drivingLicense", "nationalId", "latra", "insurance"].every((k) => fieldApprovals[k] === "approved") ? "font-semibold text-emerald-700" : "text-neutral-400"}`}>
                          {["drivingLicense", "nationalId", "latra", "insurance"].filter((k) => fieldApprovals[k] === "approved").length}/4
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {([
                          { label: "Driving licence", doc: selectedLicenseDoc, url: resolvedLicenseUrl, expiry: selectedLicenseExpiry, key: "drivingLicense" },
                          { label: "National ID", doc: selectedNationalIdDoc, url: resolvedNationalIdUrl, expiry: null, key: "nationalId" },
                          { label: "LATRA certificate", doc: selectedLatraDoc, url: resolvedLatraUrl, expiry: null, key: "latra" },
                          { label: "Insurance", doc: selectedInsuranceDoc, url: resolvedInsuranceUrl, expiry: selectedInsuranceExpiry, key: "insurance" },
                        ] as const).map((d) => (
                          <DocLink
                            key={d.key}
                            label={d.label}
                            url={d.doc?.url || d.url}
                            expiryInfo={d.expiry || d.doc?.metadata?.expiresOn || null}
                            docId={d.doc?.id ?? null}
                            docStatus={d.doc?.status ?? null}
                            rejectionReason={d.doc?.reason ?? null}
                            fieldKey={d.key}
                            fieldStatus={fa(d.key)}
                            change={changeOf(d.key)}
                            onToggle={toggle}
                            onReviewDoc={!fieldsLocked ? (id, a) => reviewDriverDoc(id, a, d.key) : undefined}
                          />
                        ))}
                      </div>
                    </section>
                    </>)}
                  </div>
                )}
              </div>
            )}

            {/* History tab */}
            {detailTab === "audit" && (() => {
              // Newest first. The account's creation closes the story at the bottom.
              const events = deduplicateAuditLogs(auditLogs);
              type Item = { id: string | number; action: string; at: string; who: string; note?: string | null; fields?: Record<string, string> | null };
              const items: Item[] = [
                ...events.map((e) => ({
                  id: e.id,
                  action: e.action,
                  at: e.createdAt,
                  who: e.action === "resubmitted" ? (displayName || "The driver") : (e.adminName ?? "An admin"),
                  note: e.action === "resubmitted" ? null : e.note,
                  fields: (e.fieldApprovals as Record<string, string> | null) ?? null,
                })),
                ...(selected.createdAt ? [{ id: "applied", action: "applied", at: selected.createdAt, who: displayName || "The driver" }] : []),
              ];
              const rounds = events.filter((e) => e.action === "request_info").length;
              const lastAt = events[0]?.createdAt ?? null;
              const META: Record<string, { verb: string; Icon: any; tile: string }> = {
                applied: { verb: "created the driver account", Icon: UserCircle2, tile: "bg-neutral-100 text-neutral-600" },
                resubmitted: { verb: "submitted the application", Icon: Send, tile: "bg-violet-50 text-violet-700" },
                request_info: { verb: "requested changes", Icon: MessageSquare, tile: "bg-amber-50 text-amber-700" },
                approve: { verb: "approved the driver", Icon: ShieldCheck, tile: "bg-emerald-600 text-white" },
                reject: { verb: "rejected the application", Icon: XCircle, tile: "bg-rose-50 text-rose-600" },
                revoke: { verb: "revoked access", Icon: ShieldX, tile: "bg-rose-600 text-white" },
                unrevoke: { verb: "restored access", Icon: ShieldCheck, tile: "bg-emerald-50 text-emerald-700" },
                field_review: { verb: "saved a field review", Icon: Check, tile: "bg-sky-50 text-sky-700" },
              };
              const dayKey = (iso: string) => new Date(iso).toDateString();
              const dayLabel = (iso: string) => {
                const d = new Date(iso);
                const today = new Date();
                const yesterday = new Date(Date.now() - 864e5);
                if (d.toDateString() === today.toDateString()) return "Today";
                if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
                return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
              };
              const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
              const gap = (newer: string, older: string) => {
                const mins = Math.round((new Date(newer).getTime() - new Date(older).getTime()) / 6e4);
                if (mins < 1) return "moments later";
                if (mins < 60) return `${mins} min later`;
                const hours = Math.round(mins / 60);
                if (hours < 24) return `${hours} h later`;
                const days = Math.round(hours / 24);
                return `${days} ${days === 1 ? "day" : "days"} later`;
              };

              return (
                <div className="flex-1 overflow-y-auto bg-neutral-50/70 p-5">
                  {auditLoading ? (
                    <div className="flex items-center justify-center gap-2 py-16 text-sm text-neutral-500">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading history
                    </div>
                  ) : (
                    <>
                      {/* At a glance */}
                      <dl className="m-0 grid grid-cols-3 overflow-hidden rounded-md border border-solid border-neutral-200 bg-white">
                        {[
                          ["Events", String(events.length)],
                          ["Change rounds", String(rounds)],
                          ["Last activity", lastAt ? timeAgo(lastAt) : "None yet"],
                        ].map(([label, value], i) => (
                          <div key={label} className={`px-3.5 py-2.5 ${i > 0 ? "border-0 border-l border-solid border-neutral-100" : ""}`}>
                            <dt className="text-[11px] text-neutral-500">{label}</dt>
                            <dd className="m-0 mt-0.5 text-[15px] font-semibold tabular-nums text-neutral-900">{value}</dd>
                          </div>
                        ))}
                      </dl>

                      {items.length === 0 ? (
                        <div className="mt-3 rounded-md border border-solid border-neutral-200 bg-white px-6 py-10 text-center">
                          <History className="mx-auto h-6 w-6 text-neutral-300" aria-hidden />
                          <p className="m-0 mt-2 text-sm font-semibold text-neutral-700">No history yet</p>
                          <p className="m-0 mt-1 text-xs text-neutral-500">Submissions, requests and decisions on this driver appear here.</p>
                        </div>
                      ) : (
                        <ol className="vet-history m-0 mt-4 list-none p-0">
                          {items.map((item, i) => {
                            const m = META[item.action] ?? { verb: item.action.replace(/_/g, " "), Icon: History, tile: "bg-neutral-100 text-neutral-600" };
                            const Icon = m.Icon;
                            const older = items[i + 1];
                            const newDay = i === 0 || dayKey(items[i - 1].at) !== dayKey(item.at);
                            const isAnswer = item.action === "resubmitted";
                            const flagged = item.fields && !isAnswer ? Object.entries(item.fields).filter(([, v]) => v === "flagged").map(([k]) => formatFieldLabel(k)) : [];
                            const answered = item.fields && isAnswer ? Object.entries(item.fields).map(([k, v]) => ({ label: formatFieldLabel(k), updated: v === "updated" })) : [];
                            const approvedN = item.fields && !isAnswer ? Object.values(item.fields).filter((v) => v === "approved").length : 0;
                            return (
                              <li key={item.id}>
                                {newDay && (
                                  <p className={`m-0 mb-2 text-[11.5px] font-semibold text-neutral-500 ${i > 0 ? "mt-4" : ""}`}>{dayLabel(item.at)}</p>
                                )}
                                <div className="relative grid grid-cols-[32px_minmax(0,1fr)] gap-3 pb-3">
                                  {older && <span className="absolute bottom-0 left-[15.5px] top-9 w-px bg-neutral-200" aria-hidden />}
                                  <span className={`relative inline-flex h-8 w-8 items-center justify-center rounded-md ${m.tile}`} aria-hidden>
                                    <Icon className="h-4 w-4" />
                                  </span>
                                  <div className="min-w-0 rounded-md border border-solid border-neutral-200 bg-white px-3.5 py-2.5">
                                    <div className="flex items-baseline gap-3">
                                      <p className="m-0 min-w-0 flex-1 text-[13px] text-neutral-700">
                                        <span className="font-semibold text-neutral-900">{item.who}</span> {m.verb}
                                      </p>
                                      <time dateTime={item.at} title={formatDateTime(item.at)} className="flex-shrink-0 text-[11.5px] tabular-nums text-neutral-400">{clock(item.at)}</time>
                                    </div>
                                    {item.note && (
                                      <p className="m-0 mt-2 rounded bg-neutral-50 px-3 py-2 text-[12.5px] leading-relaxed text-neutral-700">{item.note}</p>
                                    )}
                                    {(flagged.length > 0 || approvedN > 0 || answered.length > 0) && (
                                      <div className="mt-2 flex flex-wrap items-center gap-1">
                                        {answered.map((a) => (
                                          <span key={a.label} className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${a.updated ? "bg-sky-50 text-sky-800" : "bg-neutral-100 text-neutral-600"}`}>
                                            {a.updated ? <RefreshCw className="h-3 w-3" aria-hidden /> : null} {a.label}{a.updated ? "" : ": not changed"}
                                          </span>
                                        ))}
                                        {flagged.map((f) => (
                                          <span key={f} className="inline-flex items-center gap-1 rounded bg-orange-50 px-1.5 py-0.5 text-[11px] font-medium text-orange-700">
                                            <Flag className="h-3 w-3" aria-hidden /> {f}
                                          </span>
                                        ))}
                                        {approvedN > 0 && (
                                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
                                            <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> {approvedN} approved
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    {older && (
                                      <p className="m-0 mt-1.5 text-[11px] text-neutral-400">{gap(item.at, older.at)}</p>
                                    )}
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      )}
                    </>
                  )}
                </div>
              );
            })()}

                </div>
              </div>

            {/* Action bar */}
            <div className="flex-shrink-0 border-0 border-t border-solid border-neutral-200 bg-white px-5 py-3.5">
              {showNoteInput === "revoke" || showNoteInput === "unrevoke" ? (
                (() => {
                  const isRevoke = showNoteInput === "revoke";
                  const reason = isRevoke ? revokeReason : unrevokeReason;
                  const setReason = isRevoke ? setRevokeReason : setUnrevokeReason;
                  const agreed = isRevoke ? revokePolicyAgreed : unrevokePolicyAgreed;
                  const setAgreed = isRevoke ? setRevokePolicyAgreed : setUnrevokePolicyAgreed;
                  const options = isRevoke
                    ? ["Policy violation", "Fraudulent documents", "Unacceptable conduct", "Extended inactivity", "Account security concern", "Other"]
                    : ["Appeal reviewed and approved", "Issue resolved", "Documents verified and cleared", "Administrative correction", "Other"];
                  const cancel = () => { setShowNoteInput(null); setReason(""); setAgreed(false); setReasonDetail(""); };
                  const isOther = reason === "Other";
                  const finalReason = isOther ? (reasonDetail.trim() ? `Other: ${reasonDetail.trim()}` : "") : reason;
                  const ready = Boolean(finalReason) && agreed;
                  const first = displayName.split(" ")[0] || "this driver";
                  const tone = isRevoke
                    ? { tile: "bg-rose-50 text-rose-600", on: "border-rose-600 bg-rose-600 text-white", hover: "hover:border-rose-300 hover:bg-rose-50/60", ring: "focus:border-rose-500 focus:ring-rose-500/15", btn: "bg-rose-600 hover:bg-rose-700", check: "border-rose-600 bg-rose-600" }
                    : { tile: "bg-emerald-50 text-emerald-700", on: "border-emerald-700 bg-emerald-700 text-white", hover: "hover:border-emerald-300 hover:bg-emerald-50/60", ring: "focus:border-emerald-500 focus:ring-emerald-500/15", btn: "bg-emerald-700 hover:bg-emerald-800", check: "border-emerald-700 bg-emerald-700" };
                  const effects = isRevoke
                    ? ["Signed out of the driver portal now", "Told by SMS and email", "You can restore access later"]
                    : ["Driver portal opens again now", "Told by SMS and email", "Recorded in this driver's history"];
                  return (
                    <div className="vet-confirm">
                      <div className="flex items-start gap-3">
                        <span className={`inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md ${tone.tile}`} aria-hidden>
                          {isRevoke ? <ShieldX className="h-[18px] w-[18px]" /> : <ShieldCheck className="h-[18px] w-[18px]" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="m-0 text-[14px] font-semibold text-neutral-900">
                            {isRevoke ? `Revoke ${first}'s access` : `Restore ${first}'s access`}
                          </p>
                          <ul className="m-0 mt-1 flex list-none flex-wrap gap-x-4 gap-y-0.5 p-0 text-[12px] text-neutral-500">
                            {effects.map((e) => (
                              <li key={e} className="inline-flex items-center gap-1.5">
                                <span className="h-1 w-1 rounded-full bg-neutral-300" aria-hidden />
                                {e}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <p className="m-0 mt-3.5 text-[11.5px] font-semibold text-neutral-500">Reason</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={isRevoke ? "Reason for revocation" : "Reason for restoring access"}>
                        {options.map((o) => {
                          const on = reason === o;
                          return (
                            <button
                              key={o}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              onClick={() => setReason(on ? "" : o)}
                              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded border border-solid px-2.5 text-[12.5px] font-medium transition-colors ${on ? tone.on : `border-neutral-200 bg-white text-neutral-700 ${tone.hover}`}`}
                            >
                              {on && <Check className="h-3 w-3" strokeWidth={3} aria-hidden />}
                              {o}
                            </button>
                          );
                        })}
                      </div>
                      {isOther && (
                        <input
                          autoFocus
                          value={reasonDetail}
                          onChange={(e) => setReasonDetail(e.target.value)}
                          maxLength={160}
                          placeholder={isRevoke ? "Say what happened, in a few words" : "Say why access comes back, in a few words"}
                          className={`vet-confirm mt-2 box-border h-9 w-full rounded border border-solid border-neutral-200 bg-white px-3 text-[13px] text-neutral-900 outline-none focus:ring-2 ${tone.ring}`}
                        />
                      )}

                      <div className="mt-3.5 flex flex-col gap-3 border-0 border-t border-solid border-neutral-100 pt-3 sm:flex-row sm:items-center">
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-[12.5px] text-neutral-600">
                          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="peer sr-only" />
                          <span
                            aria-hidden
                            className={`inline-flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-[3px] border border-solid transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-neutral-300 ${agreed ? `${tone.check} text-white` : "border-neutral-300 bg-white"}`}
                          >
                            {agreed && <Check className="h-3 w-3" strokeWidth={3.5} />}
                          </span>
                          <span>I checked the record and take responsibility for this.</span>
                        </label>
                        <div className="flex flex-shrink-0 gap-2">
                          <button type="button" onClick={cancel} className={ghostBtn}>Cancel</button>
                          <button
                            type="button"
                            disabled={actionLoading || !ready}
                            onClick={() => doAction(isRevoke ? "revoke" : "unrevoke", finalReason)}
                            title={ready ? undefined : !finalReason ? "Pick a reason first" : "Tick the confirmation first"}
                            className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border-0 px-4 text-[13px] font-semibold text-white transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-neutral-400 ${tone.btn}`}
                          >
                            {actionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : isRevoke ? <ShieldX className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                            {isRevoke ? "Revoke access" : "Restore access"}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : showNoteInput ? (
                <div className="space-y-2.5">
                  <label htmlFor="vet-note" className="block text-[12.5px] font-semibold text-neutral-700">
                    {showNoteInput === "reject" ? "Reason for rejection (the driver sees this)" : "What should the driver change? (sent to the driver)"}
                  </label>
                  <textarea
                    id="vet-note"
                    rows={3}
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    placeholder={showNoteInput === "reject" ? "Driving licence image is blurry or unreadable" : "Upload a clearer photo of your LATRA certificate"}
                    className="box-border block w-full resize-none rounded-lg border border-solid border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
                  />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { setShowNoteInput(null); setActionNote(""); }} className={ghostBtn}>Cancel</button>
                    <button
                      type="button"
                      disabled={actionLoading || !actionNote.trim()}
                      onClick={() => (showNoteInput === "reject" ? doAction("reject") : doAction("request_info", undefined, { resend: true }))}
                      className={`ml-auto inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border-0 px-4 text-[13px] font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${showNoteInput === "reject" ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-700 hover:bg-emerald-800"}`}
                    >
                      {actionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      {showNoteInput === "reject" ? "Reject application" : "Send to driver"}
                    </button>
                  </div>
                </div>
              ) : selectedRevoked ? (
                <div className="flex items-center gap-3">
                  <p className="m-0 flex-1 text-[12.5px] text-neutral-500">Review actions are locked while access is revoked.</p>
                  <button type="button" disabled={actionLoading} onClick={() => setShowNoteInput("unrevoke")} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border-0 bg-emerald-700 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50">
                    <ShieldCheck className="h-4 w-4" /> Restore access
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
                  {/* Where the review stands: one segment per required check */}
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded ${
                        decision.tone === "emerald" ? "bg-emerald-600 text-white" :
                        decision.tone === "orange" ? "bg-orange-100 text-orange-700" :
                        decision.tone === "rose" ? "bg-rose-100 text-rose-700" : decision.tone === "sky" ? "bg-sky-100 text-sky-700" : "bg-neutral-100 text-neutral-600"
                      }`} aria-hidden>
                        {decision.tone === "emerald" ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : decision.tone === "orange" ? <Flag className="h-3.5 w-3.5" /> : decision.tone === "rose" ? <AlertCircle className="h-3.5 w-3.5" /> : decision.tone === "sky" ? <Send className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                      </span>
                      <p className="m-0 flex-shrink-0 text-[13.5px] font-semibold text-neutral-900">{decision.headline}</p>
                      <p className="m-0 min-w-0 truncate text-[12.5px] text-neutral-500" title={decision.detail}>{decision.detail}</p>
                    </div>
                    <div className="mt-2.5 flex gap-[3px]" role="img" aria-label={`${byState("approved").length} verified, ${flaggedChecks.length} flagged, ${missingChecks.length} missing, ${openChecks.length} to check`}>
                      {checks.map((c) => (
                        <span
                          key={c.key}
                          title={`${c.label}: ${c.state === "approved" ? "verified" : c.state === "flagged" ? "flagged" : c.state === "missing" ? "missing" : "to check"}`}
                          className={`h-2 flex-1 rounded-[2px] transition-colors duration-300 ${
                            c.state === "approved" ? "bg-emerald-500" : c.state === "flagged" ? "bg-orange-500" : c.state === "missing" ? "bg-amber-300" : "bg-neutral-200"
                          }`}
                        />
                      ))}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] tabular-nums text-neutral-500">
                      {([
                        ["Verified", byState("approved").length, "bg-emerald-500"],
                        ["Flagged", flaggedChecks.length, "bg-orange-500"],
                        ["Missing", missingChecks.length, "bg-amber-300"],
                        ["To check", openChecks.length, "bg-neutral-300"],
                      ] as const).map(([label, n, dot]) => (
                        <span key={label} className={`inline-flex items-center gap-1.5 ${n === 0 ? "opacity-50" : ""}`}>
                          <span className={`h-2 w-2 rounded-[2px] ${dot}`} aria-hidden />
                          {label} <span className="font-semibold text-neutral-800">{n}</span>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* The decision: secondary actions, then the one that fits the state */}
                  <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
                    <button type="button" disabled={actionLoading} onClick={() => setShowNoteInput("request_info")} className={ghostBtn} title="Write your own message to the driver">
                      <MessageSquare className="h-4 w-4" /> Message
                    </button>
                    {selected.kycStatus !== "REJECTED_KYC" && (
                      <button type="button" disabled={actionLoading} onClick={() => setShowNoteInput("reject")} className={`${ghostBtn} text-rose-600 hover:border-rose-200 hover:bg-rose-50`}>
                        <XCircle className="h-4 w-4" /> Reject
                      </button>
                    )}
                    {selected.kycStatus === "APPROVED_KYC" ? (
                      <button type="button" disabled={actionLoading} onClick={() => setShowNoteInput("revoke")} className={`${ghostBtn} text-rose-600 hover:border-rose-200 hover:bg-rose-50`}>
                        <ShieldX className="h-4 w-4" /> Revoke access
                      </button>
                    ) : requestOpen ? (
                      <span
                        className="inline-flex h-10 items-center gap-2 rounded-md border border-solid border-sky-200 bg-sky-50 px-4 text-[13px] font-semibold text-sky-800"
                        title={selected.kycNote ?? undefined}
                      >
                        <Check className="h-4 w-4" strokeWidth={3} aria-hidden />
                        Sent{lastRequestAt ? ` ${timeAgo(lastRequestAt).toLowerCase()}` : ""}
                      </span>
                    ) : fixList.length > 0 && !detailError?.fatal ? (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => doAction("request_info", fixNote)}
                        title={fixNote}
                        className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border-0 bg-orange-600 px-4 text-[13px] font-semibold text-white transition-all hover:bg-orange-700 active:scale-[0.98] disabled:opacity-60"
                      >
                        {actionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        Send {fixList.length} {fixList.length === 1 ? "fix" : "fixes"} to driver
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={actionLoading || !canGrantFinalApproval}
                        onClick={() => doAction("approve")}
                        title={canGrantFinalApproval ? "Approve and grant driver access" : decision.detail}
                        className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border-0 bg-emerald-700 px-4 text-[13px] font-semibold text-white transition-all hover:bg-emerald-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-neutral-400"
                      >
                        {actionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                        {canGrantFinalApproval ? "Approve driver" : openChecks.length ? `Approve (${openChecks.length} left)` : "Approve driver"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
