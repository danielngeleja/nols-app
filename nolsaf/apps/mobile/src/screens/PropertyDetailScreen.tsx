import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import {
  ArrowLeft,
  Beer,
  Bookmark,
  BadgeCheck,
  Bath,
  BedDouble,
  Building2,
  CalendarDays,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cigarette,
  Clock3,
  ConciergeBell,
  Coffee,
  CreditCard,
  Dumbbell,
  DoorClosed,
  ExternalLink,
  FireExtinguisher,
  Fuel,
  Gamepad2,
  Images,
  Bus,
  TrainFront,
  Landmark,
  Layers,
  LucideIcon,
  MapPin,
  Navigation,
  PawPrint,
  Plane,
  QrCode,
  Route,
  ShoppingBag,
  ShieldCheck,
  Star,
  Stethoscope,
  Tags,
  Thermometer,
  Utensils,
  UtensilsCrossed,
  Users,
  WashingMachine,
  Waves,
  Wallet,
  Wind,
  XCircle
} from "lucide-react-native";
import { Fragment, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  ActivityIndicator,
  FlatList,
  Image,
  ImageSourcePropType,
  Linking,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, Line, LinearGradient, Rect, Stop } from "react-native-svg";

import { useAuth } from "../auth";
import { LongStayPropertyContent } from "../components/LongStayPropertyContent";
import { LongStayEnquiryActions } from "../components/LongStayEnquiryActions";
import { PropertyDescriptionBlock } from "../components/PropertyDescriptionBlock";
import { stayDateWindow } from "../properties/longStayDates";
import {
  RoomAmenities,
  AppButton,
  AppCard,
  AppStack,
  AppText,
  BottomActionBar,
  CalendarRangeSheet,
  LocationMapCard,
  ReviewSheet,
  StayPrice,
  StateView
} from "../components";
import airtelLogo from "../../assets/payments/airtel.png";
import halopesaLogo from "../../assets/payments/halopesa.png";
import mixxLogo from "../../assets/payments/mixx.png";
import mpesaLogo from "../../assets/payments/mpesa.png";
import visaLogo from "../../assets/payments/visa.png";
import { useReducedMotion } from "../lib/useReducedMotion";
import { RootStackParamList } from "../navigation/types";
import {
  createPropertyReview,
  extractPropertyVerificationToken,
  fetchAvailabilityRange,
  fetchPropertyDetail,
  fetchPropertyReviews,
  countSeparateUnits,
  getStayBookingMode,
  getStayBookingStyle,
  normalizeRoom,
  NormalizedRoom,
  parsePropertyServices,
  PropertyReview,
  PropertyReviewsResponse,
  PublicPropertyDetail,
  RoomSpec,
  useSavedProperties
} from "../properties";
import { extractNrmsMenuToken, fetchNrmsActiveRoomOrdering, NrmsActiveRoomOrdering } from "../nrms";
import { fetchSystemCommission } from "../bookings/checkoutApi";
import { getPropertyCommission, priceWithCommission } from "../bookings/priceUtils";
import { colors, lineHeight, radius, shadows, spacing } from "../theme";
import { PhotoTour } from "../components/PhotoTour";

type Props = NativeStackScreenProps<RootStackParamList, "PropertyDetail">;

const HERO_ROTATE_MS = 4500;
const HERO_RESUME_MS = 6000;

