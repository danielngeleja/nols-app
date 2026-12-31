/** What the review of a monthly home is drawn from (GET /api/admin/long-stay/properties/:id), and how it is written. */
import type { Visit } from "@/components/longStay/InspectionHistory";
import type { MonthlyPhotoGroup } from "@/lib/monthlyPhotos";
import type { Furnishing } from "./FurnishingReview";
import type { InspectionCheck, InspectionPoint, InspectionReport } from "./InspectionReportReview";

export type Terms = {
  monthlyRent: number;
  currency: string;
  minTermMonths: number;
  maxTermMonths: number | null;
  upfrontMonths: number;
  furnished: "FURNISHED" | "SEMI" | "UNFURNISHED";
  utilities: Record<string, "INCLUDED" | "TENANT">;
  securityDepositMonths: number;
  securityDepositAmount?: number | null;
  noticePeriodDays: number;
  balanceMethods: string[];
  residencyRules: { monthlyPhotos?: MonthlyPhotoGroup[]; monthlyAmenities?: Array<{ roomCode: string | null; items: string[] }>; petsAllowed: boolean; maxOccupants: number } | null;
  availableFrom: string;
};
export type Quote = { tenantFee: number; landlordCommission: number; bookingAmount: number; balanceDue: number; landlordPayout: number };
export type Inspection = {
  ref: string;
  status: "REQUESTED" | "INVITED" | "ASSIGNED" | "SUBMITTED" | "PASSED" | "FAILED" | "CANCELLED";
  reason: string;
  partner: { code: string; name: string | null; phone: string | null } | null;
  assignedBy: string | null;
  assignedAt: string | null;
  dueBy: string | null;
  overdue: boolean;
  report: InspectionReport | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  validUntil: string | null;
  current: boolean;
  feeAmount: number | null;
  createdAt: string;
};
export type HistoryRow = { ref: string; status: string; reason: string; partnerCode: string | null; reviewedAt: string | null; validUntil: string | null; createdAt: string };
export type OnboardedBy = {
  code: string;
  name: string | null;
  phone: string | null;
  region: string | null;
  partnerStatus: string;
  source: "ASSISTED_LISTING" | "ATTRIBUTION";
  status: string;
  productType: string | null;
  since: string;
  verified: boolean;
};
export type Candidate = {
  code: string;
  name: string | null;
  region: string | null;
  territory: string | null;
  level: string;
  match: "AREA" | "REGION" | "OTHER";
  openVisits: number;
  doneInspections: number;
  assigned: boolean;
};
export type RawRules ={ smokingPolicy: string | null; overnightGuests: string | null; overnightNights: number | null; quietHours: string | null; other: string | null } | null;
export type AddonStatus = "DRAFT" | "PENDING" | "APPROVED" | "PAUSED" | "REJECTED";
/** A monthly add-on on a live nightly listing (section 16): reviewed here, on the nightly property. */
export type Addon = {
  ref: string;
  status: AddonStatus;
  note: string | null;
  reviewedAt: string | null;
  roomCode: string | null;
  room: { code: string; label: string; rooms: number } | null;
  /** Every unit type let by the month (empty = the whole place). */
  roomLines?: Array<{ code: string; label: string; rooms: number; maxLeases: number; monthlyRent: number }>;
  maxLeases: number;
  turnoverDays: number;
  monthlyPriority: boolean;
  bookingsOpen: boolean;
  runningLeases: number;
  updatedAt: string;
};
export type Data = {
  addon?: Addon | null;
  units?: { code: string; label: string; count: number; rent: number; quote: Quote | null }[];
  rentalMode: string;
  /** What stays and what the tenant brings, home by home. Absent until the terms are saved. */
  furnishing?: Furnishing | null;
  terms: Terms | null;
  inspectionRequiredForApproval?: boolean;
  monthlyVerificationPending?: boolean;
  quote?: Quote | null;
  landlord?: { granted: boolean; paused: boolean; pauseReason: string | null };
  pin?: InspectionPoint | null;
  checklist?: InspectionCheck[];
  inspection?: Inspection | null;
  history?: HistoryRow[];
  inspectionVisits?: Visit[];
  onboardedBy?: OnboardedBy[];
  candidates?: Candidate[];
  livingRules?: string[];
  rawRules?: RawRules;
};

export const money = (value: number, currency: string) => `${currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
export const eat = (iso: string | null | undefined) =>
  iso ? `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : "";
export const day = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "SP";
/** "3 Jan, 14:05", in Tanzania. */
export const shortEat = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }) : "");
export const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;

type Tone = "good" | "held" | "bad" | "moving" | undefined;
export const INSPECTION_STATUS: Record<Inspection["status"], { label: string; tone: Tone }> = {
  REQUESTED: { label: "No partner yet", tone: "held" }, INVITED: { label: "Invited, awaiting reply", tone: "moving" }, ASSIGNED: { label: "Visit booked", tone: "moving" },
  SUBMITTED: { label: "Report to review", tone: "held" }, PASSED: { label: "Passed", tone: "good" }, FAILED: { label: "Failed", tone: "bad" }, CANCELLED: { label: "Cancelled", tone: undefined },
};
