import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Circle as CircleIcon,
  ClipboardList,
  Copy,
  CreditCard,
  FileText,
  Flag,
  Headset,
  LifeBuoy,
  Lock,
  MapPin,
  MessageSquareText,
  ReceiptText,
  Send,
  Share2,
  ShieldCheck,
  Star,
  TicketCheck,
  UploadCloud,
  Users
} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Alert, Animated, Easing, Linking, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Line, Path, Stop, Text as SvgText } from "react-native-svg";

import { useAuth } from "../auth";
import { AmountText, AppButton, AppInput, AppText, SafeScreen, ShareTripButton, SheetModal, StateView, useSheetBottomInset } from "../components";
import { TourItinerary } from "../components/TourPieces";
import { TourBookingDocumentSheet } from "../components/TourBookingDocumentSheet";
import { getErrorMessage } from "../lib/apiClient";
import { webOrigin } from "../lib/webOrigin";
import { RootStackParamList } from "../navigation/types";
import { createTripShare } from "../tripSafety";
import { shareTourRecommendation } from "../tours/recommendation";
import {
  createTourTimelineInvite,
  CustomerTourBookingDetail,
  fetchCustomerTourBooking,
  parseTimelineToEvents,
  saveTourBookingDocument,
  saveTravellerDocument,
  startTourPickupCheckIn,
  submitTourChangeRequest,
  submitTourIssueReport,
  TourDocumentKind,
  uploadTravellerDocumentFile,
  validateTourPickup
} from "../tours";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "TourDetail">;
type ActionMode = "change" | "issue" | null;
type TimelineAction = "create" | "copy" | "share";
type RatingJourneyPoint = {
  key: string;
  label: string;
  title: string;
  rating: number;
  count: number;
  ratingLabel: string;
};
type TimelineSlot = {
  key: string;
  time: string;
  start: string;
  end: string;
  title: string;
  description: string;
  vibe: string;
  userRating: number;
  teamAverage: number;
  teamCount: number;
};
type TimelineDay = {
  day: number;
  title: string;
  description: string;
  slots: TimelineSlot[];
};
type RequiredDocumentSlot = {
  type: string;
  label: string;
  description: string;
  required?: boolean;
  accept?: string[];
  acceptLabel?: string;
};
type OperatorIssuedDocument = {
  id: string;
  type: string;
  label: string;
  url: string;
  status?: string;
  uploadedAt?: string;
};
type UploadedDocumentState = Record<string, { name: string; url?: string; status: "Uploaded" | "Pending" | "Failed" }>;
type DocumentResult =
  | {
      type: "documents";
      title: string;
      rows: Array<{ label: string; value: string }>;
      documents: RequiredDocumentSlot[];
      operatorDocuments: OperatorIssuedDocument[];
    };

function fmtDate(value?: string | null) {
  if (!value) return "Not set";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "Not set" : d.toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
}

/** Whole days from today to the date: 0 is today, negative is past, null when unknown. */
function daysFromToday(value?: string | null): number | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date();
  const a = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const b = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((b - a) / 86400000);
}

function fmtDateTime(value?: string | null) {
  if (!value) return "Not recorded";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "Not recorded" : d.toLocaleString();
}

function operatorName(item: CustomerTourBookingDetail) {
  const snap = item.operatorSnapshot || {};
  return String(snap.companyName || snap.operatorName || snap.name || "NoLSAF tour operator");
}

function listify(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string" || typeof item === "number") return String(item).trim();
        const obj = safeObject(item);
        return firstText(obj.label, obj.name, obj.title, obj.value, obj.description);
      })
      .filter(Boolean);
  }
  if (typeof value === "string") return value.split(/[\n,;|]+/).map((item) => item.trim()).filter(Boolean);
  return [];
}

function safeArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

const PDF_FILE_TYPES = ["application/pdf"];
const IMAGE_FILE_TYPES = ["image/jpeg", "image/png"];
const DEFAULT_TRAVELLER_DOCUMENTS: RequiredDocumentSlot[] = [
  {
    type: "PASSPORT_SIZE_PHOTO",
    label: "Passport Size Photo",
    description: "Clear recent passport-size image for entry permit processing.",
    required: true,
    accept: IMAGE_FILE_TYPES,
    acceptLabel: "JPG or PNG only"
  },
  {
    type: "TRAVEL_PASSPORT",
    label: "Travel Passport",
    description: "Passport biodata page used for this trip.",
    required: true,
    accept: PDF_FILE_TYPES,
    acceptLabel: "PDF only"
  },
  {
    type: "MEDICAL_CLEARANCE",
    label: "Medical Clearance",
    description: "Medical letter or fitness note when needed for package activities.",
    accept: PDF_FILE_TYPES,
    acceptLabel: "PDF only"
  },
  {
    type: "SUPPORTING_DOCUMENT",
    label: "Other Supporting Documents",
    description: "Any other requested file from your tour operator.",
    accept: PDF_FILE_TYPES,
    acceptLabel: "PDF only"
  },
  {
    type: "VACCINATION_CARD",
    label: "Vaccination Card",
    description: "General immunization card or travel vaccination booklet.",
    accept: PDF_FILE_TYPES,
    acceptLabel: "PDF only"
  },
  {
    type: "VISA_DOCUMENT",
    label: "Visa Document",
    description: "Visa approval page when the destination requires one.",
    accept: PDF_FILE_TYPES,
    acceptLabel: "PDF only"
  },
  {
    type: "YELLOW_FEVER_CERTIFICATE",
    label: "Yellow Fever Certificate",
    description: "Yellow fever vaccination proof for destinations that require it.",
    accept: PDF_FILE_TYPES,
    acceptLabel: "PDF only"
  }
];

function normalizeDocumentType(label: string) {
  const normalized = label.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (/PHOTO/.test(normalized)) return "PASSPORT_SIZE_PHOTO";
  if (/PASSPORT/.test(normalized)) return "TRAVEL_PASSPORT";
  if (/VISA/.test(normalized)) return "VISA_DOCUMENT";
  if (/YELLOW/.test(normalized)) return "YELLOW_FEVER_CERTIFICATE";
  if (/VACCIN|HEALTH/.test(normalized)) return "VACCINATION_CARD";
  if (/MEDICAL/.test(normalized)) return "MEDICAL_CLEARANCE";
  if (/ID|IDENT/.test(normalized)) return "NATIONAL_ID";
  return normalized || "SUPPORTING_DOCUMENT";
}

function requiredDocumentSlots(item: CustomerTourBookingDetail): RequiredDocumentSlot[] {
  const pkg = item.packageSnapshot || {};
  const md = item.metadata || {};
  const declared = [
    ...listify((pkg as any).requiredDocuments || (pkg as any).documentsRequired || (pkg as any).documentChecklist),
    ...listify((md as any).requiredDocuments || (md as any).documentChecklist)
  ];
  const slots = [...DEFAULT_TRAVELLER_DOCUMENTS];
  declared.forEach((label) => {
    const type = normalizeDocumentType(label);
    if (slots.some((slot) => slot.type === type)) return;
    slots.push({
      type,
      label: label.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim(),
      description: "Operator-requested support file for this package.",
      required: true,
      accept: PDF_FILE_TYPES,
      acceptLabel: "PDF only"
    });
  });

  const seen = new Set<string>();
  return slots.filter((slot) => {
      if (seen.has(slot.type)) return false;
      seen.add(slot.type);
      return true;
    });
}

function operatorIssuedDocuments(item: CustomerTourBookingDetail): OperatorIssuedDocument[] {
  const md = safeObject(item.metadata);
  const sources = [
    ...safeArray(md.operatorIssuedDocuments),
    ...safeArray(md.operatorDocuments),
    ...safeArray(md.completedDocuments),
    ...safeArray(md.entryPermits)
  ];
  return sources
    .map<OperatorIssuedDocument | null>((doc, index) => {
      const obj = safeObject(doc);
      const url = String(obj.url || obj.href || obj.documentUrl || "").trim();
      if (!url) return null;
      const type = String(obj.type || "ENTRY_PERMIT").toUpperCase();
      return {
        id: String(obj.id || `${type}-${index}`),
        type,
        label: String(obj.label || obj.title || (type === "ENTRY_PERMIT" ? "Completed Entry Permit" : type.replace(/_/g, " "))).trim(),
        url,
        status: String(obj.status || "Ready").trim(),
        uploadedAt: String(obj.uploadedAt || obj.createdAt || "").trim()
      };
    })
    .filter((doc): doc is OperatorIssuedDocument => Boolean(doc));
}

function pickupValidatedAt(item: CustomerTourBookingDetail): string | null {
  const md = safeObject(item.metadata);
  const shared = safeObject(item.pickupValidation || md.pickupValidation);
  const customer = safeObject(md.pickupValidationCustomer);
  const operator = safeObject(md.pickupValidationOperator);
  const timeline = safeObject(item.pickupTimeline);
  const raw =
    shared.validatedAt ||
    shared.firstMeetValidatedAt ||
    customer.validatedAt ||
    operator.validatedAt ||
    timeline.validatedAt ||
    (String(item.dashboardBucket || "").toUpperCase() === "COMPLETED" ? item.completedAt || item.updatedAt : null);
  return raw ? fmtDateTime(String(raw)) : null;
}

function timelineShareStatus(item: CustomerTourBookingDetail) {
  const team = item.timelineTeam || {};
  const share = item.timelineShare || {};
  const joined = Number(team.joinedTotal || 1);
  const total = Math.max(joined, Number(team.totalTravellers || item.travelerCount || 1));
  const invitedCapacity = Number(team.invitedCapacity || Math.max(0, total - 1));
  const remaining = Number.isFinite(Number(team.remainingTravellers)) ? Number(team.remainingTravellers) : Math.max(0, invitedCapacity - Math.max(0, joined - 1));
  const expiresAt = share.expiresAt || null;
  const expired = expiresAt != null && Date.parse(expiresAt) <= Date.now();
  return {
    url: expired ? "" : resolveTimelineUrl(share.inviteUrl || share.invitePath),
    expired,
    joined,
    total,
    remaining: Math.max(0, remaining),
    expiresAt
  };
}