function labelize(value: string): string {
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

/** Turns a "10:00 - 15:00" window into "10:00 to 15:00" (no dashes). */
function cleanTime(s: string): string {
  return s.replace(/\s*[-–—]\s*/g, " to ").trim();
}

const REVIEW_CATEGORIES: Array<{ key: string; label: string }> = [
  { key: "customerCare", label: "Customer care" },
  { key: "security", label: "Security" },
  { key: "reality", label: "Reality" },
  { key: "comfort", label: "Comfort" }
];

function facilityIcon(type: string): { Icon: LucideIcon; color: string; bg: string } {
  const t = (type || "").toLowerCase();
  if (t.includes("hospital") || t.includes("clinic") || t.includes("pharmac") || t.includes("health")) {
    return { Icon: Stethoscope, color: "#dc2626", bg: "#fee2e2" };
  }
  if (t.includes("petrol") || t.includes("fuel") || t.includes("gas")) {
    return { Icon: Fuel, color: "#b45309", bg: "#fff8e6" };
  }
  if (t.includes("airport")) return { Icon: Plane, color: "#1d4ed8", bg: "#eaf2ff" };
  if (t.includes("train") || t.includes("rail") || t.includes("sgr")) return { Icon: TrainFront, color: "#0f766e", bg: "#e6f6f4" };
  if (t.includes("bus") || t.includes("station")) return { Icon: Bus, color: "#b45309", bg: "#fff8e6" };
  if (t.includes("road")) return { Icon: Route, color: colors.mutedText, bg: "#f1f5f9" };
  if (t.includes("police")) return { Icon: ShieldCheck, color: "#4f46e5", bg: "#eef2ff" };
  if (t.includes("center") || t.includes("centre") || t.includes("conference")) {
    return { Icon: Building2, color: colors.primary, bg: colors.brand[50] };
  }
  return { Icon: MapPin, color: colors.primary, bg: colors.brand[50] };
}

function ratingLabel(avg: number): string {
  if (avg >= 4.5) return "Excellent";
  if (avg >= 4) return "Very good";
  if (avg >= 3.5) return "Good";
  if (avg >= 3) return "Pleasant";
  if (avg > 0) return "Fair";
  return "Not rated yet";
}

/** Mastercard mark drawn with SVG so no extra asset is needed. */
function MastercardLogo() {
  return (
    <Svg width={36} height={22} viewBox="0 0 36 22">
      <Circle cx="14" cy="11" r="9" fill="#EB001B" />
      <Circle cx="22" cy="11" r="9" fill="#F79E1B" fillOpacity={0.9} />
    </Svg>
  );
}

type PaymentRow = { label: string; logos: ImageSourcePropType[]; icon: ReactNode | null };

/** One row per payment method, with brand logos. Cash is intentionally excluded. */
function buildPaymentRows(modes: string[]): PaymentRow[] {
  return modes
    .filter((m) => !m.toLowerCase().includes("cash"))
    .map((m) => {
      const lower = m.toLowerCase();
      if (lower.includes("mobile") || lower.includes("money")) {
        return { label: "Mobile money", logos: [mpesaLogo, mixxLogo, airtelLogo, halopesaLogo], icon: null };
      }
      if (lower.includes("card") || lower.includes("visa") || lower.includes("master")) {
        return { label: "Card", logos: [visaLogo], icon: <MastercardLogo /> };
      }
      if (lower.includes("bank")) {
        return { label: "Bank transfer", logos: [], icon: <Landmark color="#1d4ed8" size={20} /> };
      }
      return { label: labelize(m), logos: [], icon: <Wallet color={colors.primary} size={20} /> };
    });
}

function formatPretty(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00`);
  return isNaN(d.getTime()) ? ymd : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatVerificationDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function firstText(record: Record<string, unknown> | null | undefined, keys: string[]): string {
  if (!record) return "";
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    const nested = asRecord(value);
    const nestedName = nested ? firstText(nested, ["name", "fullName", "email", "label", "value"]) : "";
    if (nestedName) return nestedName;
  }
  return "";
}

function firstRecord(record: Record<string, unknown> | null | undefined, keys: string[]): Record<string, unknown> | null {
  if (!record) return null;
  for (const key of keys) {
    const value = asRecord(record[key]);
    if (value) return value;
  }
  return null;
}

function textList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 8);
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/\r?\n|,/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 8);
  }
  return [];
}

function firstTextList(record: Record<string, unknown>, keys: string[]): string[] {
  for (const key of keys) {
    const list = textList(record[key]);
    if (list.length) return list;
  }
  return [];
}

function normalizeVerificationRecord(detail: PublicPropertyDetail): PublicPropertyDetail["physicalVerification"] {
  const servicesObj = asRecord(detail.services);
  const detailObj = asRecord(detail);
  const raw =
    asRecord(detail.physicalVerification) ||
    firstRecord(servicesObj, ["physicalVerification", "physical_verification", "propertyVerification", "property_verification", "nolsafVerification", "nolsaf_verification", "trustCheck", "trust_check", "verification"]) ||
    firstRecord(detailObj, ["physicalVerification", "physical_verification", "propertyVerification", "property_verification", "nolsafVerification", "nolsaf_verification", "trustCheck", "trust_check", "verification"]);

  if (!raw) {
    return String(detail.status || "").toUpperCase() === "APPROVED"
      ? {
          status: "VERIFIED",
          verifiedAt: null,
          verifiedBy: null,
          verifiedByRole: null,
          method: "Site visit and listing review",
          note: "This stay has passed NoLSAF listing review and is available for booking.",
          checklist: []
        }
      : undefined;
  }
  const source = raw;

  const status = firstText(source, ["status", "verificationStatus", "verification_status", "trustStatus", "trust_status"]);
  const normalizedStatus = status.toUpperCase();
  if (normalizedStatus && normalizedStatus !== "VERIFIED" && normalizedStatus !== "PENDING") return undefined;
  const checklist = firstTextList(source, ["checklist", "checkedItems", "checked_items", "items"]);

  return {
    status: normalizedStatus === "PENDING" ? "PENDING" : "VERIFIED",
    verifiedAt:
      firstText(source, ["verifiedAt", "verifiedOn", "verified_at", "verified_on", "inspectionDate", "inspection_date", "inspectedAt", "inspected_at", "reviewedAt", "reviewed_at", "approvedAt", "approved_at"]) || null,
    verifiedBy:
      firstText(source, ["verifiedBy", "verified_by", "verifiedByName", "verified_by_name", "inspectedBy", "inspected_by", "inspector", "inspectorName", "inspector_name", "reviewedBy", "reviewed_by", "approvedBy", "approved_by", "approvedByName", "approved_by_name", "approvedByUser", "approved_by_user", "approvedByAdmin", "approved_by_admin", "admin", "verifier", "verifierName"]) || null,
    verifiedByRole: firstText(source, ["verifiedByRole", "verified_by_role", "role", "inspectorRole", "inspector_role", "approvedByRole", "approved_by_role", "adminRole", "admin_role"]) || null,
    method: firstText(source, ["method", "inspectionMethod", "inspection_method", "verificationMethod", "verification_method"]),
    note: firstText(source, ["note", "summary", "description", "message", "verificationNote", "verification_note"]) || null,
    checklist,
    verificationUrl: firstText(source, ["verificationUrl", "verification_url", "certificateUrl", "certificate_url", "publicUrl", "public_url"]) || null,
    qrCodeDataUrl: firstText(source, ["qrCodeDataUrl", "qrCodeUrl", "qr_code_data_url", "qr_code_url", "qr"]) || null
  };
}

function PhysicalVerificationCard({
  record,
  onOpenCertificate,
  compact = false
}: {
  record?: PublicPropertyDetail["physicalVerification"];
  onOpenCertificate: (verificationUrl: string) => void;
  compact?: boolean;
}) {
  const [checksExpanded, setChecksExpanded] = useState(false);
  const [certificateVisible, setCertificateVisible] = useState(false);
  const verifiedBy = record?.verifiedBy?.trim();
  const verifiedAt = formatVerificationDate(record?.verifiedAt);
  if (!record) return null;
  const checklist = record?.checklist?.length
    ? record.checklist
    : ["Location confirmed on-site", "Property photos reviewed", "Rooms and amenities checked", "Host details matched"];

  return (
    <View style={styles.trustCard}>
      <View style={[styles.trustHero, compact && styles.trustHeroCompact]}>
        {!compact ? (
          <View style={styles.trustIcon}>
            <ShieldCheck color={colors.primary} size={20} />
          </View>
        ) : null}
        <AppText variant="caption" weight="bold" tone="primary" style={styles.trustEyebrow}>
          NoLSAF trust check
        </AppText>
        <AppText variant="titleSm" weight="bold" style={styles.trustTitle}>
          Physical verification
        </AppText>
        <View style={styles.trustSteps}>
          {["Reviewed", "Verified", "Approved"].map((label, index) => (
            <View key={label} style={styles.trustStepWrap}>
              <View style={styles.trustStep}>
                <CheckCircle2 color={colors.primary} size={13} />
                <AppText variant="caption" weight="bold" tone="primary">
                  {label}
                </AppText>
              </View>
              {index < 2 ? <View style={styles.trustStepLine} /> : null}
            </View>
          ))}
        </View>
      </View>

      <VerificationCertificateButton record={record} compact={compact} onPress={() => setCertificateVisible(true)} />

      <View style={[styles.trustChecklist, compact && styles.trustChecklistCompact]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={checksExpanded ? "Hide NoLSAF checks" : "Show NoLSAF checks"}
          onPress={() => setChecksExpanded((value) => !value)}
          style={styles.trustChecklistToggle}
        >
          <AppText variant="body" weight="bold" style={styles.flex}>
            What NoLSAF checked
          </AppText>
          <View style={styles.trustChecklistChevron}>
            {checksExpanded ? <ChevronUp color={colors.ink} size={20} /> : <ChevronDown color={colors.ink} size={20} />}
          </View>
        </Pressable>

        {checksExpanded ? (
          <>
            <View style={styles.trustChecklistGrid}>
              {checklist.map((item) => (
                <View key={item} style={styles.trustChecklistItem}>
                  <CheckCircle2 color={colors.primary} size={17} />
                  <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                    {item}
                  </AppText>
                </View>
              ))}
            </View>

            <View style={styles.trustFooter}>
              <CheckCircle2 color={colors.primary} size={17} />
              <AppText variant="caption" tone="muted" style={styles.flex}>
                Verification details are maintained by NoLSAF and refreshed when a property is inspected again.
              </AppText>
            </View>
          </>
        ) : null}
      </View>

      <VerificationCertificateModal
        visible={certificateVisible}
        record={record}
        verifiedBy={verifiedBy}
        verifiedAt={verifiedAt}
        onClose={() => setCertificateVisible(false)}
        onOpenCertificate={onOpenCertificate}
      />
    </View>
  );
}

/**
 * One row, two states. A checked-in guest gets their own room's ordering token;
 * everyone else gets the read-only preview, matching the web listing page. If
 * neither exists the property has no public menu and nothing renders.
 */
function NrmsMenuCard({
  menuToken,
  ordering,
  onOpen
}: {
  menuToken: string | null;
  ordering: NrmsActiveRoomOrdering | null;
  onOpen: (token: string) => void;
}) {
  const token = ordering?.token || menuToken;
  if (!token) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={ordering ? "Order to your room" : "View live restaurant and bar menu"}
      onPress={() => onOpen(token)}
      style={styles.certificateButton}
    >
      <View style={styles.certificateButtonIcon}>
        <UtensilsCrossed color={colors.primary} size={20} />
      </View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold">
          {ordering ? "Order to your room" : "View live restaurant and bar menu"}
        </AppText>
        <AppText variant="caption" tone="muted">
          {ordering
            ? `Charge to ${ordering.roomLabel} or pay at the counter.`
            : "See today's dishes, drinks and prices."}
        </AppText>
      </View>
      <ChevronRight color={colors.primary} size={18} />
    </Pressable>
  );
}

function VerificationCertificateButton({
  record,
  onPress,
  compact = false
}: {
  record: NonNullable<PublicPropertyDetail["physicalVerification"]>;
  onPress: () => void;
  compact?: boolean;
}) {
  if (!record.verificationUrl && !record.qrCodeDataUrl) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="View property verification certificate"
      onPress={onPress}
      style={[styles.certificateButton, compact && styles.certificateButtonCompact]}
    >
      <View style={[styles.certificateButtonIcon, compact && styles.certificateButtonIconCompact]}>
        <QrCode color={colors.primary} size={20} />
      </View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold">
          View verification certificate
        </AppText>
        <AppText variant="caption" tone="muted">
          Scan or open the public NoLSAF certificate.
        </AppText>
      </View>
      <ExternalLink color={colors.primary} size={18} />
    </Pressable>
  );
}

function VerificationCertificateModal({
  visible,
  record,
  verifiedBy,
  verifiedAt,
  onClose,
  onOpenCertificate
}: {
  visible: boolean;
  record: NonNullable<PublicPropertyDetail["physicalVerification"]>;
  verifiedBy?: string;
  verifiedAt: string;
  onClose: () => void;
  onOpenCertificate: (verificationUrl: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const sheetMaxHeight = Math.max(0, height - insets.top - insets.bottom - spacing[2]);
  const qrSize = Math.min(210, Math.max(150, width - spacing[10]));

  const openCertificate = () => {
    if (!record.verificationUrl) return;
    onClose();
    onOpenCertificate(record.verificationUrl);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.modalBackdrop, { paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={[styles.certificateSheet, { maxHeight: sheetMaxHeight, paddingBottom: Math.max(insets.bottom + spacing[4], spacing[5]) }]}>
          <View style={styles.certificateSheetHeader}>
            <View style={styles.certificateTitleRow}>
              <View style={styles.certificateSheetIcon}>
                <ShieldCheck color={colors.primary} size={20} />
              </View>
              <View style={styles.flex}>
                <AppText variant="titleSm" weight="bold">
                  Verification certificate
                </AppText>
                <AppText variant="caption" tone="muted">
                  Public NoLSAF property check
                </AppText>
              </View>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close certificate" onPress={onClose} style={styles.modalCloseButton}>
              <XCircle color={colors.ink} size={22} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={styles.certificateContent}
          >
            {record.qrCodeDataUrl ? (
              <View style={[styles.qrFrame, { width: qrSize, height: qrSize }]}>
                <Image source={{ uri: record.qrCodeDataUrl }} style={styles.qrImage} resizeMode="contain" />
              </View>
            ) : null}

            <View style={styles.certificateFacts}>
              <VerificationInfo label="Status" value={record.status === "PENDING" ? "Review pending" : "Verified"} wide />
              {verifiedAt ? <VerificationInfo label="Verified on" value={verifiedAt} /> : null}
              {verifiedBy ? <VerificationInfo label="Verified by" value={verifiedBy} /> : null}
            </View>

            <AppText variant="caption" tone="muted" style={styles.certificateNote}>
              Scan this code to check this stay's NoLSAF certificate anytime. You do not need to sign in.
            </AppText>

            {record.verificationUrl ? (
              <AppButton title="Open certificate" icon={<ExternalLink color={colors.white} size={18} />} onPress={openCertificate} />
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function VerificationInfo({
  label,
  value,
  wide
}: {
  label: string;
  value: string;
  wide?: boolean;
}) {
  return (
    <View style={[styles.trustInfoTile, wide && styles.trustInfoTileWide]}>
      <View style={styles.trustInfoLabel}>
        <ShieldCheck color={colors.primary} size={14} />
        <AppText variant="caption" weight="bold" tone="muted" style={styles.trustInfoLabelText}>
          {label}
        </AppText>
      </View>
      <AppText variant="bodySmall" weight="bold">
        {value}
      </AppText>
    </View>
  );
}

function ServiceTile({ item, scroll }: { item: string; scroll?: boolean }) {
  const { Icon, color } = serviceIcon(item);

  return (
    <View style={[styles.includedTile, scroll && styles.includedTileScroll]}>
      <Icon color={color} size={16} />
      <AppText variant="caption" weight="bold" numberOfLines={1} style={styles.flex}>
        {labelize(item)}
      </AppText>
    </View>
  );
}

function serviceIcon(label: string): { Icon: LucideIcon; color: string } {
  const n = label.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (n.includes("restaurant")) return { Icon: Utensils, color: "#e11d48" };
  if (n.includes("bar")) return { Icon: Beer, color: "#7c3aed" };
  if (n.includes("pool") || n.includes("swim")) return { Icon: Waves, color: "#0891b2" };
  if (n.includes("sauna")) return { Icon: Thermometer, color: "#ea580c" };
  if (n.includes("laundry") || n.includes("washing") || n.includes("washer")) return { Icon: WashingMachine, color: "#4f46e5" };
  if (n.includes("roomservice")) return { Icon: ConciergeBell, color: "#047857" };
  if (n.includes("security")) return { Icon: ShieldCheck, color: "#0f766e" };
  if (n.includes("firstaid") || n.includes("clinic") || n.includes("medical")) return { Icon: Stethoscope, color: "#dc2626" };
  if (n.includes("fireextinguisher") || n.includes("fire")) return { Icon: FireExtinguisher, color: "#dc2626" };
  if (n.includes("onsiteshop") || n.includes("shop")) return { Icon: ShoppingBag, color: "#9333ea" };
  if (n.includes("sport") || n.includes("game")) return { Icon: Gamepad2, color: "#4f46e5" };
  if (n.includes("gym") || n.includes("fitness")) return { Icon: Dumbbell, color: "#334155" };
  if (n.includes("parking") || n.includes("garage")) return { Icon: Car, color: colors.primary };
  if (n.includes("breakfast") || n.includes("coffee")) return { Icon: Coffee, color: colors.warning };
  if (n.includes("wifi") || n.includes("internet")) return { Icon: Tags, color: colors.primary };
  if (n.includes("airconditioning") || n.includes("aircondition") || n.includes("aircon")) return { Icon: Wind, color: "#2563eb" };
  return { Icon: CheckCircle2, color: colors.primary };
}

function StayOffersCard({ included, available }: { included: string[]; available: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const safety = available.filter((item) => /security|guard|first aid|fire|extinguisher|smoke|alarm|cctv|emergency|safe\b/i.test(item));
  const extras = available.filter((item) => !safety.includes(item));
  if (!included.length && !available.length) return null;
  const shownExtras = expanded ? extras : extras.slice(0, 6);
  const shortIncluded = included.map((item) => item.replace(/\b(free|included|inclusive|complimentary)\b/gi, "").replace(/\s+/g, " ").trim() || item);

  return (
    <AppCard>
      <AppStack gap={3}>
        <AppText variant="body" weight="bold">What this place offers</AppText>
        {included.length > 0 ? <View style={styles.offerGroup}>
          <AppText variant="caption" weight="bold" tone="success">In your price</AppText>
          <View style={styles.includedGrid}>{shortIncluded.map((item, index) => <ServiceTile key={`${item}-${index}`} item={item} />)}</View>
        </View> : null}
        {extras.length > 0 ? <View style={styles.offerGroup}>
          <AppText variant="caption" weight="bold" tone="muted">Also on site · may cost extra</AppText>
          <View style={styles.includedGrid}>{shownExtras.map((item) => <ServiceTile key={item} item={item} />)}</View>
          {extras.length > 6 ? <Pressable accessibilityRole="button" onPress={() => setExpanded((value) => !value)}>
            <AppText variant="caption" weight="bold" tone="primary">{expanded ? "Show less" : `Show ${extras.length - 6} more`}</AppText>
          </Pressable> : null}
        </View> : null}
        {safety.length > 0 ? <View style={styles.offerGroup}>
          <AppText variant="caption" weight="bold" tone="muted">Safety</AppText>
          <View style={styles.includedGrid}>{safety.map((item) => <ServiceTile key={item} item={item} />)}</View>
        </View> : null}
      </AppStack>
    </AppCard>
  );
}

export function PropertyDetailScreen({ navigation, route }: Props) {
  const { width, height, fontScale } = useWindowDimensions();
  const compactLandscape = width > height && height < 600;
  const { token } = useAuth();
  const { savedIds, toggleSave } = useSavedProperties(token);
  const { id, slug, startBooking } = route.params;
  const bookingPromptShown = useRef(false);
  const [detail, setDetail] = useState<PublicPropertyDetail | null>(null);
  const [commission, setCommission] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [availRooms, setAvailRooms] = useState<number | null | undefined>(undefined);
  const [availLoading, setAvailLoading] = useState(false);
  const [reviews, setReviews] = useState<PropertyReviewsResponse | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewSheetVisible, setReviewSheetVisible] = useState(false);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const goToBooking = useCallback(
    (roomCode: string | null) => {
      if (!token) {
        navigation.navigate("Login");
        return;
      }
      navigation.navigate("BookingReview", {
        propertyId: id,
        propertySlug: detail?.slug || slug,
        propertyTitle: detail?.title,
        roomCode: roomCode ?? null,
        checkIn: checkIn || null,
        checkOut: checkOut || null
      });
    },
    [token, navigation, id, detail?.title, checkIn, checkOut]
  );

  // Ordering entitlement is resolved from the signed-in guest's own reservation on every
  // visit and never stored. The server only returns a token while that stay is CHECKED_IN,
  // so checkout removes ordering on its own and the preview stays available to everyone.
  const [roomOrdering, setRoomOrdering] = useState<NrmsActiveRoomOrdering | null>(null);
  useFocusEffect(
    useCallback(() => {
      // Clear the previous entitlement immediately. A retained navigation
      // screen must never show room ordering while a fresh checkout-sensitive
      // lookup is still in flight.
      setRoomOrdering(null);
      if (!token) return undefined;
      let cancelled = false;
      fetchNrmsActiveRoomOrdering(token, id).then((stay) => {
        if (!cancelled) setRoomOrdering(stay);
      });
      return () => {
        cancelled = true;
      };
    }, [token, id])
  );

  const menuToken = useMemo(() => extractNrmsMenuToken(detail?.nrmsMenuUrl), [detail?.nrmsMenuUrl]);

  // The certificate is rendered natively so it works without the web app being reachable.
  // Only if the link somehow carries no token do we hand off to the browser.
  const openCertificate = useCallback(
    (verificationUrl: string) => {
      const certificateToken = extractPropertyVerificationToken(verificationUrl);
      if (certificateToken) {
        navigation.navigate("PropertyVerification", { token: certificateToken });
        return;
      }
      Linking.openURL(verificationUrl).catch(() => {
        Alert.alert("NoLSAF verification", "Could not open this certificate right now.");
      });
    },
    [navigation]
  );

  const loadReviews = useCallback(() => {
    setReviewsLoading(true);
    fetchPropertyReviews(id)
      .then((data) => setReviews(data))
      .catch(() => setReviews(null))
      .finally(() => setReviewsLoading(false));
  }, [id]);

  async function submitReview(rating: number, title: string, comment: string, categoryRatings: Record<string, number>) {
    if (!token) {
      setReviewSheetVisible(false);
      navigation.navigate("Login");
      return;
    }
    const cats = Object.fromEntries(Object.entries(categoryRatings).filter(([, v]) => v > 0));
    setReviewSubmitting(true);
    setReviewError(null);
    try {
      await createPropertyReview(token, {
        propertyId: id,
        rating,
        title: title || undefined,
        comment: comment || undefined,
        categoryRatings: Object.keys(cats).length ? cats : undefined
      });
      setReviewSheetVisible(false);
      loadReviews();
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : "Could not submit your review.");
    } finally {
      setReviewSubmitting(false);
    }
  }

  async function applyDates(ci: string, co: string) {
    setCheckIn(ci);
    setCheckOut(co);
    setCalendarVisible(false);
    setAvailLoading(true);
    setAvailRooms(undefined);
    try {
      const res = await fetchAvailabilityRange(id, ci, co);
      setAvailRooms(res.items[0]?.roomsAvailable ?? null);
    } catch {
      setAvailRooms(null);
    } finally {
      setAvailLoading(false);
    }
  }

  function nightsBetween(ci: string, co: string): number {
    const a = new Date(`${ci}T00:00:00`).getTime();
    const b = new Date(`${co}T00:00:00`).getTime();
    return Math.max(1, Math.round((b - a) / (24 * 60 * 60 * 1000)));
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, sysCommission] = await Promise.all([fetchPropertyDetail(slug || id), fetchSystemCommission()]);
      setDetail(data);
      setCommission(getPropertyCommission(data.services, sysCommission));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load this stay.");
    } finally {
      setLoading(false);
    }
  }, [id, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!startBooking || !detail || detail.rentalMode === "LONG_STAY" || bookingPromptShown.current) return;
    bookingPromptShown.current = true;
    setCalendarVisible(true);
  }, [detail, startBooking]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
        <AppText variant="bodySmall" tone="muted">
          Loading stay...
        </AppText>
      </View>
    );
  }

  if (error || !detail) {
    return (
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <FloatingBack onPress={() => navigation.goBack()} top={0} />
        <View style={styles.center}>
          <StateView title="Could not load stay" message={error ?? "Unknown error"} actionLabel="Try again" onAction={load} />
        </View>
      </SafeAreaView>
    );
  }

  const location = [
    detail.locationPrecision === "EXACT" ? detail.street : null,
    detail.ward,
    detail.district,
    detail.regionName,
    detail.country
  ].filter(Boolean).join(", ");
  const parsed = parsePropertyServices(detail.services);
  // Closest first; "near airport" style labels already shown as a named place are not repeated.
  const nearbyFacilities = [...parsed.nearbyFacilities].sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  const nearKey = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const nearbyExtras = Array.from(new Set(parsed.nearby.map(labelize))).filter(
    (label) => !nearbyFacilities.some((f) => [f.type, f.name].some((v) => v && nearKey(v).includes(nearKey(label))))
  );
  const verificationRecord = normalizeVerificationRecord(detail);
  const houseRules = parsed.houseRules;
  const amenities = parsed.amenities;
  const includedServices = parsed.included;
  const includedKeys = new Set(includedServices.map((item) => item.trim().toLowerCase()));
  const otherServices = amenities.filter((item) => !includedKeys.has(item.trim().toLowerCase()));
  const reviewAvg = reviews?.stats.averageRating ?? 0;
  const reviewCount = reviews?.stats.totalReviews ?? 0;
  const catAvgs = reviews?.stats.categoryAverages ?? null;
  const rooms = detail.roomsSpec || [];
  // Three booking styles, matching web: by the room, the entire place, or separate units.
  const bookingStyle = getStayBookingStyle(detail);
  const entireUnit = bookingStyle === "ENTIRE";
  const unitsListing = bookingStyle === "UNITS";
  const totalUnits = unitsListing ? countSeparateUnits(detail) : 0;
  const normalizedRooms = rooms.map((room, index) => normalizeRoom(room, index, detail.currency, detail.basePrice));
  const selectedWholeUnit = entireUnit ? normalizedRooms.find((room) => room.bookingMode === "ENTIRE_UNIT") || normalizedRooms[0] : null;
  const grossBasePrice = detail.basePrice != null ? priceWithCommission(Number(detail.basePrice), commission) : null;

  if (detail.rentalMode === "LONG_STAY") {
    const terms = detail.longStay;
    const availableFrom = terms?.availableFrom;
    const window = availableFrom ? stayDateWindow(availableFrom) : null;
    const property = detail.slug || slug;
    return (
      <SafeAreaView style={styles.root} edges={["top", "left", "right", "bottom"]}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
          <HeroGallery
            images={detail.images}
            roomsSpec={detail.roomsSpec}
            homePhotoAreas={detail.photoAreas ?? null}
            title={detail.title}
            location={location}
            onBack={() => navigation.goBack()}
          />
          <View style={[styles.body, compactLandscape && styles.bodyCompact]}>
            <LongStayPropertyContent
              property={detail}
              room={normalizedRooms.find((room) => room.bookingMode === "ENTIRE_UNIT") ?? normalizedRooms[0]}
              amenities={amenities}
              includedServices={includedServices}
              houseRules={houseRules}
              reservationAction={terms?.open && !terms.reserved && property && availableFrom && window && window.first <= window.last ? (
                <AppButton
                  title={token ? "Choose move-in" : "Sign in to reserve"}
                  onPress={() => token
                    ? navigation.navigate("LongStayReservation", { property, title: detail.title, availableFrom, minTermMonths: terms.minTermMonths, maxTermMonths: terms.maxTermMonths })
                    : navigation.navigate("Login")}
                />
              ) : null}
              enquiryActions={terms && property ? (
                <LongStayEnquiryActions key={property} token={token} property={property} available={Boolean(terms.open)}
                  closedMessage={terms.inspectionReport?.status && terms.inspectionReport.status !== "PASSED"
                    ? "Questions and visits open after inspection." : "Questions and visits are currently paused."}
                  onSignIn={() => navigation.navigate("Login")} />
              ) : null}
              location={location || (detail.latitude != null && detail.longitude != null) ? (
                <Section title="Neighbourhood" icon={<MapPin color={colors.primary} size={18} />}>
                  <LocationMapCard latitude={detail.latitude} longitude={detail.longitude} address={location}
                    precision={detail.locationPrecision} radiusMeters={detail.locationRadiusMeters} exploreArea />
                </Section>
              ) : null}
              reviews={<LongStayReviews reviews={reviews} loading={reviewsLoading} />}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const guestCapacity = selectedWholeUnit?.maxGuestsPerUnit || detail.maxGuests || 0;
  const bedroomCount = selectedWholeUnit?.bedrooms.length || detail.totalBedrooms || 0;
  const bathroomCount = detail.totalBathrooms || 0;
  const roomCount = !entireUnit && !unitsListing && normalizedRooms.length > 0
    && normalizedRooms.every(({ roomsCount }) => (roomsCount ?? 0) > 0)
    ? normalizedRooms.reduce((count, room) => count + (room.roomsCount ?? 0), 0)
    : detail.totalBedrooms || 0;
  const bookingCounts = (entireUnit ? [
    { count: guestCapacity, label: guestCapacity === 1 ? "Guest" : "Guests" },
    { count: bedroomCount, label: bedroomCount === 1 ? "Bedroom" : "Bedrooms" },
    { count: bathroomCount, label: bathroomCount === 1 ? "Bathroom" : "Bathrooms" }
  ] : unitsListing ? [
    { count: totalUnits, label: totalUnits === 1 ? "Unit" : "Units" },
    { count: rooms.length, label: rooms.length === 1 ? "Unit type" : "Unit types" }
  ] : [
    { count: roomCount, label: roomCount === 1 ? "Room" : "Rooms" },
    { count: rooms.length, label: rooms.length === 1 ? "Room type" : "Room types" }
  ]).filter(({ count }) => count > 0);
  const connectBookingCounts = bookingCounts.length === 2;

  return (
    <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <HeroGallery
          images={detail.images}
          roomsSpec={detail.roomsSpec}
          title={detail.title}
          location={location}
          onBack={() => navigation.goBack()}
          saved={savedIds.has(id)}
          onToggleSave={token ? () => toggleSave(id) : undefined}
        />

        <View style={[styles.body, compactLandscape && styles.bodyCompact]}>
          <AppStack gap={compactLandscape ? 4 : 6}>
            <View style={styles.metaRow}>
              <View style={styles.typePill}>
                <AppText variant="caption" weight="bold" tone="primary">
                  {labelize(detail.type || "Stay").toUpperCase()}
                </AppText>
              </View>
              <View style={styles.verifiedRow}>
                <BadgeCheck color={colors.primary} size={16} />
                <AppText variant="caption" weight="bold" tone="primary">
                  Verified listing
                </AppText>
              </View>
            </View>

            <AppCard>
              <AppStack gap={2}>
                <AppText variant="bodySmall" weight="bold">
                  {entireUnit ? "The entire place is yours" : unitsListing ? "Choose your unit" : "Choose a room for your stay"}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {entireUnit
                    ? `One booking includes the whole ${labelize(detail.type || "place").toLowerCase()}${selectedWholeUnit?.bedrooms.length ? ` and all ${selectedWholeUnit.bedrooms.length} bedrooms` : ""}.`
                    : unitsListing
                      ? "Book a whole unit, including all its bedrooms."
                      : "Each room type has its own capacity, price and availability."}
                </AppText>
                {bookingCounts.length ? (
                  <View style={styles.bookingCounts}>
                    {bookingCounts.map(({ count, label }, index) => {
                      const alignment = index === 0 ? "left" : index === bookingCounts.length - 1 ? "right" : "center";
                      return (
                        <Fragment key={label}>
                          {connectBookingCounts && index === 1 ? (
                            <View
                              pointerEvents="none"
                              importantForAccessibility="no-hide-descendants"
                              accessibilityElementsHidden
                              style={[styles.bookingCountConnector, { height: lineHeight.titleSm * Math.min(fontScale, 1.35) }]}
                            >
                              <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
                                <Line x1="0%" x2="100%" y1="50%" y2="50%" stroke={colors.brand[200]} strokeWidth={1} strokeDasharray="4 4" />
                              </Svg>
                              <View style={styles.bookingCountDot} />
                            </View>
                          ) : null}
                          <View style={connectBookingCounts ? styles.bookingCountEndpoint : styles.flex} accessible accessibilityLabel={`${count} ${label.toLowerCase()}`}>
                            <AppText variant="titleSm" weight="bold" tone="primary" style={{ textAlign: alignment }}>{count}</AppText>
                            <AppText variant="caption" tone="muted" style={{ textAlign: alignment }}>{label}</AppText>
                          </View>
                        </Fragment>
                      );
                    })}
                  </View>
                ) : null}
              </AppStack>
            </AppCard>

            {detail.description ? (
              <PropertyDescriptionBlock key={detail.id} title="Property description" description={detail.description} previewLines={4} />
            ) : null}

            {entireUnit && normalizedRooms.length > 0 ? <Section title="The entire place" icon={<BedDouble color={colors.primary} size={18} />}>
              {normalizedRooms.map((room, index) => <RoomCard
                key={room.sourceCode || index}
                index={index}
                room={room}
                wholePlace
                commission={commission}
                currency={detail.currency || "TZS"}
                propertyId={detail.id}
                checkIn={checkIn}
                checkOut={checkOut}
                onPickDates={() => setCalendarVisible(true)}
                onBook={() => goToBooking(String(index))}
              />)}
            </Section> : null}
            {parsed.freeCancellation && parsed.paymentModes.length === 0 ? <View style={styles.inlineNote}>
              <CheckCircle2 color={colors.success} size={15} />
              <AppText variant="caption" weight="semiBold" tone="success">Free cancellation</AppText>
            </View> : null}

            <NrmsMenuCard
              menuToken={menuToken}
              ordering={roomOrdering?.propertyId === id ? roomOrdering : null}
              onOpen={(menuTokenToOpen) =>
                navigation.navigate("NrmsMenu", { token: menuTokenToOpen, title: detail?.title })
              }
            />

            <PhysicalVerificationCard record={verificationRecord} compact={compactLandscape} onOpenCertificate={openCertificate} />

            <StayOffersCard included={includedServices} available={otherServices} />

            {/* Payment methods */}
            {parsed.paymentModes.length > 0 ? <Section title="Payment methods" icon={<CreditCard color={colors.primary} size={18} />}>
              <AppCard>
                {buildPaymentRows(parsed.paymentModes).map((row, i) => (
                  <View key={i} style={[styles.payRow, i > 0 && styles.payRowBorder]}>
                    <AppText variant="bodySmall" weight="semiBold" style={styles.flex} numberOfLines={1}>
                      {row.label}
                    </AppText>
                    <View style={styles.payLogos}>
                      {row.logos.map((src, j) => (
                        <View key={j} style={styles.logoBadge}>
                          <Image source={src} style={styles.logoImg} resizeMode="contain" />
                        </View>
                      ))}
                      {row.icon ? <View style={styles.logoBadge}>{row.icon}</View> : null}
                    </View>
                  </View>
                ))}
              </AppCard>
              {parsed.freeCancellation ? (
                <View style={styles.inlineNote}>
                  <CheckCircle2 color={colors.success} size={15} />
                  <AppText variant="caption" weight="semiBold" tone="success">
                    Free cancellation
                  </AppText>
                </View>
              ) : null}
            </Section> : null}

            {/* Starting from */}
            {!entireUnit ? <AppCard>
              <AppStack gap={3}>
                <AppText variant="caption" weight="bold" tone="muted" style={styles.startingLabel}>
                  STARTING FROM
                </AppText>
                {grossBasePrice != null ? (
                  <StayPrice amount={grossBasePrice} currency={detail.currency || "TZS"} variant="headline" weight="extraBold" />
                ) : (
                  <AppText variant="titleSm" weight="bold" tone="muted">
                    Price on request
                  </AppText>
                )}
                <AppText variant="caption" tone="soft">
                  per night
                </AppText>
                <AppButton title={unitsListing ? "Choose a unit" : "Choose a room"} onPress={() => goToBooking(unitsListing && rooms.length === 1 ? "0" : null)} />
              </AppStack>
            </AppCard> : null}

            {/* Availability live updates */}
            <Section title="Availability live updates" icon={<CalendarDays color={colors.primary} size={18} />}>
              <AppText variant="caption" tone="muted">
                {entireUnit
                  ? "Choose your dates to check the whole place."
                  : unitsListing
                    ? "Choose your dates to see units that can be booked now."
                    : "Choose your dates to see rooms that can be booked now."}
              </AppText>
              <View style={[styles.dateFields, compactLandscape && styles.dateFieldsCompact]}>
                <Pressable accessibilityRole="button" onPress={() => setCalendarVisible(true)} style={[styles.dateField, compactLandscape && styles.dateFieldCompact]}>
                  <AppText variant="caption" weight="bold" tone="muted">
                    Check in
                  </AppText>
                  <AppText variant="bodySmall" weight="bold" tone={checkIn ? "default" : "soft"} numberOfLines={1}>
                    {checkIn ? formatPretty(checkIn) : "Select date"}
                  </AppText>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => setCalendarVisible(true)} style={[styles.dateField, compactLandscape && styles.dateFieldCompact]}>
                  <AppText variant="caption" weight="bold" tone="muted">
                    Check out
                  </AppText>
                  <AppText variant="bodySmall" weight="bold" tone={checkOut ? "default" : "soft"} numberOfLines={1}>
                    {checkOut ? formatPretty(checkOut) : "Select date"}
                  </AppText>
                </Pressable>
              </View>
              {availLoading ? (
                <View style={styles.availResult}>
                  <ActivityIndicator color={colors.primary} />
                  <AppText variant="bodySmall" tone="muted">
                    Checking availability...
                  </AppText>
                </View>
              ) : checkIn && checkOut && availRooms !== undefined ? (
                <View style={[styles.availResult, availRooms && availRooms > 0 ? styles.availOk : styles.availNone]}>
                  <View style={[styles.availIcon, availRooms && availRooms > 0 ? styles.availIconOk : styles.availIconNone]}>
                    {availRooms && availRooms > 0 ? (
                      <CheckCircle2 color={colors.white} size={18} />
                    ) : (
                      <XCircle color={colors.white} size={18} />
                    )}
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="bodySmall" weight="bold">
                      {availRooms && availRooms > 0
                        ? entireUnit
                          ? "Available for your dates"
                          : `${availRooms} ${unitsListing ? (availRooms === 1 ? "unit" : "units") : availRooms === 1 ? "room" : "rooms"} available`
                        : entireUnit ? "Not available for your dates" : unitsListing ? "No units available" : "No rooms available"}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {formatPretty(checkIn)} to {formatPretty(checkOut)} · {nightsBetween(checkIn, checkOut)}{" "}
                      {nightsBetween(checkIn, checkOut) === 1 ? "night" : "nights"}
                    </AppText>
                  </View>
                </View>
              ) : null}
            </Section>

            {/* Rooms */}
            {!entireUnit && rooms.length > 0 ? (
              <Section
                title={unitsListing ? "Units" : "Rooms"}
                icon={<Layers color={colors.primary} size={18} />}
                trailing={
                  <View style={styles.chip}>
                    <AppText variant="caption" weight="bold" tone="muted">
                      {`${rooms.length} ${rooms.length === 1 ? "type" : "types"}`}
                    </AppText>
                  </View>
                }
              >
                {rooms.map((room, i) => {
                  const nr = normalizedRooms[i];
                  return (
                    <RoomCard
                      key={i}
                      index={i}
                      room={nr}
                      wholePlace={entireUnit}
                      commission={commission}
                      currency={detail.currency || "TZS"}
                      propertyId={detail.id}
                      checkIn={checkIn}
                      checkOut={checkOut}
                      onPickDates={() => setCalendarVisible(true)}
                      // The roomsSpec index uniquely identifies variants that
                      // share a room type but have different beds or prices.
                      onBook={() => goToBooking(String(i))}
                    />
                  );
                })}
              </Section>
            ) : null}

            {/* Building information follows the bookable room choices. */}
            {!entireUnit && !unitsListing ? <BuildingLayout detail={detail} /> : null}

            {/* House rules */}
            {houseRules ? (
              <Section title="House rules" icon={<ShieldCheck color={colors.primary} size={18} />}>
                {houseRules.checkIn || houseRules.checkOut ? (
                  <View style={styles.timesRow}>
                    {houseRules.checkIn ? (
                      <View style={styles.timeTile}>
                        <Clock3 color={colors.primary} size={16} />
                        <View style={styles.flex}>
                          <AppText variant="caption" tone="muted">
                            Check in
                          </AppText>
                          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                            {cleanTime(houseRules.checkIn)}
                          </AppText>
                        </View>
                      </View>
                    ) : null}
                    {houseRules.checkOut ? (
                      <View style={styles.timeTile}>
                        <Clock3 color={colors.primary} size={16} />
                        <View style={styles.flex}>
                          <AppText variant="caption" tone="muted">
                            Check out
                          </AppText>
                          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                            {cleanTime(houseRules.checkOut)}
                          </AppText>
                        </View>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {typeof houseRules.pets === "boolean" || typeof houseRules.smoking === "boolean" || houseRules.other ? (
                  <AppCard>
                    <AppStack gap={3}>
                      {typeof houseRules.pets === "boolean" ? (
                        <View style={styles.ruleStatusRow}>
                          <View style={styles.rowStart}>
                            <PawPrint color={colors.softText} size={16} />
                            <AppText variant="bodySmall" weight="semiBold">
                              Pets
                            </AppText>
                          </View>
                          <View style={[styles.ruleBadge, houseRules.pets ? styles.ruleBadgeYes : styles.ruleBadgeNo]}>
                            <AppText variant="caption" weight="bold" tone={houseRules.pets ? "success" : "danger"}>
                              {houseRules.pets ? "Allowed" : "Not allowed"}
                            </AppText>
                          </View>
                        </View>
                      ) : null}
                      {typeof houseRules.smoking === "boolean" ? (
                        <View style={styles.ruleStatusRow}>
                          <View style={styles.rowStart}>
                            <Cigarette color={colors.softText} size={16} />
                            <AppText variant="bodySmall" weight="semiBold">
                              Smoking
                            </AppText>
                          </View>
                          <View style={[styles.ruleBadge, houseRules.smoking ? styles.ruleBadgeNo : styles.ruleBadgeYes]}>
                            <AppText variant="caption" weight="bold" tone={houseRules.smoking ? "danger" : "success"}>
                              {houseRules.smoking ? "Not allowed" : "Allowed"}
                            </AppText>
                          </View>
                        </View>
                      ) : null}
                      {houseRules.other ? (
                        <View style={styles.ruleStatusRow}>
                          <View style={styles.rowStart}>
                            <ShieldCheck color={colors.softText} size={16} />
                            <AppText variant="bodySmall" weight="semiBold">
                              Other
                            </AppText>
                          </View>
                          <AppText variant="bodySmall" tone="muted" style={styles.ruleOther} numberOfLines={3}>
                            {houseRules.other}
                          </AppText>
                        </View>
                      ) : null}
                    </AppStack>
                  </AppCard>
                ) : null}

                {houseRules.safetyMeasures && houseRules.safetyMeasures.length > 0 ? (
                  <AppStack gap={2}>
                    <AppText variant="caption" weight="bold" tone="muted" style={styles.layoutEyebrow}>
                      SAFETY MEASURES
                    </AppText>
                    <View style={styles.chipWrap}>
                      {houseRules.safetyMeasures.map((s, i) => (
                        <View key={i} style={styles.chip}>
                          <AppText variant="caption" tone="default">
                            {labelize(s)}
                          </AppText>
                        </View>
                      ))}
                    </View>
                  </AppStack>
                ) : null}
              </Section>
            ) : null}

            {/* Guest reviews */}
            <Section
              title="Guest reviews"
              icon={<Star color={colors.primary} size={18} />}
              trailing={
                reviewCount > 0 ? (
                  <View style={styles.chip}>
                    <AppText variant="caption" weight="bold" tone="muted">
                      {reviewCount}
                    </AppText>
                  </View>
                ) : undefined
              }
            >
              {reviewsLoading ? (
                <AppText variant="bodySmall" tone="muted">
                  Loading reviews...
                </AppText>
              ) : (
                <AppStack gap={4}>
                  <AppCard>
                    <AppStack gap={4}>
                      <View style={styles.ratingHeader}>
                        <View style={styles.ratingScore}>
                          <AppText variant="title" weight="extraBold" tone="inverse">
                            {reviewAvg.toFixed(1)}
                          </AppText>
                        </View>
                        <View style={styles.flex}>
                          <View style={styles.ratingLabelRow}>
                            <AppText variant="bodySmall" weight="bold">
                              {ratingLabel(reviewAvg)}
                            </AppText>
                            <AppText variant="caption" tone="muted">
                              {reviewCount} {reviewCount === 1 ? "review" : "reviews"}
                            </AppText>
                          </View>
                          <ProgressBar percent={(reviewAvg / 5) * 100} />
                        </View>
                      </View>

                      <AppStack gap={3}>
                        <AppText variant="bodySmall" weight="bold">
                          Categories
                        </AppText>
                        {REVIEW_CATEGORIES.map(({ key, label }) => {
                          const v = (catAvgs?.[key] as number | undefined) ?? 0;
                          return (
                            <View key={key} style={styles.catResultRow}>
                              <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.catResultLabel}>
                                {label}
                              </AppText>
                              <View style={styles.flex}>
                                <ProgressBar percent={(v / 5) * 100} />
                              </View>
                              <AppText variant="caption" weight="bold" style={styles.catResultValue}>
                                {v.toFixed(1)}
                              </AppText>
                            </View>
                          );
                        })}
                      </AppStack>
                    </AppStack>
                  </AppCard>

                  {reviews && reviews.reviews.length > 0 ? (
                    <ReviewsCarousel items={reviews.reviews.slice(0, 12)} />
                  ) : (
                    <AppText variant="bodySmall" tone="muted">
                      No reviews yet. Be the first to review after your stay.
                    </AppText>
                  )}

                  <AppButton title="Write a review" variant="secondary" onPress={() => setReviewSheetVisible(true)} />
                </AppStack>
              )}
            </Section>

            {/* Location */}
            <Section title="Location" icon={<MapPin color={colors.primary} size={18} />}>
              <LocationMapCard
                latitude={detail.latitude}
                longitude={detail.longitude}
                address={location}
                precision={detail.locationPrecision}
                radiusMeters={detail.locationRadiusMeters}
              />
            </Section>

            {/* Nearby services */}
            {nearbyFacilities.length > 0 || nearbyExtras.length > 0 ? (
              <Section
                title="Nearby services"
                icon={<Navigation color={colors.primary} size={18} />}
                trailing={
                  <View style={styles.chip}>
                    <AppText variant="caption" weight="bold" tone="muted">
                      {nearbyFacilities.length + nearbyExtras.length}
                    </AppText>
                  </View>
                }
              >
                <View style={styles.nearCard}>
                  {nearbyFacilities.map((f, i) => {
                    const fi = facilityIcon(`${f.type || ""} ${f.name || ""}`);
                    const Icon = fi.Icon;
                    const meta = [f.type ? labelize(f.type) : null, f.ownership ? labelize(f.ownership) : null].filter(Boolean).join(" · ");
                    return (
                      <View key={i} style={[styles.nearRow, i > 0 && styles.nearLine]}>
                        <View style={[styles.nearIcon, { backgroundColor: fi.bg }]}>
                          <Icon color={fi.color} size={17} />
                        </View>
                        <View style={styles.flex}>
                          <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
                            {f.name || labelize(f.type || "")}
                          </AppText>
                          {meta && f.name ? (
                            <AppText variant="caption" tone="soft" numberOfLines={1}>
                              {meta}
                            </AppText>
                          ) : null}
                        </View>
                        {f.distanceKm != null ? (
                          <View style={styles.nearKm}>
                            <AppText variant="bodySmall" weight="extraBold" tone="primary">
                              {f.distanceKm}
                            </AppText>
                            <AppText variant="caption" tone="soft">
                              km
                            </AppText>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  {nearbyExtras.length > 0 ? (
                    <View style={[styles.nearExtras, nearbyFacilities.length > 0 && styles.nearLine]}>
                      <AppText variant="caption" weight="semiBold" tone="soft">
                        Also close by
                      </AppText>
                      <View style={styles.nearChips}>
                        {nearbyExtras.map((label) => (
                          <View key={label} style={styles.nearChip}>
                            <AppText variant="caption" weight="semiBold">
                              {label}
                            </AppText>
                          </View>
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>
              </Section>
            ) : null}
          </AppStack>
        </View>
      </ScrollView>

      <BottomActionBar compact={compactLandscape}>
        <View style={styles.reserveRow}>
          <View style={styles.flex}>
            {grossBasePrice != null ? (
              <StayPrice
                amount={grossBasePrice}
                currency={detail.currency || "TZS"}
                showSettlementNote={false}
                variant={compactLandscape ? "body" : "titleSm"}
                weight="bold"
                tone="primary"
              />
            ) : (
              <AppText variant="bodySmall" weight="semiBold" tone="muted">
                Price on request
              </AppText>
            )}
            <AppText variant="caption" tone="soft">
              {entireUnit ? "per night · entire place" : unitsListing ? "from / night · whole unit" : "from / night"}
            </AppText>
          </View>
          <View style={styles.reserveBtn}>
            <AppButton
              compact={compactLandscape}
              title={entireUnit ? "Book place" : unitsListing ? "Choose unit" : "Choose room"}
              onPress={() => goToBooking((entireUnit || unitsListing) && rooms.length === 1 ? "0" : null)}
            />
          </View>
        </View>
      </BottomActionBar>

      <CalendarRangeSheet
        visible={calendarVisible}
        checkIn={checkIn}
        checkOut={checkOut}
        onClose={() => setCalendarVisible(false)}
        onApply={applyDates}
      />

      <ReviewSheet
        visible={reviewSheetVisible}
        submitting={reviewSubmitting}
        error={reviewError}
        onClose={() => setReviewSheetVisible(false)}
        onSubmit={submitReview}
      />
    </SafeAreaView>
  );
}

function HeroGallery({
  images,
  roomsSpec,
  homePhotoAreas,
  title,
  location,
  onBack,
  saved,
  onToggleSave
}: {
  images: string[];
  roomsSpec: RoomSpec[];
  homePhotoAreas?: Record<string, string> | null;
  title: string;
  location: string;
  onBack: () => void;
  saved?: boolean;
  onToggleSave?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const listRef = useRef<FlatList<string>>(null);
  const indexRef = useRef(0);
  const pausedRef = useRef(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [index, setIndex] = useState(0);
  const [tourIndex, setTourIndex] = useState<number | null>(null);

  const cardWidth = Math.max(1, Math.min(928, width - insets.left - insets.right - spacing[4] * 2));
  const compactLandscape = width > height && height < 600;
  const cardHeight = compactLandscape
    ? Math.min(Math.round(cardWidth * 0.72), Math.max(180, Math.round((height - insets.top - insets.bottom) * 0.64)))
    : Math.round(cardWidth * 1.12);

  useEffect(() => {
    const current = Math.min(indexRef.current, Math.max(0, images.length - 1));
    listRef.current?.scrollToOffset({ offset: current * cardWidth, animated: false });
  }, [cardWidth, images.length]);

  useEffect(() => {
    if (reducedMotion || images.length <= 1 || cardWidth <= 0) return;
    const id = setInterval(() => {
      if (pausedRef.current) return;
      // Advancing to the next photo animates one step. Looping from the last
      // photo back to the first resets instantly (animated: false) instead of
      // rewinding across the whole strip, which otherwise reads as a jump/gap.
      const isWrap = indexRef.current >= images.length - 1;
      const next = isWrap ? 0 : indexRef.current + 1;
      indexRef.current = next;
      setIndex(next);
      listRef.current?.scrollToOffset({ offset: next * cardWidth, animated: !isWrap });
    }, HERO_ROTATE_MS);
    return () => clearInterval(id);
  }, [images.length, cardWidth, reducedMotion]);

  useEffect(() => {
    return () => {
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    };
  }, []);

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const i = cardWidth > 0 ? Math.round(e.nativeEvent.contentOffset.x / cardWidth) : 0;
    indexRef.current = i;
    setIndex(i);
  }

  function pause() {
    pausedRef.current = true;
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
  }
  function resumeSoon() {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => {
      pausedRef.current = false;
    }, HERO_RESUME_MS);
  }

  function openTour(photoIndex: number) {
    pause();
    setTourIndex(photoIndex);
  }

  function closeTour(photoIndex: number) {
    indexRef.current = photoIndex;
    setIndex(photoIndex);
    listRef.current?.scrollToOffset({ offset: photoIndex * cardWidth, animated: false });
    setTourIndex(null);
    resumeSoon();
  }

  return (
    <View style={[styles.heroCard, { width: cardWidth, height: cardHeight }]}>
      {images.length > 0 ? (
        <FlatList
          ref={listRef}
          data={images}
          keyExtractor={(item, i) => `${i}-${item}`}
          horizontal
          showsHorizontalScrollIndicator={false}
          // Snap to the exact photo width (not the viewport, as pagingEnabled does),
          // so every swipe lands pixel-perfect and never drifts into a sliver/gap.
          snapToInterval={cardWidth}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          getItemLayout={(_, i) => ({ length: cardWidth, offset: cardWidth * i, index: i })}
          // Keep neighbouring photos mounted so a swipe never reveals a blank frame
          // while the next image is still decoding.
          removeClippedSubviews={false}
          initialNumToRender={2}
          maxToRenderPerBatch={3}
          windowSize={3}
          onMomentumScrollEnd={onScroll}
          onScrollBeginDrag={pause}
          onScrollEndDrag={resumeSoon}
          renderItem={({ item, index: photoIndex }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open photo tour at photo ${photoIndex + 1} of ${images.length}`}
              onPress={() => openTour(photoIndex)}
            >
              <Image
                source={{ uri: item }}
                style={{ width: cardWidth, height: cardHeight, backgroundColor: colors.brand[100] }}
                resizeMode="cover"
              />
            </Pressable>
          )}
        />
      ) : (
        <View style={[styles.heroPlaceholder, { width: cardWidth, height: cardHeight }]}>
          <AppText variant="bodySmall" tone="muted">
            Photos coming soon
          </AppText>
        </View>
      )}

      {/* Scrim so the overlaid title stays readable */}
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id="heroScrim" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.4" stopColor="#000000" stopOpacity="0" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0.72" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#heroScrim)" />
      </Svg>

      <Pressable accessibilityRole="button" onPress={onBack} style={styles.heroBack}>
        <ArrowLeft color={colors.ink} size={22} />
      </Pressable>

      <View style={styles.heroTopRight}>
        {images.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open photo tour at photo ${index + 1} of ${images.length}`}
            onPress={() => openTour(indexRef.current)}
            style={styles.heroCounter}
          >
            <Images color={colors.white} size={14} />
            <AppText variant="caption" weight="bold" tone="inverse">
              {index + 1} / {images.length}
            </AppText>
          </Pressable>
        ) : null}

        {onToggleSave ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={saved ? "Remove from saved" : "Save"}
            onPress={onToggleSave}
            style={[styles.heroSaveButton, saved && styles.heroSaveButtonOn]}
          >
            <Bookmark color={saved ? colors.white : colors.ink} size={18} fill={saved ? colors.white : "transparent"} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.heroOverlay} pointerEvents="none">
        <AppText variant="headline" weight="extraBold" tone="inverse" numberOfLines={2}>
          {title}
        </AppText>
        {location ? (
          <View style={styles.heroLocation}>
            <MapPin color={colors.white} size={15} />
            <AppText variant="bodySmall" tone="inverse" numberOfLines={1} style={styles.flex}>
              {location}
            </AppText>
          </View>
        ) : null}
      </View>
      {tourIndex !== null ? (
        <PhotoTour
          images={images}
          roomsSpec={roomsSpec}
          homePhotoAreas={homePhotoAreas}
          initialIndex={tourIndex}
          title={title}
          saved={saved}
          onToggleSave={onToggleSave}
          onClose={closeTour}
        />
      ) : null}
    </View>
  );
}

function LongStayReviews({ reviews, loading }: { reviews: PropertyReviewsResponse | null; loading: boolean }) {
  const stats = reviews?.stats;
  const count = stats?.totalReviews ?? 0;
  const categories = REVIEW_CATEGORIES.flatMap(({ key, label }) => {
    const rating = stats?.categoryAverages?.[key];
    return rating != null ? [{ key, label, rating }] : [];
  });
  return (
    <AppCard>
      <Section title="Guest reviews" icon={<Star color={colors.primary} size={18} />}>
        {loading || !stats || !count ? (
          <AppText variant="bodySmall" tone="muted">
            {loading ? "Loading reviews…" : !stats ? "Reviews are temporarily unavailable." : "No guest reviews yet."}
          </AppText>
        ) : (
          <>
            <View style={styles.ratingHeader}>
              <View style={styles.ratingScore}>
                <AppText variant="title" weight="extraBold" tone="inverse">{stats.averageRating.toFixed(1)}</AppText>
              </View>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold">{ratingLabel(stats.averageRating)}</AppText>
                <AppText variant="caption" tone="muted">{count} {count === 1 ? "review" : "reviews"} · out of 5</AppText>
              </View>
            </View>
            <AppStack gap={1}>
              {[5, 4, 3, 2, 1].map((star) => {
                const ratings = stats.ratingDistribution[star] ?? 0;
                return (
                  <View key={star} style={styles.catResultRow}>
                    <AppText variant="caption" tone="muted">{star} ★</AppText>
                    <View style={styles.flex}><ProgressBar percent={ratings / count * 100} /></View>
                    <AppText variant="caption" tone="muted" style={styles.catResultValue}>{ratings}</AppText>
                  </View>
                );
              })}
            </AppStack>
            {categories.length ? (
              <AppStack gap={1}>
                <AppText variant="bodySmall" weight="bold">By category</AppText>
                {categories.map(({ key, label, rating }) => (
                  <View key={key} style={styles.catResultRow}>
                    <AppText variant="caption" tone="muted" style={styles.flex}>{label}</AppText>
                    <AppText variant="caption" weight="bold">{rating.toFixed(1)}</AppText>
                  </View>
                ))}
              </AppStack>
            ) : null}
          </>
        )}
      </Section>
      {reviews?.reviews.length ? <ReviewsCarousel items={reviews.reviews.slice(0, 12)} /> : null}
    </AppCard>
  );
}

function Section({ title, icon, trailing, children }: { title: string; icon?: ReactNode; trailing?: ReactNode; children: ReactNode }) {
  return (
    <AppStack gap={3}>
      <View style={styles.sectionTitleRow}>
        <View style={styles.sectionTitleLeft}>
          {icon}
          <AppText variant="titleSm" weight="bold">
            {title}
          </AppText>
        </View>
        {trailing}
      </View>
      {children}
    </AppStack>
  );
}

function floorName(n: number): string {
  if (n <= 0) return "Ground floor";
  const suffixes = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]} floor`;
}