function resolveTimelineUrl(value?: string | null) {
  if (!value?.trim()) return "";
  try {
    const url = new URL(value.trim(), webOrigin());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function statusDetailText(item: CustomerTourBookingDetail, paid: boolean, isCompleted: boolean) {
  if (isCompleted) return `Completed ${fmtDateTime(item.completedAt || item.updatedAt || item.endDate)}`;
  if (!paid) return "Complete payment to confirm the package.";
  const paidAt = fmtDateTime(item.paidAt);
  return paidAt === "Not recorded" ? "Package is ready for meetup validation." : `Payment confirmed ${paidAt}`;
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function packageList(source: Record<string, any>, keys: string[]): string[] {
  const values = keys.flatMap((key) => listify(source[key]));
  return Array.from(new Set(values));
}

function selectedMeetingPoint(item: CustomerTourBookingDetail, packageMeetingPoints: string[]): string {
  const md = safeObject(item.metadata);
  return firstText(
    md.selectedMeetingPoint,
    md.meetingPoint,
    md.pickupPoint,
    md.selectedAirport,
    safeObject(md.travelDetails).meetingPoint,
    packageMeetingPoints[0]
  );
}

function packageDayFacts(item: CustomerTourBookingDetail, days: TimelineDay[]): string[] {
  const pkg = safeObject(item.packageSnapshot);
  const md = safeObject(item.metadata);
  const duration = firstText(pkg.duration, pkg.days, md.duration, md.days);
  const nights = firstText(pkg.nights, md.nights);
  const facts = [
    duration ? `${duration} day${duration === "1" ? "" : "s"}` : "",
    nights ? `${nights} night${nights === "1" ? "" : "s"}` : "",
    days.length ? `${days.length} itinerary day${days.length === 1 ? "" : "s"}` : ""
  ].filter(Boolean);
  return Array.from(new Set(facts));
}

function wordCount(value: string) {
  const text = value.trim();
  return text ? text.split(/\s+/).length : 0;
}

function statusMeta(item: CustomerTourBookingDetail) {
  const bucket = String(item.dashboardBucket || "").toUpperCase();
  const pay = String(item.paymentStatus || "").toUpperCase();
  if (bucket === "COMPLETED") return { label: "Completed", color: colors.success, tint: "#e9f7ef" };
  if (bucket === "ACTIVE_TIMELINE") return { label: "Timeline live", color: "#2563eb", tint: "#eaf2ff" };
  if (bucket === "PAID_PACKAGES" || pay === "PAID") return { label: "Ready", color: colors.primary, tint: colors.brand[50] };
  return { label: "Payment pending", color: colors.warning, tint: "#fff7ed" };
}

function slotVibe(value: any): string {
  if (typeof value === "string") return "";
  return String(
    value?.experienceVibe ||
    value?.experience_vibe ||
    value?.vibe ||
    value?.difficulty ||
    value?.mood ||
    value?.tone ||
    ""
  ).trim();
}

function rawTimelineRows(item: CustomerTourBookingDetail): any[] {
  const md = item.metadata || {};
  const pkg = item.packageSnapshot || {};
  return [pkg.itinerary, md.itinerary, pkg.timelineDays, md.timelineDays]
    .find((value): value is any[] => Array.isArray(value) && value.length > 0) ?? [];
}

function dayEvents(row: any) {
  const declared = Array.isArray(row?.events) && row.events.length ? row.events : row?.timeline;
  if (Array.isArray(declared)) return declared.flatMap((entry) => typeof entry === "string" ? parseTimelineToEvents(entry) : entry ? [entry] : []);
  return parseTimelineToEvents(declared);
}

function normalizedTimeline(item: CustomerTourBookingDetail) {
  return rawTimelineRows(item)
    .map((row: any, index: number) => ({
      day: Number(row?.day || index + 1),
      title: String(row?.title || row?.name || `Day ${index + 1}`).trim(),
      description: String(row?.description || row?.notes || "").trim(),
      events: dayEvents(row)
    }))
    .filter((row) => row.title || row.description || row.events.length)
    .slice(0, 5);
}

const RATING_LABELS: Record<number, string> = {
  1: "Bored",
  2: "Okay",
  3: "Good",
  4: "Excited",
  5: "Beyond expectations"
};

function safeObject(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function eventTitle(value: any) {
  if (typeof value === "string") return value.trim() || "Activity";
  return String(value?.activity || value?.label || value?.title || value?.name || value?.description || "Activity").trim();
}

function ratingValues(entry: unknown): number[] {
  const obj = safeObject(entry);
  const ratings = safeObject(obj.ratings);
  const values = Object.keys(ratings).length
    ? Object.values(ratings).map((rating) => Number(safeObject(rating).rating || rating || 0))
    : obj.rating
      ? [Number(obj.rating || 0)]
      : [];
  return values.filter((rating) => Number.isFinite(rating) && rating >= 1 && rating <= 5);
}

function userRatingValue(entry: unknown, userId?: number): number {
  if (userId == null) return 0;
  const obj = safeObject(entry);
  const own = safeObject(obj.ratings)[String(userId)];
  const rating = Number(safeObject(own).rating || own || (Number(obj.ratedByUserId) === userId ? obj.rating : 0));
  return rating >= 1 && rating <= 5 ? rating : 0;
}

function normalizeDetailedTimeline(item: CustomerTourBookingDetail, userId?: number): TimelineDay[] {
  const ratings = safeObject(safeObject(item.metadata).timelineEventRatings);
  return rawTimelineRows(item)
    .map((row: any, index: number) => {
      const day = Number(row?.day || index + 1);
      const slots = dayEvents(row)
        .map((slot: any, slotIdx: number) => {
          const key = `${day}-${slotIdx}`;
          const values = ratingValues(ratings[key]);
          const teamAverage = values.length ? values.reduce((sum, rating) => sum + rating, 0) / values.length : 0;
          const userRating = userRatingValue(ratings[key], userId);
          const [rangeStart, rangeEnd] = String(slot?.timeRange || slot?.time || "").split(/\s*(?:[-–—]|\bto\b)\s*/i);
          const start = String(slot?.startTime || slot?.start || slot?.from || rangeStart || "").trim();
          const end = String(slot?.endTime || slot?.end || slot?.to || rangeEnd || "").trim();
          return {
            key,
            time: start && end ? `${start}–${end}` : start || end || "Flexible",
            start,
            end,
            title: eventTitle(slot),
            description: typeof slot === "string" ? "" : String(slot?.description || slot?.details || slot?.notes || "").trim(),
            vibe: slotVibe(slot),
            userRating,
            teamAverage: Number(teamAverage.toFixed(1)),
            teamCount: values.length
          };
        })
        .filter((slot: TimelineSlot) => slot.time || slot.title || slot.description);

      return {
        day,
        title: String(row?.title || row?.name || `Day ${day}`).trim(),
        description: String(row?.description || row?.notes || "").trim(),
        slots
      };
    })
    .filter((day) => day.title || day.description || day.slots.length);
}

function buildRatingJourney(item: CustomerTourBookingDetail): RatingJourneyPoint[] {
  const ratings = safeObject(safeObject(item.metadata).timelineEventRatings);
  const days = normalizedTimeline(item);
  const points: RatingJourneyPoint[] = [];

  days.forEach((day) => {
    const slots = day.events.length ? day.events : [{ title: day.title }];
    slots.forEach((slot, slotIdx) => {
      const key = `${day.day}-${slotIdx}`;
      const values = ratingValues(ratings[key]);
      if (!values.length) return;
      const average = values.reduce((sum, rating) => sum + rating, 0) / values.length;
      const rounded = Math.max(1, Math.min(5, Math.round(average)));
      points.push({
        key,
        label: `D${day.day}.${slotIdx + 1}`,
        title: eventTitle(slot),
        rating: Number(average.toFixed(2)),
        count: values.length,
        ratingLabel: RATING_LABELS[rounded] || `${average.toFixed(1)}/5`
      });
    });
  });

  if (points.length) return points;

  return Object.entries(ratings)
    .map(([key, entry], index) => {
      const values = ratingValues(entry);
      if (!values.length) return null;
      const average = values.reduce((sum, rating) => sum + rating, 0) / values.length;
      const rounded = Math.max(1, Math.min(5, Math.round(average)));
      const obj = safeObject(entry);
      return {
        key,
        label: key.replace("-", ".") || `R${index + 1}`,
        title: String(obj.title || "Timeline event"),
        rating: Number(average.toFixed(2)),
        count: values.length,
        ratingLabel: RATING_LABELS[rounded] || `${average.toFixed(1)}/5`
      };
    })
    .filter((point): point is RatingJourneyPoint => Boolean(point));
}

export function TourDetailScreen({ route, navigation }: Props) {
  const { token, user } = useAuth();
  const bookingId = route.params.id;
  // API paths use the opaque tr_ reference; the numeric id stays for display codes and payment.
  const bookingKey = route.params.ref || bookingId;
  const [item, setItem] = useState<CustomerTourBookingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<ActionMode>(null);
  const [actionTitle, setActionTitle] = useState("");
  const [actionBody, setActionBody] = useState("");
  const [documentResult, setDocumentResult] = useState<DocumentResult | null>(null);
  const [bookingDocument, setBookingDocument] = useState<TourDocumentKind | null>(null);
  const [documentUploads, setDocumentUploads] = useState<UploadedDocumentState>({});
  const [uploadingDocument, setUploadingDocument] = useState<string | null>(null);
  const [meetupSheetOpen, setMeetupSheetOpen] = useState(false);
  const [meetupCode, setMeetupCode] = useState("");
  const [timelineAction, setTimelineAction] = useState<TimelineAction | null>(null);
  const [timelineError, setTimelineError] = useState("");
  const [timelineCopied, setTimelineCopied] = useState(false);
  const [openPanel, setOpenPanel] = useState<string | null>(null);
  const [sharingTrip, setSharingTrip] = useState(false);
  const copyResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timelineActionLock = useRef(false);

  const load = useCallback(async () => {
    if (!token) {
      setError("Please sign in to view this tour package.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const booking = await fetchCustomerTourBooking(token, bookingKey);
      setItem(booking);
      const savedDocuments = Array.isArray(booking.metadata?.travellerDocuments) ? booking.metadata.travellerDocuments : [];
      setDocumentUploads(Object.fromEntries(savedDocuments.filter((doc: any) => doc?.type && doc?.url).map((doc: any) => [doc.type, { name: doc.fileName || doc.label || doc.type, url: doc.url, status: "Uploaded" as const }])));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load this tour package.");
    } finally {
      setLoading(false);
    }
  }, [bookingId, bookingKey, token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => () => {
    if (copyResetTimer.current) clearTimeout(copyResetTimer.current);
  }, []);

  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("MyTours"));

  const showVoucher = () => setBookingDocument("voucher");
  const showReceipt = () => setBookingDocument("receipt");

  const showDocuments = () => {
    if (!item) return;
    setDocumentResult({
      type: "documents",
      title: "Required Documents",
      documents: requiredDocumentSlots(item),
      operatorDocuments: operatorIssuedDocuments(item),
      rows: [{ label: "Booking code", value: item.bookingCode || "Not recorded" }]
    });
  };

  const uploadRequiredDocument = async (slot: RequiredDocumentSlot) => {
    if (!token) {
      Alert.alert("Documents", "Please sign in to upload documents.");
      return;
    }
    setUploadingDocument(slot.type);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
        type: slot.accept || PDF_FILE_TYPES
      });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      if (!asset?.uri) throw new Error("Could not read the selected file.");
      const mimeType = asset.mimeType || "application/octet-stream";
      if (slot.accept?.length && !slot.accept.includes(mimeType)) {
        throw new Error(`This slot accepts ${slot.acceptLabel || "the specified file type"}.`);
      }
      const uploaded = await uploadTravellerDocumentFile(token, {
        uri: asset.uri,
        name: asset.name || `${slot.type.toLowerCase()}.pdf`,
        type: mimeType,
        file: (asset as any).file || null
      });
      const url = uploaded.secure_url || uploaded.url;
      if (!url) throw new Error("Upload completed without a document URL.");
      await saveTravellerDocument(token, {
        type: slot.type,
        url,
        metadata: {
          bookingId,
          bookingCode: item?.bookingCode || null,
          label: slot.label,
          source: "mobile_tour_package",
          uploadedAt: new Date().toISOString()
        }
      });
      await saveTourBookingDocument(token, bookingKey, {
        type: slot.type,
        label: slot.label,
        url,
        fileName: asset.name || slot.label
      });
      setDocumentUploads((current) => ({
        ...current,
        [slot.type]: { name: asset.name || slot.label, url, status: "Uploaded" }
      }));
      setMessage(`${slot.label} uploaded for operator review.`);
    } catch (err) {
      setDocumentUploads((current) => ({
        ...current,
        [slot.type]: { name: slot.label, status: "Failed" }
      }));
      Alert.alert("Upload failed", err instanceof Error ? err.message : "Could not upload this document.");
    } finally {
      setUploadingDocument(null);
    }
  };

  const continuePayment = () => {
    const accessToken = String(item?.paymentResume?.paymentAccessToken || "");
    if (!accessToken) {
      Alert.alert("Payment", "Payment link is not active. Please request support from this booking.");
      return;
    }
    navigation.navigate("TourBookingPayment", { bookingId, accessToken });
  };

  const startMeetup = async () => {
    if (!token) return;
    setActionLoading(true);
    setMessage(null);
    try {
      const res = await startTourPickupCheckIn(token, bookingKey);
      setMeetupCode(String(res.bookingCodeSuffix || item?.bookingCodeSuffix || ""));
      setMessage(res.message || "Meetup check-in started.");
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not start meetup check-in.");
    } finally {
      setActionLoading(false);
    }
  };

  const confirmMeetup = async () => {
    if (!token) return;
    setActionLoading(true);
    setMessage(null);
    try {
      const res = await validateTourPickup(token, bookingKey, meetupCode || item?.bookingCodeSuffix);
      if (res.bookingCodeSuffix) setMeetupCode(String(res.bookingCodeSuffix));
      if (res.pickupValidationCustomer || res.pickupTimeline) {
        setItem((current) => {
          if (!current) return current;
          return {
            ...current,
            metadata: {
              ...(current.metadata || {}),
              ...(res.pickupValidationCustomer ? { pickupValidationCustomer: res.pickupValidationCustomer } : {})
            },
            ...(res.pickupValidation ? { pickupValidation: res.pickupValidation } : {}),
            ...(res.pickupTimeline ? { pickupTimeline: res.pickupTimeline } : {})
          };
        });
      }
      setMessage(res.message || "Meetup confirmation recorded.");
      setMeetupSheetOpen(false);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not confirm meetup.");
    } finally {
      setActionLoading(false);
    }
  };

  // One tap on meetup day, behind a confirm so it is never pressed by accident.
  const meetGuide = () => {
    Alert.alert("Met your guide?", "Confirm only when you are with your guide. This tells NoLSAF your trip has started.", [
      { text: "Not yet", style: "cancel" },
      { text: "Yes, I met them", onPress: () => void confirmMeetup() }
    ]);
  };

  const shareTrip = async () => {
    if (!token || !item || sharingTrip) return;
    setSharingTrip(true);
    try {
      const result = await createTripShare(token, { serviceKind: "TOUR", serviceId: item.id });
      await Share.share({
        title: "My NoLSAF trip",
        message: `I am sharing my active NoLSAF trip for safety. Open the secure live link: ${result.url}`,
        url: result.url
      });
    } catch (cause) {
      Alert.alert("Share my trip", cause instanceof Error ? cause.message : "Could not create a secure trip link.");
    } finally {
      setSharingTrip(false);
    }
  };

  const openMeetupGuide = () => {
    setMeetupCode(String(item?.bookingCodeSuffix || ""));
    setMeetupSheetOpen(true);
  };

  const handleTimelineAction = async (action: TimelineAction) => {
    if (!item || timelineActionLock.current) return;
    timelineActionLock.current = true;
    setTimelineAction(action);
    setTimelineError("");
    try {
      if (action === "create") {
        if (!token) throw new Error("Sign in to create an invite.");
        setTimelineCopied(false);
        const response = await createTourTimelineInvite(token, bookingKey);
        const inviteUrl = resolveTimelineUrl(response.inviteUrl || response.invitePath);
        if (!inviteUrl) throw new Error("Could not prepare the invite link. Try again.");
        setItem((current) => current ? {
          ...current,
          timelineTeam: response.invite?.team ?? current.timelineTeam,
          timelineShare: { hasInvite: true, inviteUrl, invitePath: response.invitePath, expiresAt: response.invite?.expiresAt }
        } : current);
        return;
      }

      const { url, expired } = timelineShareStatus(item);
      if (!url) throw new Error(expired ? "This invite expired. Create a new link to share." : "Create a timeline invite first.");
      if (action === "share") {
        await Share.share({ title: "NoLSAF trip timeline", message: `Follow our NoLSAF trip timeline:\n${url}` });
        return;
      }
      await Clipboard.setStringAsync(url);
      if (copyResetTimer.current) clearTimeout(copyResetTimer.current);
      setTimelineCopied(true);
      copyResetTimer.current = setTimeout(() => {
        setTimelineCopied(false);
        copyResetTimer.current = null;
      }, 4000);
    } catch (failure) {
      setTimelineCopied(false);
      setTimelineError(getErrorMessage(failure, "Could not update the timeline invite. Try again."));
    } finally {
      setTimelineAction(null);
      timelineActionLock.current = false;
    }
  };

  const submitAction = async () => {
    if (!token || !actionMode) return;
    const title = actionTitle.trim();
    const body = actionBody.trim();
    if (!title || !body) {
      setMessage("Add a title and short details first.");
      return;
    }
    if (wordCount(body) > 30) {
      setMessage("Keep details within 30 words.");
      return;
    }
    setActionLoading(true);
    setMessage(null);
    try {
      if (actionMode === "change") {
        await submitTourChangeRequest(token, bookingKey, { title, message: body });
        setMessage("Change request sent.");
      } else {
        await submitTourIssueReport(token, bookingKey, { title, message: body });
        setMessage("Issue report sent.");
      }
      setActionMode(null);
      setActionTitle("");
      setActionBody("");
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not send this request.");
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <SafeScreen>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
          <AppText variant="bodySmall" tone="muted">
            Loading tour package...
          </AppText>
        </View>
      </SafeScreen>
    );
  }

  if (error || !item) {
    return (
      <SafeScreen>
        <BackButton onPress={back} />
        <View style={styles.stateWrap}>
          <StateView title="Could not load tour" message={error || "Tour package not found."} actionLabel="Try again" onAction={load} />
        </View>
      </SafeScreen>
    );
  }

  const detailedTimeline = normalizeDetailedTimeline(item, user?.id);
  const itinerary = detailedTimeline.map((day) => ({
    day: day.day,
    title: day.title,
    description: day.description,
    events: day.slots.map((slot) => ({
      start: slot.start,
      end: slot.end,
      activity: slot.title,
      description: slot.description,
      vibe: slot.vibe,
      rating: slot.userRating,
      teamAverage: slot.teamAverage,
      teamCount: slot.teamCount
    }))
  }));
  const pkg = item.packageSnapshot || {};
  const md = item.metadata || {};
  const inclusions = packageList(pkg as Record<string, any>, ["inclusions", "included", "includes", "includedItems", "includedInPackage"]);
  const exclusions = packageList(pkg as Record<string, any>, ["exclusions", "excluded", "excludes", "notIncluded", "excludedItems", "excludedFromPackage"]);
  const meetingPoints = [
    ...packageList(pkg as Record<string, any>, ["meetingPoints", "meetingPoint", "departurePoints", "departurePoint", "pickupPoints", "pickupPoint", "startPoints", "startPoint"]),
    ...packageList(md as Record<string, any>, ["selectedMeetingPoint", "meetingPoint", "pickupPoint", "selectedAirport"])
  ];
  const meetingPoint = selectedMeetingPoint(item, meetingPoints);
  const packageDays = packageDayFacts(item, detailedTimeline);
  const changeRequests = Array.isArray((md as any).changeRequests) ? (md as any).changeRequests : [];
  const issueReports = Array.isArray((md as any).issueReports) ? (md as any).issueReports : [];
  const bucket = String(item.dashboardBucket || "").toUpperCase();
  const isCompleted = bucket === "COMPLETED";
  const paid = isCompleted || bucket === "PAID_PACKAGES" || bucket === "ACTIVE_TIMELINE" || String(item.paymentStatus || "").toUpperCase() === "PAID" || Boolean(item.paidAt);
  const meetupValidatedAt = pickupValidatedAt(item);
  const meetupConfirmed = Boolean(meetupValidatedAt);
  const meetupProofCode = String(item.bookingCodeSuffix || item.bookingCode || bookingId).toUpperCase();
  const timelineUnlocked = bucket === "ACTIVE_TIMELINE" || isCompleted;
  const timelineShare = timelineShareStatus(item);
  const amount = Number(item.grossAmount || 0);
  const daysToStart = daysFromToday(item.startDate);
  const tripDays = Number(firstText((pkg as any).duration, (pkg as any).days, (md as any).duration, (md as any).days)) || detailedTimeline.length || 0;
  const onTrip = timelineUnlocked && !isCompleted;
  const meetupDay = paid && !isCompleted && !meetupConfirmed && !timelineUnlocked && daysToStart != null && daysToStart <= 0;
  const todayIndex = onTrip && daysToStart != null ? Math.max(1, Math.min(Math.max(1, tripDays), 1 - daysToStart)) : 1;
  const todayPlan = onTrip ? detailedTimeline.find((day) => day.day === todayIndex) || null : null;
  const travellers = Number(item.travelerCount || 1);
  const subLine = [operatorName(item), tripDays ? `${tripDays} day${tripDays === 1 ? "" : "s"}` : "", `${travellers} traveller${travellers === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  const stepsDone = !paid ? 0 : isCompleted || timelineUnlocked ? 4 : meetupConfirmed ? 3 : 2;
  const stepNow = !paid ? 0 : meetupDay ? 2 : -1;
  const stepNames = [paid ? "Paid" : "Pay", "Ready", "Meetup", "Trip"];
  const meetCode = String(meetupCode || item.bookingCodeSuffix || "").toUpperCase();
  const hasSetup = Boolean(meetingPoint || packageDays.length || inclusions.length || exclusions.length);
  const requestCount = changeRequests.length + issueReports.length;
  const toggle = (key: string) => setOpenPanel((current) => (current === key ? null : key));
  const tileDate = new Date(String((isCompleted ? item.endDate || item.completedAt : item.startDate) || ""));
  const tileOk = !Number.isNaN(tileDate.getTime());
  const recommendTour = () => void shareTourRecommendation(item);
  const completedDate = item.completedAt || item.endDate;

  return (
    <SafeScreen>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.tdContent}>
        <View style={styles.tdTopBar}>
          <BackButton onPress={back} />
          <AppText variant="titleSm" weight="bold" style={styles.flex}>
            My trip
          </AppText>
          {paid && !isCompleted ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Share my trip for safety" onPress={shareTrip} style={({ pressed }) => [styles.tdIconBtn, pressed && styles.pressed]} hitSlop={6}>
              {sharingTrip ? <ActivityIndicator color={colors.primary} size="small" /> : <Share2 color={colors.ink} size={18} />}
            </Pressable>
          ) : null}
        </View>

        {/* Who, when, how many */}
        <View style={styles.tdHead}>
          <View style={[styles.tdDateTile, meetupDay && styles.tdDateTileNow, onTrip && styles.tdDateTileOn, isCompleted && styles.tdDateTileDone]}>
            {onTrip ? (
              <>
                <AppText variant="titleSm" weight="extraBold" tone="inverse">
                  {todayIndex}
                </AppText>
                <AppText variant="caption" weight="bold" tone="inverse" style={styles.tdTileSmall}>
                  {tripDays ? `OF ${tripDays}` : "DAY"}
                </AppText>
              </>
            ) : tileOk ? (
              <>
                <AppText variant="titleSm" weight="extraBold" style={{ color: meetupDay ? colors.warningText : isCompleted ? colors.success : colors.primary }}>
                  {tileDate.getDate()}
                </AppText>
                <AppText variant="caption" weight="bold" style={[styles.tdTileSmall, { color: meetupDay ? colors.warningText : isCompleted ? colors.success : colors.primary }]}>
                  {meetupDay && daysToStart === 0 ? "TODAY" : tileDate.toLocaleDateString(undefined, { month: "short" }).toUpperCase()}
                </AppText>
              </>
            ) : (
              <CalendarDays color={colors.primary} size={20} />
            )}
          </View>
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
              {item.title || "Tour package"}
            </AppText>
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {subLine}
            </AppText>
          </View>
        </View>

        {/* Pay, Ready, Meetup, Trip */}
        <View>
          <View style={styles.tdSteps}>
            {stepNames.map((name, index) => (
              <View key={name} style={[styles.tdStepBar, index < stepsDone && styles.tdStepDone, index === stepNow && styles.tdStepNow]} />
            ))}
          </View>
          <View style={styles.tdStepNames}>
            {stepNames.map((name, index) => (
              <AppText key={name} variant="caption" tone={index === stepNow ? "default" : "soft"} weight={index === stepNow ? "bold" : undefined} style={[styles.tdStepName, index === stepNow && { color: colors.warningText }]}>
                {name}
              </AppText>
            ))}
          </View>
        </View>

        {/* The one thing to do now */}
        <View style={styles.tdNext}>
          {!paid ? (
            <>
              <AppText variant="caption" tone="soft">Next step</AppText>
              <View style={styles.tdNextTitleRow}>
                <AppText variant="bodySmall" weight="bold" style={styles.flex}>
                  Finish payment
                </AppText>
                {amount > 0 ? <AmountText amount={amount} currency={item.currency || "USD"} variant="bodySmall" weight="bold" tone="primary" /> : null}
              </View>
              <AppText variant="caption" tone="muted">
                Pay to confirm this trip with the operator.
              </AppText>
              <AppButton title="Continue payment" compact onPress={continuePayment} icon={<CreditCard color={colors.white} size={16} />} style={styles.tdNextBtn} />
            </>
          ) : isCompleted ? (
            <>
              <AppText variant="caption" tone="soft">Trip complete</AppText>
              {completedDate ? <AppText variant="bodySmall" weight="bold">Finished {fmtDate(completedDate)}</AppText> : null}
              <AppText variant="caption" tone="muted">
                Send a friend a link to explore this tour on NoLSAF.
              </AppText>
              <AppButton title="Recommend this trip" compact variant="secondary" onPress={recommendTour} icon={<Share2 color={colors.primary} size={16} />} style={styles.tdNextBtn} />
            </>
          ) : onTrip ? (
            <>
              <AppText variant="caption" tone="soft">Today · Day {todayIndex}</AppText>
              <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
                {todayPlan?.title || "Your trip is live"}
              </AppText>
              {todayPlan?.slots.length ? (
                <View style={styles.tdSlots}>
                  {todayPlan.slots.slice(0, 4).map((slot) => (
                    <View key={slot.key} style={styles.tdSlot}>
                      {slot.userRating ? <CheckCircle2 color={colors.primary} size={14} /> : <CircleIcon color={colors.softText} size={14} />}
                      <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.tdSlotTime}>
                        {slot.time}
                      </AppText>
                      <AppText variant="caption" numberOfLines={1} style={styles.flex}>
                        {slot.title}
                      </AppText>
                      {slot.userRating ? (
                        <AppText variant="caption" weight="bold" tone="primary">
                          {slot.userRating}/5
                        </AppText>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : (
                <AppText variant="caption" tone="muted">
                  Open all days below to follow the plan.
                </AppText>
              )}
            </>
          ) : meetupConfirmed ? (
            <>
              <AppText variant="caption" tone="soft">Meetup recorded</AppText>
              <AppText variant="bodySmall" weight="bold">
                Waiting for your guide to confirm
              </AppText>
              <AppText variant="caption" tone="muted">
                Your day by day opens once they do.
              </AppText>
              <View style={styles.tdProof}>
                <View style={styles.flex}>
                  <AppText variant="caption" tone="soft">Proof</AppText>
                  <AppText variant="bodySmall" weight="mono" numberOfLines={1}>
                    {meetupProofCode}
                  </AppText>
                </View>
                <MeetupSignatureBarcode seed={`${item.bookingCode || bookingId}|${meetupValidatedAt || ""}`} />
              </View>
            </>
          ) : meetupDay ? (
            <View style={styles.tdCenter}>
              <AppText variant="caption" tone="soft">Show this to your guide</AppText>
              <AppText variant="title" weight="mono" tone="primary" style={styles.tdCode}>
                {meetCode || "----"}
              </AppText>
              <AppText variant="caption" tone="muted" style={styles.tdCenterText}>
                Your guide confirms too. Once you both confirm, your trip has started and NoLSAF stands behind it.
              </AppText>
              <AppButton title="I met my guide" compact loading={actionLoading} onPress={meetGuide} icon={<ShieldCheck color={colors.white} size={16} />} style={styles.tdNextBtnFull} />
            </View>
          ) : (
            <>
              <AppText variant="caption" tone="soft">Next step</AppText>
              <AppText variant="bodySmall" weight="bold">
                {daysToStart == null ? "Your trip is ready" : daysToStart === 1 ? "Trip starts tomorrow" : `Trip starts in ${daysToStart} days`}
              </AppText>
              <AppText variant="caption" tone="muted">
                Keep your voucher close. Add the documents your operator asked for.
              </AppText>
              <View style={styles.tdNextActions}>
                <AppButton title="Open voucher" compact loading={actionLoading} onPress={showVoucher} style={styles.flex} />
                <AppButton title="Documents" compact variant="secondary" onPress={showDocuments} style={styles.flex} />
              </View>
            </>
          )}
        </View>

        {paid ? (
          <View style={styles.tdDocs}>
            <DocTile Icon={TicketCheck} label="Voucher" onPress={showVoucher} />
            <DocTile Icon={ReceiptText} label="Receipt" onPress={showReceipt} />
            <DocTile Icon={FileText} label="Docs" onPress={showDocuments} />
            <DocTile
              Icon={Users}
              label="Group"
              onPress={() => navigation.navigate("TravellerGroups", { tourBookingId: bookingId, tourBookingRef: route.params.ref || item.tourReference, tourBookingTitle: item.title || undefined })}
            />
          </View>
        ) : null}

        <View style={styles.tdRows}>
          {paid && meetingPoint && !timelineUnlocked && !isCompleted ? (
            <TripRow Icon={MapPin} title="Meetup point" sub={meetingPoint} onPress={meetupConfirmed ? undefined : openMeetupGuide} />
          ) : null}

          {paid && !isCompleted && (meetupConfirmed || timelineUnlocked) ? (
            <>
              <TripRow
                Icon={Users}
                title="Trip followers"
                sub={openPanel === "team" ? undefined : `${timelineShare.joined} of ${timelineShare.total} joined`}
                open={openPanel === "team"}
                onPress={() => toggle("team")}
              />
              {openPanel === "team" ? (
                <TimelineLinkCard
                  invite={timelineShare}
                  busy={timelineAction}
                  copied={timelineCopied}
                  error={timelineError}
                  onAction={(action) => void handleTimelineAction(action)}
                />
              ) : null}
            </>
          ) : null}

          {timelineUnlocked ? (
            <>
              <TripRow Icon={CalendarDays} title={itinerary.length > 1 ? `All ${itinerary.length} days` : "Day by day"} open={openPanel === "days"} onPress={() => toggle("days")} />
              {openPanel === "days" ? (
                itinerary.length ? <TourItinerary days={itinerary} currentDay={onTrip ? todayIndex : undefined} /> : (
                  <View style={styles.auditEmpty}>
                    <AppText variant="bodySmall" tone="muted">The operator hasn’t published the day-by-day plan for this booking yet.</AppText>
                  </View>
                )
              ) : null}
            </>
          ) : paid ? (
            <TripRow Icon={Lock} title="Day by day opens at meetup" muted />
          ) : null}

          {timelineUnlocked && meetupConfirmed ? (
            <>
              <TripRow Icon={ShieldCheck} title="Meetup proof" sub={meetupValidatedAt || undefined} open={openPanel === "proof"} onPress={() => toggle("proof")} />
              {openPanel === "proof" ? (
                <View style={styles.tdPanel}>
                  <View style={styles.tdProof}>
                    <View style={styles.flex}>
                      <AppText variant="caption" tone="soft">Proof</AppText>
                      <AppText variant="bodySmall" weight="mono" numberOfLines={1}>
                        {meetupProofCode}
                      </AppText>
                    </View>
                    <MeetupSignatureBarcode seed={`${item.bookingCode || bookingId}|${meetupValidatedAt || ""}`} />
                  </View>
                </View>
              ) : null}
            </>
          ) : null}

          {isCompleted ? (
            <>
              <TripRow Icon={Star} title="How the trip went" open={openPanel === "ratings"} onPress={() => toggle("ratings")} />
              {openPanel === "ratings" ? <CompletedExperience item={item} onRecommend={recommendTour} /> : null}
            </>
          ) : null}

          {hasSetup ? (
            <>
              <TripRow Icon={ClipboardList} title="What's included" open={openPanel === "setup"} onPress={() => toggle("setup")} />
              {openPanel === "setup" ? <PackageFacts meetingPoint={meetingPoint} days={packageDays} included={inclusions} excluded={exclusions} /> : null}
            </>
          ) : null}

          <TripRow
            Icon={LifeBuoy}
            title={meetupDay ? "Guide not here? Get help" : "Need help with this trip"}
            sub={requestCount ? `${requestCount} request${requestCount === 1 ? "" : "s"} sent` : undefined}
            open={openPanel === "help"}
            onPress={() => toggle("help")}
          />
          {openPanel === "help" ? (
            <View style={styles.tdPanel}>
              <View style={styles.tdHelpChips}>
                <Pressable accessibilityRole="button" onPress={() => setActionMode("change")} style={[styles.tdHelpChip, actionMode === "change" && styles.tdHelpChipOn]}>
                  <MessageSquareText color={colors.primary} size={14} />
                  <AppText variant="caption" weight="bold" tone="primary">Request change</AppText>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => setActionMode("issue")} style={[styles.tdHelpChip, actionMode === "issue" && styles.tdHelpChipDanger]}>
                  <AlertTriangle color={colors.danger} size={14} />
                  <AppText variant="caption" weight="bold" tone="danger">Report issue</AppText>
                </Pressable>
              </View>
              {actionMode ? (
                <View style={styles.form}>
                  <AppInput label={actionMode === "change" ? "Change title" : "Issue title"} value={actionTitle} onChangeText={setActionTitle} placeholder="Short title" />
                  <AppInput
                    label="Details"
                    value={actionBody}
                    onChangeText={setActionBody}
                    placeholder="Max 30 words"
                    multiline
                    style={styles.textArea}
                  />
                  <View style={styles.formFooter}>
                    <AppText variant="caption" tone={wordCount(actionBody) > 30 ? "danger" : "muted"}>
                      {wordCount(actionBody)}/30 words
                    </AppText>
                    <AppButton title="Send" compact loading={actionLoading} onPress={submitAction} icon={<Send color={colors.white} size={16} />} style={styles.sendButton} />
                  </View>
                </View>
              ) : null}
              <AuditFlow changes={changeRequests} issues={issueReports} />
            </View>
          ) : null}
        </View>

        {message ? (
          <View style={styles.messageBox}>
            <AppText variant="caption" weight="bold" tone="primary">
              {message}
            </AppText>
          </View>
        ) : null}
      </ScrollView>
      <DocumentResultSheet
        result={documentResult}
        uploads={documentUploads}
        uploadingDocument={uploadingDocument}
        onUploadDocument={uploadRequiredDocument}
        onClose={() => setDocumentResult(null)}
      />
      <TourBookingDocumentSheet kind={bookingDocument} token={token} booking={bookingKey} onClose={() => setBookingDocument(null)} />
      <MeetupValidationSheet
        visible={meetupSheetOpen}
        code={meetupCode || item?.bookingCodeSuffix || ""}
        loading={actionLoading}
        onStart={startMeetup}
        onConfirm={confirmMeetup}
        onClose={() => setMeetupSheetOpen(false)}
      />
    </SafeScreen>
  );
}

function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.backButton}>
      <ArrowLeft color={colors.ink} size={22} />
    </Pressable>
  );
}

/** One small document shortcut in the four-up row. */
function DocTile({ Icon, label, onPress }: { Icon: typeof CalendarDays; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.tdDoc, pressed && styles.pressed]}>
      <Icon color={colors.primary} size={18} />
      <AppText variant="caption" weight="semiBold" numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** One line on the trip page; opens a panel below it when it has one. */
function TripRow({
  Icon,
  title,
  sub,
  open,
  muted,
  onPress
}: {
  Icon: typeof CalendarDays;
  title: string;
  sub?: string;
  open?: boolean;
  muted?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      <Icon color={muted ? colors.softText : colors.primary} size={16} />
      <View style={styles.flex}>
        <AppText variant="caption" weight={muted ? undefined : "semiBold"} tone={muted ? "soft" : "default"} numberOfLines={1}>
          {title}
        </AppText>
        {sub ? (
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {sub}
          </AppText>
        ) : null}
      </View>
      {onPress ? <ChevronRight color={colors.softText} size={16} style={open ? styles.tdChevronOpen : undefined} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.tdRow}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: Boolean(open) }} onPress={onPress} style={({ pressed }) => [styles.tdRow, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

function TimelineLinkCard({
  invite,
  busy,
  copied,
  error,
  onAction
}: {
  invite: ReturnType<typeof timelineShareStatus>;
  busy: TimelineAction | null;
  copied: boolean;
  error: string;
  onAction: (action: TimelineAction) => void;
}) {
  const { url, expired, joined, total, remaining, expiresAt } = invite;
  const progress = Math.min(100, Math.max(0, joined / Math.max(1, total) * 100));
  const allJoined = remaining === 0;
  return (
    <View style={styles.timelineLinkCard}>
      <View style={styles.timelineLinkTop}>
        <View style={styles.timelineLinkIcon}>
          <Share2 color={colors.primary} size={18} />
        </View>
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold">Timeline invite</AppText>
          <AppText variant="caption" tone="muted">
            {allJoined ? "Everyone can follow the day-by-day plan."
              : expired ? "The previous invite has expired."
              : "Invite the other travellers to follow the day-by-day plan."}
          </AppText>
        </View>
      </View>
      <View style={styles.timelineLinkProgress}>
        <View style={styles.timelineLinkCount}>
          <AppText variant="bodySmall" weight="bold" tone="primary">{joined} of {total} joined</AppText>
          <AppText variant="caption" tone="muted">{allJoined ? "Group complete" : `${remaining} ${remaining === 1 ? "place" : "places"} left`}</AppText>
        </View>
        <View style={styles.timelineLinkTrack} importantForAccessibility="no-hide-descendants">
          <View style={[styles.timelineLinkFill, { width: `${progress}%` }]} />
        </View>
      </View>
      {url ? (
        <>
          {expiresAt && Number.isFinite(Date.parse(expiresAt)) ? <AppText variant="caption" tone="muted">Link expires {fmtDate(expiresAt)}</AppText> : null}
          <View style={styles.timelineLinkActions}>
            <AppButton title={copied ? "Copied" : "Copy link"} variant="secondary" compact
              disabled={busy !== null} loading={busy === "copy"} onPress={() => onAction("copy")}
              icon={copied ? <CheckCircle2 color={colors.primary} size={16} /> : <Copy color={colors.primary} size={16} />} style={styles.flex}
              accessibilityLabel={copied ? "Invite link copied" : "Copy timeline invite link"} />
            <AppButton title="Share link" compact disabled={busy !== null} loading={busy === "share"} onPress={() => onAction("share")}
              icon={<Share2 color={colors.white} size={16} />} style={styles.flex} />
          </View>
        </>
      ) : !allJoined ? (
        <AppButton title={expired ? "Create new invite link" : "Create invite link"} compact loading={busy === "create"}
          icon={<Share2 color={colors.white} size={16} />} onPress={() => onAction("create")} />
      ) : null}
      {copied ? <AppText variant="caption" tone="primary" accessibilityLiveRegion="polite">Link copied. Paste it into any chat.</AppText> : null}
      {error ? <AppText variant="bodySmall" tone="danger" accessibilityLiveRegion="polite">{error}</AppText> : null}
    </View>
  );
}

function MeetupValidationSheet({
  visible,
  code,
  loading,
  onStart,
  onConfirm,
  onClose
}: {
  visible: boolean;
  code: string;
  loading?: boolean;
  onStart: () => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  // Bottom sheets clear the phone navigation bar (edge-to-edge Android).
  const bottomInset = useSheetBottomInset(spacing[6]);
  return (
    <SheetModal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.modalBackdrop} onPress={onClose} />
        <View style={[styles.meetupSheet, { paddingBottom: bottomInset }]}>
          <View style={styles.resultHandle} />
          <View style={styles.meetupSheetHero}>
            <View style={styles.meetupSheetIcon}>
              <ShieldCheck color={colors.primary} size={24} />
            </View>
            <View style={styles.flex}>
              <AppText variant="titleSm" weight="extraBold">
                Meetup validation
              </AppText>
              <AppText variant="bodySmall" tone="muted">
                NoLSAF acts as your service representative once the first meetup is confirmed.
              </AppText>
            </View>
          </View>

          <View style={styles.meetupReasonBox}>
            <AppText variant="bodySmall" weight="extraBold" tone="primary">
              Why we insist on this
            </AppText>
            <AppText variant="caption" tone="muted">
              Validation tells NoLSAF that the paid package has started. Web or app confirmation updates the same booking record, while traveller and operator validation remain separate proof signals.
            </AppText>
          </View>

          <View style={styles.meetupCodeBox}>
            <AppText variant="caption" weight="bold" tone="soft" style={styles.infoLabel}>
              Validation code
            </AppText>
            <View style={styles.meetupCodeField}>
              <AppText variant="titleSm" weight="mono" tone={code ? "primary" : "muted"} numberOfLines={1}>
                {code || "Start meetup to generate code"}
              </AppText>
            </View>
          </View>

          <View style={styles.meetupSheetActions}>
            <AppButton title={code ? "Restart meetup" : "Start meetup"} variant="secondary" loading={loading} onPress={onStart} style={styles.flex} />
            <AppButton title="Confirm meetup" loading={loading} onPress={onConfirm} style={styles.flex} />
          </View>
        </View>
      </View>
    </SheetModal>
  );
}

function DocumentResultSheet({
  result,
  uploads,
  uploadingDocument,
  onUploadDocument,
  onClose
}: {
  result: DocumentResult | null;
  uploads: UploadedDocumentState;
  uploadingDocument: string | null;
  onUploadDocument: (slot: RequiredDocumentSlot) => void;
  onClose: () => void;
}) {
  // Bottom sheets clear the phone navigation bar (edge-to-edge Android).
  const bottomInset = useSheetBottomInset(spacing[6]);
  return (
    <SheetModal visible={Boolean(result)} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.modalBackdrop} onPress={onClose} />
        <View style={[styles.resultSheet, { paddingBottom: bottomInset }]}>
          <View style={styles.resultHandle} />
          <View style={styles.resultHeader}>
            <View style={styles.resultIcon}>
              <FileText color={colors.primary} size={20} />
            </View>
            <View style={styles.flex}>
              <AppText variant="titleSm" weight="extraBold">
                {result?.title || "Document"}
              </AppText>
              <AppText variant="caption" tone="muted">
                Document status and next steps.
              </AppText>
            </View>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.resultScroll}>
            {result?.type === "documents" ? (
              <DocumentsProof result={result} uploads={uploads} uploadingDocument={uploadingDocument} onUpload={onUploadDocument} />
            ) : (
              null
            )}
          </ScrollView>
          <AppButton title="Done" onPress={onClose} />
        </View>
      </View>
    </SheetModal>
  );
}

function DocumentsProof({
  result,
  uploads,
  uploadingDocument,
  onUpload
}: {
  result: Extract<DocumentResult, { type: "documents" }>;
  uploads: UploadedDocumentState;
  uploadingDocument: string | null;
  onUpload: (slot: RequiredDocumentSlot) => void;
}) {
  return (
    <View style={styles.documentsProof}>
      <View style={styles.documentsIntro}>
        <AppText variant="bodySmall" weight="bold">
          Send each required file to the operator.
        </AppText>
        <AppText variant="caption" tone="muted">
          Uploads are saved per document type, so passport, visa, and permits stay separated.
        </AppText>
      </View>
      <View style={styles.operatorDocumentsBox}>
        <View style={styles.documentTitleRow}>
          <View style={styles.documentUploadIcon}>
            <ShieldCheck color={colors.primary} size={18} />
          </View>
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="extraBold">
              Operator Issued Documents
            </AppText>
            <AppText variant="caption" tone="muted">
              Completed entry permits and returned files appear here.
            </AppText>
          </View>
        </View>
        {result.operatorDocuments.length ? (
          result.operatorDocuments.map((doc) => (
            <Pressable
              key={doc.id}
              accessibilityRole="button"
              onPress={() => Linking.openURL(doc.url).catch(() => Alert.alert("Document", "Could not open this document."))}
              style={({ pressed }) => [styles.operatorDocumentCard, pressed && styles.pressed]}
            >
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                  {doc.label}
                </AppText>
                <AppText variant="caption" tone="muted" numberOfLines={1}>
                  {doc.uploadedAt ? fmtDateTime(doc.uploadedAt) : "Ready from operator"}
                </AppText>
              </View>
              <View style={styles.liveChip}>
                <AppText variant="caption" weight="extraBold" tone="success">
                  {doc.status || "Ready"}
                </AppText>
              </View>
            </Pressable>
          ))
        ) : (
          <View style={styles.operatorDocumentEmpty}>
            <AppText variant="caption" tone="muted">
              No completed entry permit yet. Your operator can upload it after processing.
            </AppText>
          </View>
        )}
      </View>
      {result.documents.map((slot) => {
        const upload = uploads[slot.type];
        const busy = uploadingDocument === slot.type;
        const uploaded = upload?.status === "Uploaded";
        const failed = upload?.status === "Failed";
        return (
          <View key={slot.type} style={[styles.documentUploadCard, uploaded && styles.documentUploadDone, failed && styles.documentUploadFailed]}>
            <View style={styles.documentUploadTop}>
              <View style={[styles.documentUploadIcon, uploaded && styles.documentUploadIconDone]}>
                {uploaded ? <CheckCircle2 color={colors.success} size={18} /> : <FileText color={failed ? colors.danger : colors.primary} size={18} />}
              </View>
              <View style={styles.flex}>
                <View style={styles.documentTitleRow}>
                  <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>
                    {slot.label}
                  </AppText>
                  {slot.required ? (
                    <View style={styles.requiredPill}>
                      <AppText variant="caption" weight="extraBold" tone="primary">
                        Required
                      </AppText>
                    </View>
                  ) : null}
                </View>
                <AppText variant="caption" tone="muted" numberOfLines={2}>
                  {slot.description}
                </AppText>
                <View style={styles.fileTypePill}>
                  <AppText variant="caption" weight="extraBold" tone="soft">
                    {slot.acceptLabel || "PDF only"}
                  </AppText>
                </View>
              </View>
            </View>
            {upload?.name ? (
              <View style={styles.uploadedFileRow}>
                <AppText variant="caption" weight="bold" tone={uploaded ? "success" : failed ? "danger" : "soft"} numberOfLines={1}>
                  {upload.status}
                </AppText>
                <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>
                  {upload.name}
                </AppText>
              </View>
            ) : null}
            <AppButton
              title={uploaded ? "Replace file" : "Upload file"}
              variant={uploaded ? "secondary" : "primary"}
              loading={busy}
              onPress={() => onUpload(slot)}
              icon={<UploadCloud color={uploaded ? colors.primary : colors.white} size={16} />}
            />
          </View>
        );
      })}
      <View style={styles.resultRows}>
        {result.rows.map((row) => (
          <View key={row.label} style={styles.documentCodeRow}>
            <AppText variant="caption" weight="bold" tone="soft" style={styles.infoLabel}>
              {row.label}
            </AppText>
            <AppText variant="caption" weight="mono" numberOfLines={2}>
              {row.value}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

function MeetupSignatureBarcode({ seed }: { seed: string }) {
  const bars = Array.from({ length: 42 }).map((_, index) => {
    const code = seed.charCodeAt(index % Math.max(seed.length, 1)) || 41;
    return {
      width: 1 + ((code + index * 2) % 4),
      dark: (code + index) % 5 !== 0
    };
  });
  return (
    <View style={styles.signatureBarcodeFrame}>
      <View style={styles.signatureBarcode}>
        {bars.map((bar, index) => (
          <View
            key={`${index}-${bar.width}`}
            style={[
              styles.signatureBarcodeBar,
              {
                width: bar.width,
                opacity: bar.dark ? 1 : 0.2
              }
            ]}
          />
        ))}
      </View>
    </View>
  );
}

function CompletedExperience({ item, onRecommend }: { item: CustomerTourBookingDetail; onRecommend: () => void }) {
  const journey = buildRatingJourney(item);
  const ratingCount = journey.reduce((sum, point) => sum + point.count, 0) || Number(item.timelineRatingSummary?.totalRatings || 0);
  const ratingAverage = journey.length
    ? journey.reduce((sum, point) => sum + point.rating, 0) / journey.length
    : Number(item.timelineRatingSummary?.averageRating || 0);
  const completion = item.timelineCompletion || {};
  const totalEvents = Number(completion.totalEvents || 0);
  const ratedEvents = Number(completion.ratedEvents || 0);
  const meetupValidated = Boolean(
    item.pickupValidation?.validated ||
    item.pickupValidation?.validatedAt ||
    item.metadata?.pickupValidationOperator ||
    item.pickupTimeline?.validatedAt
  );
  const highest = journey.reduce<RatingJourneyPoint | null>((best, point) => (!best || point.rating > best.rating ? point : best), null);
  const lowest = journey.reduce<RatingJourneyPoint | null>((low, point) => (!low || point.rating < low.rating ? point : low), null);
  const topFeeling = highest?.ratingLabel || "Waiting";

  return (
    <View style={styles.completedExperience}>
      <View style={styles.ratingJourney}>
        <View style={styles.graphHeader}>
          <View style={styles.flex}>
            <AppText variant="caption" weight="bold" tone="primary" style={styles.infoLabel}>
              Rating journey
            </AppText>
            <AppText variant="bodySmall" tone="muted">
              Event ratings across the tour timetable.
            </AppText>
          </View>
        </View>

        <View style={styles.ratingSummaryGrid}>
          <RatingStat label="Rated" value={String(ratingCount)} />
          <RatingStat label="Average" value={ratingCount ? `${ratingAverage.toFixed(1)}/5` : "Waiting"} />
          <RatingStat label="Top feeling" value={topFeeling} />
          <RatingStat label="Team coverage" value={totalEvents ? `${ratedEvents}/${totalEvents}` : meetupValidated ? "Validated" : "Pending"} />
        </View>

        {journey.length ? (
          <>
            <RatingJourneyChart points={journey} />
            <View style={styles.ratingHighlights}>
              <View style={styles.highestBox}>
                <AppText variant="caption" weight="bold" tone="success" style={styles.infoLabel}>
                  Highest rated
                </AppText>
                <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>
                  {highest?.title || "Not available"}
                </AppText>
                <AppText variant="caption" tone="success">
                  {highest ? `${highest.rating.toFixed(1)}/5 - ${highest.ratingLabel}` : "No rating yet"}
                </AppText>
              </View>
              <View style={styles.lowestBox}>
                <AppText variant="caption" weight="bold" tone="warning" style={styles.infoLabel}>
                  Lowest rated
                </AppText>
                <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>
                  {lowest?.title || "Not available"}
                </AppText>
                <AppText variant="caption" tone="warning">
                  {lowest ? `${lowest.rating.toFixed(1)}/5 - ${lowest.ratingLabel}` : "No rating yet"}
                </AppText>
              </View>
            </View>
          </>
        ) : (
          <View style={styles.ratingEmpty}>
            <Star color={colors.softText} size={18} />
            <AppText variant="bodySmall" weight="extraBold">
              Ratings not synced yet
            </AppText>
            <AppText variant="caption" tone="muted">
              The journey appears after timeline events receive ratings.
            </AppText>
          </View>
        )}
      </View>

      <Pressable accessibilityRole="button" onPress={onRecommend} style={({ pressed }) => [styles.recommendTourCard, pressed && styles.pressed]}>
        <View style={styles.recommendTourIcon}>
          <Share2 color={colors.primary} size={18} />
        </View>
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="extraBold">
            Recommend This Tour
          </AppText>
          <AppText variant="caption" tone="muted">
            Share this completed experience with another traveller.
          </AppText>
        </View>
        <ChevronRight color={colors.primary} size={18} />
      </Pressable>
    </View>
  );
}

function RatingStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.ratingStat}>
      <AppText variant="caption" weight="bold" tone="soft" style={styles.infoLabel}>
        {label}
      </AppText>
      <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>
        {value}
      </AppText>
    </View>
  );
}

function RatingJourneyChart({ points }: { points: RatingJourneyPoint[] }) {
  const chartWidth = Math.max(336, points.length * 68 + 76);
  const chartHeight = 190;
  const padLeft = 34;
  const padRight = 38;
  const top = 20;
  const bottom = 42;
  const plotHeight = chartHeight - top - bottom;
  const plotWidth = chartWidth - padLeft - padRight;
  const step = points.length > 1 ? plotWidth / (points.length - 1) : 0;
  const xy = (point: RatingJourneyPoint, index: number) => {
    const x = points.length > 1 ? padLeft + index * step : chartWidth / 2;
    const y = top + (5 - point.rating) * (plotHeight / 4);
    return { x, y };
  };
  const coords = points.map(xy);
  const linePath = coords
    .map((pos, index) => {
      if (index === 0) return `M${pos.x.toFixed(1)} ${pos.y.toFixed(1)}`;
      const prev = coords[index - 1];
      const midX = (prev.x + pos.x) / 2;
      return `C${midX.toFixed(1)} ${prev.y.toFixed(1)} ${midX.toFixed(1)} ${pos.y.toFixed(1)} ${pos.x.toFixed(1)} ${pos.y.toFixed(1)}`;
    })
    .join(" ");
  const areaPath = coords.length
    ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)} ${(chartHeight - bottom).toFixed(1)} L${coords[0].x.toFixed(1)} ${(chartHeight - bottom).toFixed(1)} Z`
    : "";

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chartScroll}>
      <Svg width={chartWidth} height={chartHeight}>
        <Defs>
          <LinearGradient id="ratingFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.primary} stopOpacity="0.22" />
            <Stop offset="1" stopColor={colors.primary} stopOpacity="0.02" />
          </LinearGradient>
        </Defs>
        {[1, 2, 3, 4, 5].map((rating) => {
          const y = top + (5 - rating) * (plotHeight / 4);
          return (
            <Fragment key={`grid-${rating}`}>
              <SvgText x={8} y={y + 4} fill={colors.softText} fontSize="10" textAnchor="start">
                {rating}
              </SvgText>
              <Line
                x1={padLeft}
                x2={chartWidth - padRight}
                y1={y}
                y2={y}
                stroke="#dbe7e5"
                strokeWidth={1}
                strokeDasharray="5 7"
              />
            </Fragment>
          );
        })}
        {areaPath ? <Path d={areaPath} fill="url(#ratingFill)" /> : null}
        <Path d={linePath} stroke={colors.primary} strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((point, index) => {
          const pos = coords[index];
          return (
            <Fragment key={point.key}>
              <Circle cx={pos.x} cy={pos.y} r={7} fill={colors.white} stroke={colors.primary} strokeWidth={3} />
              <Circle cx={pos.x} cy={pos.y} r={3} fill={colors.primary} />
              {index === 0 || index === points.length - 1 ? (
                <SvgText x={pos.x} y={Math.max(12, pos.y - 12)} fill={colors.primary} fontSize="11" fontWeight="700" textAnchor="middle">
                  {point.rating.toFixed(1)}
                </SvgText>
              ) : null}
              <SvgText x={pos.x} y={chartHeight - 12} fill={colors.mutedText} fontSize="11" textAnchor="middle">
                {point.label}
              </SvgText>
            </Fragment>
          );
        })}
      </Svg>
    </ScrollView>
  );
}

function ChipGroup({ label, values, danger }: { label: string; values: string[]; danger?: boolean }) {
  return (
    <View style={styles.chipBlock}>
      <AppText variant="caption" weight="bold" tone="soft" style={styles.infoLabel}>
        {label}
      </AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRail}>
        {values.map((value) => (
          <View key={value} style={[styles.chip, danger && styles.chipExcluded]}>
            <AppText variant="caption" weight="bold" tone={danger ? "warning" : "primary"}>
              {value}
            </AppText>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function PackageFacts({
  meetingPoint,
  days,
  included,
  excluded
}: {
  meetingPoint: string;
  days: string[];
  included: string[];
  excluded: string[];
}) {
  return (
    <View style={styles.packageFacts}>
      <View style={styles.setupGrid}>
        <SetupBox label="Inclusions" tone="include" values={included.length ? included : ["Not specified"]} />
        <SetupBox label="Exclusions" tone="exclude" values={excluded.length ? excluded : ["Not specified"]} />
        <SetupBox label="Meeting points" tone="meet" values={[meetingPoint || "Not selected"]} Icon={MapPin} />
        <SetupBox label="Package days" tone="days" values={[days.length ? days.join(" / ") : "Not specified"]} Icon={CalendarDays} />
      </View>
    </View>
  );
}

function SetupBox({
  label,
  values,
  tone,
  Icon
}: {
  label: string;
  values: string[];
  tone: "include" | "exclude" | "meet" | "days";
  Icon?: typeof CalendarDays;
}) {
  const toneStyle =
    tone === "include" ? styles.setupInclude :
    tone === "exclude" ? styles.setupExclude :
    tone === "meet" ? styles.setupMeet :
    styles.setupDays;
  const marker = tone === "include" ? "+" : tone === "exclude" ? "-" : null;
  const markerTone = tone === "exclude" ? "warning" : "primary";
  return (
    <View style={[styles.setupBox, toneStyle]}>
      <AppText variant="caption" weight="bold" tone="soft" style={styles.infoLabel}>
        {label}
      </AppText>
      <View style={styles.setupValues}>
        {values.map((value, index) => (
          <View key={`${label}-${value}-${index}`} style={styles.setupLine}>
            {Icon ? <Icon color={tone === "days" ? "#4f46e5" : colors.primary} size={16} /> : null}
            {marker ? (
              <AppText variant="bodySmall" weight="extraBold" tone={markerTone}>
                {marker}
              </AppText>
            ) : null}
            <AppText variant="bodySmall" weight="medium" numberOfLines={2} style={styles.flex}>
              {value}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

function AuditFlow({ changes, issues }: { changes: any[]; issues: any[] }) {
  const entries = [
    ...changes.map((item) => ({ ...item, kind: "Change" })),
    ...issues.map((item) => ({ ...item, kind: "Issue" }))
  ].slice(-5).reverse();
  if (!entries.length) {
    return (
      <View style={styles.auditEmpty}>
        <AppText variant="caption" tone="muted">
          No change requests or issue reports yet.
        </AppText>
      </View>
    );
  }
  return (
    <View style={styles.auditList}>
      {entries.map((entry, index) => (
        <View key={`${entry.kind}-${entry.id || index}`} style={styles.auditItem}>
          <View style={styles.auditDot} />
          <View style={styles.flex}>
            <AppText variant="caption" weight="bold" tone="soft">
              {entry.kind} - {String(entry.status || "OPEN").toUpperCase()}
            </AppText>
            <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
              {entry.title || "Untitled request"}
            </AppText>
            <AppText variant="caption" tone="muted" numberOfLines={2}>
              {entry.message || "No details"}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing[4], paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing[3], padding: spacing[6] },
  stateWrap: { paddingTop: spacing[5] },
  header: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  hero: { gap: spacing[4], borderRadius: radius.lg, backgroundColor: colors.primaryDeep, padding: spacing[4], ...shadows.sheet },
  heroTop: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  heroIcon: {
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)"
  },
  heroSub: { color: "rgba(255,255,255,0.72)" },
  heroStats: { gap: spacing[2], paddingRight: spacing[1] },
  heroStat: {
    width: 164,
    minHeight: 72,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.09)",
    padding: spacing[3]
  },
  heroStatWide: { width: 224 },
  heroStatLabel: { color: "rgba(255,255,255,0.5)", textTransform: "uppercase", letterSpacing: 0.8 },
  statusStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[4]
  },
  statusIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: spacing[2] },
  infoTile: {
    width: "48%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  infoIcon: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.brand[50] },
  infoLabel: { textTransform: "uppercase", letterSpacing: 0.8 },
  section: {
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[4],
    ...shadows.card
  },
  sectionTitle: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  sectionIcon: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.brand[50] },
  actionGrid: { flexDirection: "row", gap: spacing[2] },
  meetupActionRow: {
    flexDirection: "row",
    gap: spacing[2],
    alignItems: "stretch"
  },
  meetupActionSlot: {
    flex: 1,
    minWidth: 0
  },
  meetupPulseSlot: {
    borderRadius: radius.md
  },
  meetupActionButton: {
    width: "100%",
    minHeight: 50,
    paddingHorizontal: spacing[2]
  },
  meetupRecordedCard: {
    gap: spacing[3],
    borderWidth: 1,
    borderColor: colors.brand[100],
    borderRadius: radius.md,
    backgroundColor: colors.white,
    padding: spacing[3],
    ...shadows.card
  },
  meetupRecordedTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2],
    minWidth: 0
  },
  meetupRecordedIcon: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    borderRadius: radius.full,
    backgroundColor: "#f0fdf4"
  },
  meetupSignatureRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
    borderWidth: 1,
    borderColor: colors.brand[100],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    padding: spacing[2],
    minWidth: 0
  },
  meetupSignatureMeta: {
    flex: 1,
    minWidth: 0
  },
  signatureBarcodeFrame: {
    width: 148,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.brand[100],
    borderRadius: radius.sm,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1]
  },
  signatureBarcode: {
    width: "100%",
    height: 34,
    flexDirection: "row",
    alignItems: "stretch",
    justifyContent: "center",
    gap: 2,
    overflow: "hidden"
  },
  signatureBarcodeBar: {
    height: "100%",
    borderRadius: 1,
    backgroundColor: colors.primary
  },
  meetupSheet: {
    gap: spacing[4],
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    backgroundColor: colors.white,
    padding: spacing[4],
    paddingBottom: spacing[6],
    ...shadows.sheet
  },
  meetupSheetHero: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0
  },
  meetupSheetIcon: {
    width: 50,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  meetupReasonBox: {
    gap: spacing[2],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: "#f7fffc",
    padding: spacing[3]
  },
  meetupCodeBox: {
    gap: spacing[2],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#f8fafc",
    padding: spacing[3]
  },
  meetupCodeField: {
    minHeight: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3]
  },
  meetupSheetActions: {
    flexDirection: "row",
    gap: spacing[2]
  },
  toolButton: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#f8fafc",
    padding: spacing[3]
  },
  toolDanger: { backgroundColor: "#fff7f7", borderColor: "#fecaca" },
  toolIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.white },
  toolIconDanger: { backgroundColor: "#fee2e2" },
  toolCue: {
    marginTop: spacing[1],
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[2],
    paddingVertical: 3
  },
  toolCueDanger: {
    backgroundColor: "#fee2e2"
  },
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end"
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(2,6,23,0.42)"
  },
  resultSheet: {
    gap: spacing[4],
    maxHeight: "92%",
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    backgroundColor: colors.white,
    padding: spacing[4],
    paddingBottom: spacing[6],
    ...shadows.sheet
  },
  resultHandle: {
    alignSelf: "center",
    width: 44,
    height: 5,
    borderRadius: radius.full,
    backgroundColor: colors.border
  },
  resultHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0
  },
  resultIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  resultScroll: {
    gap: spacing[3],
    paddingBottom: spacing[1]
  },
  resultRows: {
    gap: spacing[2]
  },
  resultRow: {
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#f8fafc",
    padding: spacing[3]
  },
  documentsProof: {
    gap: spacing[3]
  },
  documentsIntro: {
    gap: spacing[1],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    padding: spacing[3]
  },
  operatorDocumentsBox: {
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: "#f7fffc",
    padding: spacing[3]
  },
  operatorDocumentCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100],
    padding: spacing[3]
  },
  operatorDocumentEmpty: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  documentUploadCard: {
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#f8fafc",
    padding: spacing[3]
  },
  documentUploadDone: {
    borderColor: colors.brand[100],
    backgroundColor: "#f7fffc"
  },
  documentUploadFailed: {
    borderColor: "#fecaca",
    backgroundColor: "#fff7f7"
  },
  documentUploadTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[3],
    minWidth: 0
  },
  documentUploadIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  documentUploadIconDone: {
    backgroundColor: "#e9f7ef",
    borderColor: colors.brand[100]
  },
  documentTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    minWidth: 0
  },
  requiredPill: {
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[2],
    paddingVertical: 2
  },
  fileTypePill: {
    alignSelf: "flex-start",
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[2],
    paddingVertical: 2
  },
  uploadedFileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.full,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  documentCodeRow: {
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  liveChip: {
    borderRadius: radius.full,
    backgroundColor: "#e9f7ef",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  completedExperience: {
    gap: spacing[3]
  },
  ratingJourney: {
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: "#f8fbfa",
    padding: spacing[3]
  },
  graphHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
    minWidth: 0
  },
  ratingSummaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: spacing[2]
  },
  ratingStat: {
    width: "48%",
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  chartScroll: {
    paddingVertical: spacing[1],
    paddingRight: spacing[4]
  },
  ratingHighlights: {
    flexDirection: "row",
    gap: spacing[2],
    minWidth: 0
  },
  highestBox: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: "#e9f7ef",
    padding: spacing[3]
  },
  lowestBox: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: "#fff7ed",
    padding: spacing[3]
  },
  ratingEmpty: {
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[4]
  },
  recommendTourCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
    padding: spacing[3]
  },
  recommendTourIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  pressed: { transform: [{ scale: 0.99 }] },
  timelineCard: { gap: spacing[3], borderRadius: radius.md, backgroundColor: "#f8fafc", padding: spacing[3] },
  timelineHeader: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  timelineIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: colors.white },
  timelineLandingCard: {
    gap: spacing[2],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    padding: spacing[3],
    ...shadows.card
  },
  timelineLandingTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0
  },
  timelineSignalIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  timelineSignalIconActive: {
    backgroundColor: "#e9f7ef"
  },
  timelineStatePill: {
    maxWidth: 98,
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1]
  },
  timelineStatePillActive: {
    backgroundColor: "#e9f7ef"
  },
  timelineLandingNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  timelineLandingSteps: {
    gap: spacing[2],
    paddingRight: spacing[4]
  },
  timelineStep: {
    width: 190,
    minHeight: 76,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#f8fafc",
    padding: spacing[3]
  },
  timelineStepActive: {
    borderColor: colors.brand[100],
    backgroundColor: "#f7fffc"
  },
  timelineStepIcon: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  timelineStepIconActive: {
    borderColor: colors.brand[100],
    backgroundColor: "#e9f7ef"
  },
  timelineLinkCard: {
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: spacing[4]
  },
  timelineLinkTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0
  },
  timelineLinkIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    backgroundColor: colors.brand[50]
  },
  timelineLinkProgress: {
    gap: spacing[2],
    paddingTop: spacing[3],
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  timelineLinkCount: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[1]
  },
  timelineLinkTrack: {
    height: 5,
    borderRadius: radius.full,
    overflow: "hidden",
    backgroundColor: colors.brand[50]
  },
  timelineLinkFill: { height: "100%", borderRadius: radius.full, backgroundColor: colors.primary },
  timelineLinkActions: {
    flexDirection: "row",
    gap: spacing[2]
  },
  timelineSummaryCard: {
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: "#f7fffc",
    padding: spacing[3]
  },
  timelineSummaryTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0
  },
  validationCheckIcon: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  timelineProgressTrack: {
    height: 8,
    overflow: "hidden",
    borderRadius: radius.full,
    backgroundColor: "#dbe7e5"
  },
  timelineProgressFill: {
    height: "100%",
    borderRadius: radius.full,
    backgroundColor: colors.success
  },
  timelineSummaryStats: {
    flexDirection: "row",
    gap: spacing[2],
    minWidth: 0
  },
  timelineMetricsRail: {
    gap: spacing[2],
    paddingRight: spacing[4]
  },
  timelineSummaryStat: {
    width: 116,
    gap: spacing[1],
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[2]
  },
  timelineSummaryStatWide: {
    flex: 1.3,
    minWidth: 0,
    gap: spacing[1],
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[2]
  },
  linkExpiryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    paddingHorizontal: spacing[1]
  },
  chipBlock: { gap: spacing[2] },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  chipRail: {
    gap: spacing[2],
    paddingRight: spacing[4]
  },
  chip: { borderRadius: radius.full, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.brand[50], paddingHorizontal: spacing[3], paddingVertical: spacing[1] },
  chipExcluded: {
    borderColor: "#fed7aa",
    backgroundColor: "#fff7ed"
  },
  packageFacts: {
    gap: spacing[3]
  },
  setupGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: spacing[2]
  },
  setupBox: {
    width: "49%",
    minHeight: 102,
    gap: spacing[2],
    borderRadius: radius.md,
    padding: spacing[3]
  },
  setupInclude: {
    backgroundColor: "#f0fbf6"
  },
  setupExclude: {
    backgroundColor: "#fff7f7"
  },
  setupMeet: {
    backgroundColor: "#f0fbfc"
  },
  setupDays: {
    backgroundColor: "#f3f5ff"
  },
  setupValues: {
    gap: spacing[2]
  },
  setupLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    minWidth: 0
  },
  factSummaryGrid: {
    flexDirection: "row",
    gap: spacing[2],
    minWidth: 0
  },
  factSummaryRail: {
    gap: spacing[3],
    paddingRight: spacing[4]
  },
  factSummaryCard: {
    width: 260,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#f8fafc",
    padding: spacing[3]
  },
  form: { gap: spacing[3], borderRadius: radius.md, backgroundColor: "#f8fafc", padding: spacing[3] },
  textArea: { minHeight: 92, textAlignVertical: "top", paddingTop: spacing[3] },
  formFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  sendButton: { minHeight: 44, paddingVertical: spacing[2] },
  auditEmpty: { borderRadius: radius.md, backgroundColor: "#f8fafc", padding: spacing[3] },
  auditList: { gap: spacing[2] },
  auditItem: { flexDirection: "row", gap: spacing[2], borderRadius: radius.md, backgroundColor: "#f8fafc", padding: spacing[3] },
  auditDot: { width: 8, height: 8, borderRadius: radius.full, backgroundColor: colors.primary, marginTop: 7 },
  messageBox: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.brand[50], padding: spacing[3] },
  tdContent: { gap: spacing[3], paddingBottom: spacing[8] },
  tdTopBar: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  tdIconBtn: { width: 38, height: 38, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  tdHead: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  tdDateTile: { width: 46, height: 46, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  tdDateTileNow: { backgroundColor: colors.warningSurface },
  tdDateTileOn: { backgroundColor: colors.primary },
  tdDateTileDone: { backgroundColor: "#e9f7ef" },
  tdTileSmall: { fontSize: 9, lineHeight: 11, marginTop: -2 },
  tdSteps: { flexDirection: "row", gap: 4 },
  tdStepBar: { flex: 1, height: 4, borderRadius: radius.full, backgroundColor: colors.brand[100] },
  tdStepDone: { backgroundColor: colors.primary },
  tdStepNow: { backgroundColor: colors.warning },
  tdStepNames: { flexDirection: "row", marginTop: 4 },
  tdStepName: { flex: 1, textAlign: "center" },
  tdNext: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.white, padding: spacing[3], gap: 3 },
  tdNextTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  tdNextBtn: { marginTop: spacing[2], alignSelf: "flex-start" },
  tdNextBtnFull: { marginTop: spacing[2], alignSelf: "stretch" },
  tdNextActions: { flexDirection: "row", gap: spacing[2], marginTop: spacing[2] },
  tdCenter: { alignItems: "center", gap: 3 },
  tdCenterText: { textAlign: "center" },
  tdCode: { letterSpacing: 4, marginVertical: 2 },
  tdSlots: { gap: 6, marginTop: spacing[1] },
  tdSlot: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  tdSlotTime: { width: 72 },
  tdProof: { flexDirection: "row", alignItems: "center", gap: spacing[3], marginTop: spacing[2], borderRadius: radius.md, backgroundColor: "#f8fafc", padding: spacing[2] },
  tdDocs: { flexDirection: "row", gap: spacing[2] },
  tdDoc: { flex: 1, alignItems: "center", gap: 3, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingVertical: spacing[2] },
  tdRows: { gap: spacing[2] },
  tdRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing[3], paddingVertical: spacing[2], minHeight: 44 },
  tdChevronOpen: { transform: [{ rotate: "90deg" }] },
  tdPanel: { gap: spacing[2] },
  tdHelpChips: { flexDirection: "row", gap: spacing[2] },
  tdHelpChip: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingVertical: spacing[2] },
  tdHelpChipOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  tdHelpChipDanger: { borderColor: colors.danger, backgroundColor: "#fef2f2" }
});