function floorLevel(n: number): string {
  return n <= 0 ? "G" : String(n);
}

/**
 * Turns the floors a room type sits on into a compact chip label.
 * One floor reads "Ground floor"; several read "Floors G, 1, 2".
 */
function formatFloors(floors: number[]): string | null {
  if (!floors.length) return null;
  if (floors.length === 1) return floorName(floors[0]);
  return `Floors ${floors.map(floorLevel).join(", ")}`;
}

function RoomCard({
  index,
  room,
  wholePlace,
  commission,
  currency,
  propertyId,
  checkIn,
  checkOut,
  onPickDates,
  onBook
}: {
  index: number;
  room: NormalizedRoom;
  wholePlace: boolean;
  commission: number;
  currency: string;
  propertyId: number;
  checkIn: string;
  checkOut: string;
  onPickDates: () => void;
  onBook: () => void;
}) {
  const [roomAvail, setRoomAvail] = useState<number | null | undefined>(undefined);
  const [roomAvailLoading, setRoomAvailLoading] = useState(false);

  useEffect(() => {
    if (!checkIn || !checkOut) {
      setRoomAvail(undefined);
      return;
    }
    let cancelled = false;
    setRoomAvailLoading(true);
    fetchAvailabilityRange(
      propertyId,
      checkIn,
      checkOut,
      room.sourceCode ? { roomCode: room.sourceCode } : { roomType: room.roomType }
    )
      .then((res) => {
        if (!cancelled) setRoomAvail(res.items[0]?.roomsAvailable ?? null);
      })
      .catch(() => {
        if (!cancelled) setRoomAvail(null);
      })
      .finally(() => {
        if (!cancelled) setRoomAvailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId, checkIn, checkOut, room.sourceCode, room.roomType]);

  const soldOut = roomAvail === 0;
  const hasDates = !!checkIn && !!checkOut;
  const availabilityUnknown = hasDates && !roomAvailLoading && roomAvail == null;
  const bookingBlocked = hasDates && (roomAvailLoading || availabilityUnknown || soldOut);
  const floorChip = formatFloors(room.floors);
  const entireUnit = wholePlace;
  // One type of several separate units: a whole place, sold by its count.
  const separateUnit = room.unitStyle === "UNIT";

  return (
    <AppCard>
      <AppStack gap={3}>
        <View style={styles.roomHead}>
          <AppText variant="title" weight="extraBold" style={styles.roomIndex}>
            {String(index + 1).padStart(2, "0")}
          </AppText>
          <View style={styles.flex}>
            <View style={styles.roomTitleRow}>
              <DoorClosed color={colors.softText} size={16} />
              <AppText variant="titleSm" weight="bold" numberOfLines={2} style={styles.flex}>
                {entireUnit && !separateUnit ? `Entire ${labelize(room.roomType)}` : labelize(room.roomType)}
              </AppText>
            </View>
            {room.floors.length > 0 ? (
              <View style={styles.floorRow} accessible accessibilityLabel={floorChip || ""}>
                <View style={styles.floorPin}>
                  <MapPin color={colors.primary} size={11} />
                </View>
                <AppText variant="caption" tone="soft" weight="semiBold">
                  {room.floors.length === 1 ? "Floor" : "Floors"}
                </AppText>
                {room.floors.map((f) => (
                  <View key={f} style={styles.floorToken}>
                    <AppText variant="caption" weight="bold" tone="primary">
                      {floorLevel(f)}
                    </AppText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
          {!entireUnit && room.roomsCount ? (
            <View style={styles.chip}>
              <AppText variant="caption" weight="bold" tone="muted">
                {room.roomsCount} {separateUnit ? (room.roomsCount === 1 ? "unit" : "units") : room.roomsCount === 1 ? "room" : "rooms"}
              </AppText>
            </View>
          ) : null}
        </View>

        {separateUnit ? (
          <AppText variant="caption" tone="muted">
            {room.roomsCount ? `${room.roomsCount} ${room.roomsCount === 1 ? "unit" : "units"} of this type, every bedroom included` : "Every bedroom included"}
          </AppText>
        ) : null}

        {(entireUnit || separateUnit) && room.bedrooms.length > 0 ? <View style={styles.offerGroup}>
          <AppText variant="bodySmall" weight="bold">Sleeping layout</AppText>
          {room.bedrooms.map((bedroom, bedroomIndex) => <View key={`${bedroom.name}-${bedroomIndex}`} style={styles.bedroomRow}>
            <BedDouble color={colors.primary} size={17} />
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="semiBold">{bedroom.name}</AppText>
              <AppText variant="caption" tone="muted">{bedroom.bedsSummary || "Beds not listed"}</AppText>
            </View>
            {bedroom.sleeps ? <AppText variant="caption" weight="semiBold" tone="primary">Sleeps {bedroom.sleeps}</AppText> : null}
          </View>)}
        </View> : null}

        {(!(entireUnit || separateUnit) || room.bedrooms.length === 0) && room.bedsSummary ? (
          <View style={styles.roomBeds}>
            <BedDouble color={colors.softText} size={16} />
            <View style={styles.flex}>
              <AppText variant="bodySmall">{room.bedsSummary}</AppText>
              {room.bedDimensions ? (
                <AppText variant="caption" tone="soft">
                  {room.bedDimensions}
                </AppText>
              ) : null}
            </View>
          </View>
        ) : null}

        {room.description ? (
          <PropertyDescriptionBlock title={entireUnit || separateUnit ? "Unit description" : "Room description"} description={room.description} />
        ) : null}

        {room.maxGuestsPerUnit ? <AppText variant="caption" weight="semiBold" tone="muted">
          {entireUnit
            ? `Sleeps up to ${room.maxGuestsPerUnit} guests`
            : `Sleeps up to ${room.maxGuestsPerUnit} guests per ${separateUnit ? "unit" : "room"}`}
        </AppText> : null}

        <RoomAmenities items={room.amenities} bathItems={room.bathItems} bathPrivate={room.bathPrivate} />

        {room.smoking ? (
          <View style={styles.rowStart}>
            {room.smoking === "yes" ? (
              <CheckCircle2 color={colors.success} size={15} />
            ) : (
              <Cigarette color={colors.danger} size={15} />
            )}
            <AppText variant="caption" tone="muted">
              {room.smoking === "yes" ? "Smoking allowed" : "No smoking"}
            </AppText>
          </View>
        ) : null}

        <View style={styles.bookStrip}>
          {!checkIn || !checkOut ? (
            <Pressable accessibilityRole="button" onPress={onPickDates} style={[styles.statusPill, styles.statusHint]}>
              <CalendarDays color={colors.primary} size={13} />
              <AppText variant="caption" weight="bold" tone="primary">
                Pick dates for availability
              </AppText>
            </Pressable>
          ) : roomAvailLoading ? (
            <View style={[styles.statusPill, styles.statusHint]}>
              <AppText variant="caption" weight="semiBold" tone="muted">
                Checking availability...
              </AppText>
            </View>
          ) : roomAvail != null ? (
            <View style={[styles.statusPill, roomAvail > 0 ? styles.statusOk : styles.statusNone]}>
              {roomAvail > 0 ? (
                <CheckCircle2 color={colors.success} size={13} />
              ) : (
                <XCircle color={colors.mutedText} size={13} />
              )}
              <AppText variant="caption" weight="bold" tone={roomAvail > 0 ? "success" : "muted"}>
                {roomAvail > 0 ? `${roomAvail} available for your dates` : "Sold out for your dates"}
              </AppText>
            </View>
          ) : null}

          <View style={styles.bookRow}>
            <View style={styles.flex}>
              {room.pricePerNight != null ? (
                <StayPrice
                  amount={priceWithCommission(room.pricePerNight, commission)}
                  currency={currency}
                  variant="title"
                  weight="extraBold"
                  tone="primary"
                />
              ) : (
                <AppText variant="bodySmall" weight="semiBold" tone="muted">
                  Price on request
                </AppText>
              )}
              <View style={styles.roomPriceMeta}>
                <AppText variant="caption" tone="soft">
                  {entireUnit ? "per night · entire place" : separateUnit ? "per night · whole unit" : "per night · per room"}
                </AppText>
                {room.discountLabel ? (
                  <View style={styles.discountChip}>
                    <Tags color={colors.success} size={11} />
                    <AppText variant="caption" weight="bold" tone="success">
                      {room.discountLabel}
                    </AppText>
                  </View>
                ) : null}
              </View>
            </View>
            <View style={styles.payBtn}>
              <AppButton
                title={roomAvailLoading ? "Checking" : soldOut ? "Sold out" : availabilityUnknown ? "Unavailable" : entireUnit ? "Book place" : separateUnit ? "Book this unit" : "Choose room"}
                disabled={bookingBlocked}
                onPress={onBook}
              />
            </View>
          </View>
        </View>
      </AppStack>
    </AppCard>
  );
}

function BuildingLayout({ detail }: { detail: PublicPropertyDetail }) {
  const entireUnit = getStayBookingMode(detail) === "ENTIRE_UNIT";
  const floorCount = useMemo(() => {
    const set = new Set<number>();
    (detail.roomsSpec || []).forEach((r, i) => {
      for (const f of normalizeRoom(r, i, detail.currency, detail.basePrice).floors) set.add(f);
    });
    return set.size;
  }, [detail.roomsSpec, detail.currency, detail.basePrice]);

  const buildingType = detail.buildingType
    ? labelize(String(detail.buildingType))
    : (detail.totalFloors || floorCount) > 1
      ? "Multi storey"
      : "Single storey";

  const summary: Array<{ icon: ReactNode; label: string; value: string }> = [
    { icon: <Building2 color={colors.primary} size={18} />, label: "Building", value: buildingType },
    { icon: <Layers color={colors.primary} size={18} />, label: "Floors", value: String(detail.totalFloors || floorCount || 1) }
  ];
  if (detail.totalBedrooms) summary.push({ icon: <BedDouble color={colors.primary} size={18} />, label: entireUnit ? "Bedrooms" : "Rooms", value: String(detail.totalBedrooms) });
  if (detail.totalBathrooms) summary.push({ icon: <Bath color={colors.primary} size={18} />, label: "Bathrooms", value: String(detail.totalBathrooms) });
  if (entireUnit && detail.maxGuests) summary.push({ icon: <Users color={colors.primary} size={18} />, label: "Max guests", value: String(detail.maxGuests) });

  return (
    <AppCard>
      <AppStack gap={4}>
        <View style={styles.layoutHeader}>
          <View style={styles.layoutIconWrap}>
            <Building2 color={colors.primary} size={18} />
          </View>
          <View style={styles.flex}>
            <AppText variant="caption" weight="bold" tone="primary" style={styles.layoutEyebrow}>
              PROPERTY STRUCTURE
            </AppText>
            <AppText variant="titleSm" weight="bold">
              Building Layout
            </AppText>
          </View>
          <View style={styles.ownerBadge}>
            <View style={styles.ownerDot} />
            <AppText variant="caption" weight="semiBold" tone="success">
              Owner declared
            </AppText>
          </View>
        </View>

        <View style={styles.statGrid}>
          {summary.map((s) => (
            <View key={s.label} style={styles.statTile}>
              <View style={styles.statIcon}>{s.icon}</View>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                  {s.value}
                </AppText>
                <AppText variant="caption" tone="muted" numberOfLines={1}>
                  {s.label}
                </AppText>
              </View>
            </View>
          ))}
        </View>

        <AppText variant="caption" tone="muted">
          {entireUnit ? "One booking includes the whole place." : "Each room below shows the floor it sits on."}
        </AppText>
      </AppStack>
    </AppCard>
  );
}

function ReviewItemCard({ review }: { review: PropertyReview }) {
  return (
    <AppCard>
      <AppStack gap={2}>
        <View style={styles.reviewHead}>
          <View style={styles.flex}>
            <View style={styles.reviewerRow}>
              <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                {review.user?.name || "Guest"}
              </AppText>
              {review.isVerified ? <BadgeCheck color={colors.primary} size={14} /> : null}
            </View>
            <AppText variant="caption" tone="soft">
              {new Date(review.createdAt).toLocaleDateString()}
            </AppText>
          </View>
          <Stars value={review.rating} size={14} />
        </View>
        {review.title ? (
          <AppText variant="bodySmall" weight="semiBold">
            {review.title}
          </AppText>
        ) : null}
        {review.comment ? (
          <AppText variant="bodySmall" tone="muted">
            {review.comment}
          </AppText>
        ) : null}
        {review.ownerResponse ? (
          <View style={styles.ownerResponse}>
            <AppText variant="caption" weight="bold" tone="primary">
              Owner response
            </AppText>
            <AppText variant="caption" tone="muted">
              {review.ownerResponse}
            </AppText>
          </View>
        ) : null}
      </AppStack>
    </AppCard>
  );
}

function ReviewsCarousel({ items }: { items: PropertyReview[] }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const cardWidth = Math.max(1, Math.min(928, width - insets.left - insets.right - spacing[4] * 2));
  const [index, setIndex] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ x: Math.min(index, Math.max(0, items.length - 1)) * cardWidth, animated: false });
  }, [cardWidth, items.length]);

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    setIndex(cardWidth > 0 ? Math.round(e.nativeEvent.contentOffset.x / cardWidth) : 0);
  }

  if (items.length === 1) {
    return <ReviewItemCard review={items[0]} />;
  }

  return (
    <View>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={cardWidth}
        onMomentumScrollEnd={onScroll}
        scrollEventThrottle={16}
      >
        {items.map((r) => (
          <View key={r.id} style={{ width: cardWidth }}>
            <ReviewItemCard review={r} />
          </View>
        ))}
      </ScrollView>
      <View style={styles.reviewDots}>
        {items.map((_, i) => (
          <View key={i} style={[styles.reviewDot, i === index && styles.reviewDotActive]} />
        ))}
      </View>
    </View>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${p}%` }]} />
    </View>
  );
}

function Stars({ value, size = 16 }: { value: number; size?: number }) {
  const rounded = Math.round(value);
  return (
    <View style={styles.starsRow}>
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          size={size}
          color="#f59e0b"
          fill={i < rounded ? "#f59e0b" : "transparent"}
        />
      ))}
    </View>
  );
}

function FloatingBack({ onPress, top }: { onPress: () => void; top: number }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.back, { top: top + spacing[2] }]}>
      <ArrowLeft color={colors.ink} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  scroll: {
    paddingBottom: 120
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[3],
    padding: spacing[5]
  },
  body: {
    width: "100%",
    maxWidth: 960,
    alignSelf: "center",
    padding: spacing[4]
  },
  bodyCompact: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  flex: {
    flex: 1,
    minWidth: 0
  },
  heroCard: {
    alignSelf: "center",
    marginTop: spacing[2],
    borderRadius: radius.xl,
    overflow: "hidden",
    backgroundColor: colors.brand[50],
    ...shadows.sheet
  },
  heroPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  heroBack: {
    position: "absolute",
    top: spacing[3],
    left: spacing[3],
    width: 42,
    height: 42,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)"
  },
  heroTopRight: {
    position: "absolute",
    top: spacing[3],
    right: spacing[3],
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  heroCounter: {
    borderRadius: radius.full,
    backgroundColor: "rgba(2,6,23,0.55)",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  heroSaveButton: {
    width: 42,
    height: 42,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)"
  },
  heroSaveButtonOn: {
    backgroundColor: colors.primary
  },
  heroOverlay: {
    position: "absolute",
    left: spacing[4],
    right: spacing[4],
    bottom: spacing[4],
    gap: spacing[2]
  },
  heroLocation: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1]
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2]
  },
  typePill: {
    alignSelf: "flex-start",
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  verifiedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1]
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2]
  },
  sectionTitleLeft: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  dayWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  dateFields: {
    flexDirection: "row",
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
    padding: spacing[2]
  },
  dateFieldsCompact: {
    gap: spacing[2],
    padding: spacing[1]
  },
  dateField: {
    flex: 1,
    minWidth: 0,
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3],
    ...shadows.card
  },
  dateFieldCompact: {
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[2]
  },
  dayChip: {
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  dayChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  availResult: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3]
  },
  availIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center"
  },
  availIconOk: {
    backgroundColor: colors.success
  },
  availIconNone: {
    backgroundColor: colors.mutedText
  },
  availOk: {
    borderColor: "#86efac",
    backgroundColor: "#dcfce7"
  },
  availNone: {
    borderColor: colors.border,
    backgroundColor: "#f1f5f9"
  },
  statGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: spacing[2]
  },
  statTile: {
    width: "48.5%",
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  statIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  layoutHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  layoutIconWrap: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  layoutEyebrow: {
    letterSpacing: 1.2
  },
  ownerBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    paddingHorizontal: spacing[2],
    paddingVertical: 4
  },
  ownerDot: {
    width: 6,
    height: 6,
    borderRadius: radius.full,
    backgroundColor: colors.success
  },
  floorRow: {
    marginTop: spacing[2],
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing[1]
  },
  floorPin: {
    width: 18,
    height: 18,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  floorToken: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: spacing[1],
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  chip: {
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  trustCard: {
    overflow: "hidden",
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    ...shadows.card
  },
  trustHero: {
    alignItems: "center",
    gap: spacing[2],
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[5]
  },
  trustHeroCompact: {
    gap: spacing[1],
    paddingVertical: spacing[2]
  },
  trustIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center"
  },
  trustEyebrow: {
    letterSpacing: 1.1
  },
  trustTitle: {
    textAlign: "center"
  },
  trustSteps: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: spacing[1],
    marginTop: spacing[1]
  },
  trustStepWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1]
  },
  trustStep: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    paddingHorizontal: spacing[2],
    paddingVertical: 5
  },
  trustStepLine: {
    width: 14,
    height: 1,
    backgroundColor: colors.brand[200]
  },
  trustInfoTile: {
    flexGrow: 1,
    flexBasis: "47%",
    minWidth: 0,
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing[3]
  },
  trustInfoTileWide: {
    flexBasis: "100%"
  },
  trustInfoLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1]
  },
  trustInfoLabelText: {
    textTransform: "uppercase",
    letterSpacing: 0.7
  },
  trustChecklist: {
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingBottom: spacing[4]
  },
  trustChecklistCompact: {
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingBottom: spacing[2]
  },
  trustChecklistToggle: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  trustChecklistChevron: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center"
  },
  trustChecklistGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  trustChecklistItem: {
    width: "48.5%",
    minWidth: 0,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  trustFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    paddingTop: spacing[1]
  },
  certificateButton: {
    marginHorizontal: spacing[4],
    marginBottom: spacing[4],
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[200],
    backgroundColor: colors.brand[50],
    padding: spacing[3]
  },
  certificateButtonCompact: {
    marginHorizontal: spacing[3],
    marginBottom: spacing[2],
    padding: spacing[2]
  },
  certificateButtonIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[200],
    alignItems: "center",
    justifyContent: "center"
  },
  certificateButtonIconCompact: {
    width: 34,
    height: 34
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(15, 23, 42, 0.42)"
  },
  certificateSheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.surface,
    padding: spacing[5],
    gap: spacing[3]
  },
  certificateSheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  certificateTitleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  certificateSheetIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[200],
    alignItems: "center",
    justifyContent: "center"
  },
  certificateContent: {
    gap: spacing[4],
    paddingTop: spacing[1]
  },
  modalCloseButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border
  },
  qrFrame: {
    alignSelf: "center",
    width: 210,
    height: 210,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3],
    ...shadows.card
  },
  qrImage: {
    width: "100%",
    height: "100%"
  },
  certificateFacts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[3]
  },
  certificateNote: {
    textAlign: "center",
    lineHeight: 18
  },
  includedHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    marginBottom: spacing[3]
  },
  includedIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center"
  },
  includedChevron: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center"
  },
  includedHint: {
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[2],
    paddingVertical: 5
  },
  includedScrollContent: {
    gap: spacing[2],
    paddingRight: spacing[4]
  },
  includedGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  offerGroup: {
    gap: spacing[2]
  },
  bookingCounts: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing[2]
  },
  bookingCountEndpoint: { maxWidth: "44%", flexShrink: 1 },
  bookingCountConnector: { flex: 1, minWidth: 12, alignItems: "center", justifyContent: "center" },
  bookingCountDot: { width: 8, height: 8, borderRadius: radius.full, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card },
  bedroomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  includedTile: {
    width: "48.5%",
    minHeight: 46,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  includedTileScroll: {
    width: 210
  },
  payRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
    paddingVertical: spacing[3]
  },
  payRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  payLogos: {
    flexShrink: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: spacing[2]
  },
  logoBadge: {
    height: 34,
    minWidth: 48,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing[2]
  },
  logoImg: {
    width: 40,
    height: 22
  },
  inlineNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1]
  },
  startingLabel: {
    letterSpacing: 1
  },
  startingNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2]
  },
  ruleRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  ruleLabel: {
    width: 84
  },
  timesRow: {
    flexDirection: "row",
    gap: spacing[3]
  },
  timeTile: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3]
  },
  ruleStatusRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  ruleBadge: {
    borderRadius: radius.full,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  ruleBadgeYes: {
    backgroundColor: "#dcfce7"
  },
  ruleBadgeNo: {
    backgroundColor: "#fee2e2"
  },
  ruleOther: {
    flex: 1,
    minWidth: 0,
    textAlign: "right"
  },
  starsRow: {
    flexDirection: "row",
    gap: 2
  },
  ratingHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  ratingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  ratingScore: {
    minWidth: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  ratingLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2],
    marginBottom: spacing[2]
  },
  progressTrack: {
    height: 8,
    borderRadius: radius.full,
    backgroundColor: "#e2e8f0",
    overflow: "hidden"
  },
  progressFill: {
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.primary
  },
  categoryDisplayRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  catResultRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  catResultLabel: {
    width: 92
  },
  catResultValue: {
    minWidth: 28,
    textAlign: "right"
  },
  categoriesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: spacing[3]
  },
  categoryCell: {
    width: "50%",
    minWidth: 0,
    gap: spacing[1],
    paddingRight: spacing[3]
  },
  categoryTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2]
  },
  categoryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: spacing[3]
  },
  categoryItem: {
    width: "50%",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: spacing[1],
    paddingRight: spacing[3]
  },
  reviewHead: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2]
  },
  reviewDots: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: spacing[1],
    marginTop: spacing[3]
  },
  reviewDot: {
    width: 6,
    height: 6,
    borderRadius: radius.full,
    backgroundColor: colors.border
  },
  reviewDotActive: {
    width: 18,
    backgroundColor: colors.primary
  },
  reviewerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1]
  },
  ownerResponse: {
    gap: spacing[1],
    borderLeftWidth: 2,
    borderLeftColor: colors.brand[200],
    paddingLeft: spacing[3],
    marginTop: spacing[1]
  },
  roomRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  roomHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2]
  },
  roomIndex: {
    color: colors.border
  },
  roomTitleRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  roomBeds: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2]
  },
  rowStart: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  roomFooter: {
    gap: spacing[3],
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing[3]
  },
  bookStrip: {
    gap: spacing[3],
    marginTop: spacing[1],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#f8fafc",
    padding: spacing[4]
  },
  bookRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  statusPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  statusHint: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  statusOk: {
    backgroundColor: "#dcfce7"
  },
  statusNone: {
    backgroundColor: "#e2e8f0"
  },
  roomFooterRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  roomPriceMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    flexWrap: "wrap"
  },
  roomAvailHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  roomAvailChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.full,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  roomAvailOk: {
    backgroundColor: "#dcfce7"
  },
  roomAvailNone: {
    backgroundColor: "#f1f5f9"
  },
  discountChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    backgroundColor: "#dcfce7",
    paddingHorizontal: spacing[2],
    paddingVertical: 2
  },
  noDiscountChip: {
    alignSelf: "flex-start",
    marginTop: spacing[1],
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[2],
    paddingVertical: 2
  },
  payBtn: {
    width: 132
  },
  amenityWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  amenityChip: {
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  locationCard: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  nearCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    overflow: "hidden"
  },
  nearRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[3] },
  nearLine: { borderTopWidth: 1, borderTopColor: colors.border },
  nearIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center"
  },
  nearKm: {
    minWidth: 52,
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "center",
    gap: 2,
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[2],
    paddingVertical: 4
  },
  nearExtras: { gap: spacing[2], paddingVertical: spacing[3] },
  nearChips: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  nearChip: {
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[3],
    paddingVertical: 4
  },
  back: {
    position: "absolute",
    left: spacing[4],
    width: 42,
    height: 42,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)"
  },
  reserveRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  reserveBtn: {
    flex: 1,
    maxWidth: 200
  }
});
