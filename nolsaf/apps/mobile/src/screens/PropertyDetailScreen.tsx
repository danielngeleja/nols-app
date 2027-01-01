import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import {
  ArrowLeft,
  Bookmark,
  BadgeCheck,
  BedDouble,
  CheckCircle2,
  ChevronRight,
  Cigarette,
  Clock3,
  CreditCard,
  ExternalLink,
  Images,
  Landmark,
  Layers,
  MapPin,
  PawPrint,
  ShieldCheck,
  Star,
  UtensilsCrossed,
  Wallet,
  XCircle
} from "lucide-react-native";
import { type RefObject, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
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
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { useAuth } from "../auth";
import { StayDates } from "../components/StayDates";
import { BedroomPlan, RoomBeds } from "../components/BedroomPlan";
import { BuildingFloors } from "../components/BuildingFloors";
import { NearbyRoad } from "../components/NearbyRoad";
import { StayFactsLine } from "../components/StayFactsLine";
import { StayWays } from "../components/StayWays";
import { StayOffersCard } from "../components/StayOffersCard";
import { LongStayPropertyContent } from "../components/LongStayPropertyContent";
import { LeaseSizes } from "../components/LeaseMoments";
import { LongStayEnquiryActions } from "../components/LongStayEnquiryActions";
import { PropertyDescriptionBlock } from "../components/PropertyDescriptionBlock";
import { stayDateWindow } from "../properties/longStayDates";
import {
  LoadProblem,
  PageLoading,
  RoomAmenities,
  AppButton,
  AppCard,
  AppStack,
  AppText,
  BottomActionBar,
  CalendarRangeSheet,
  LocationMapCard,
  ReviewSheet,
  StayBookingBar,
  StayPrice,
  StayTrustCard
} from "../components";
import { EventMarkLine } from "../components/event/EventMarkLine";
import { homeFurnishing } from "../properties/furnishing";
import { noteStayOpened } from "../events/visit";
import { leaseOf, leaseOffers, leasePhotos, leaseRules } from "../properties/monthlyHome";
import { building } from "../properties/building";
import { stayFacts } from "../properties/stayFacts";
import { sleepWords } from "../properties/sleeping";
import { placeName } from "../properties/placeWords";
import { sameText } from "../properties/textBlocks";
import { kindOfType } from "../properties/stayFilters";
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
import { colors, radius, shadows, spacing } from "../theme";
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

function todayYmd(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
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
          method: "Listing review",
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
  onOpenCertificate
}: {
  record?: PublicPropertyDetail["physicalVerification"];
  onOpenCertificate: (verificationUrl: string) => void;
}) {
  const [certificateVisible, setCertificateVisible] = useState(false);
  const verifiedBy = record?.verifiedBy?.trim();
  const verifiedAt = formatVerificationDate(record?.verifiedAt);
  if (!record) return null;

  return (
    <>
      <StayTrustCard
        pending={record.status === "PENDING"}
        checklist={record.checklist}
        checkedOn={verifiedAt}
        onCertificate={record.verificationUrl || record.qrCodeDataUrl ? () => setCertificateVisible(true) : undefined}
      />

      <VerificationCertificateModal
        visible={certificateVisible}
        record={record}
        verifiedBy={verifiedBy}
        verifiedAt={verifiedAt}
        onClose={() => setCertificateVisible(false)}
        onOpenCertificate={onOpenCertificate}
      />
    </>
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

export function PropertyDetailScreen({ navigation, route }: Props) {
  const { width, height } = useWindowDimensions();
  const compactLandscape = width > height && height < 600;
  const { token } = useAuth();
  const { savedIds, toggleSave } = useSavedProperties(token);
  const { id: given, slug, startBooking } = route.params;
  const bookingPromptShown = useRef(false);
  const [detail, setDetail] = useState<PublicPropertyDetail | null>(null);
  // A card without the id (an event's place) learns it from the stay itself; 0 until then.
  const id = given ?? detail?.id ?? 0;
  const [commission, setCommission] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [availRooms, setAvailRooms] = useState<number | null | undefined>(undefined);
  const [availLoading, setAvailLoading] = useState(false);
  const newestDates = useRef(0);
  const page = useRef<ScrollView>(null);
  const pageTop = useRef<View>(null);
  const checkCard = useRef<View>(null);
  const datesCard = useRef<View>(null);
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
        checkOut: checkOut || null,
        eventSlug: route.params.eventSlug
      });
    },
    [token, navigation, id, slug, detail?.slug, detail?.title, checkIn, checkOut, route.params.eventSlug]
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
      if (!token || !id) return undefined;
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
    if (!id) return;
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

  function scrollToCard(card: RefObject<View | null>) {
    // Both are measured on the screen, so what lies between them never matters.
    pageTop.current?.measureInWindow((_x, top) => {
      card.current?.measureInWindow((_cx, y) => page.current?.scrollTo({ y: Math.max(0, y - top - spacing[4]), animated: true }));
    });
  }

  async function applyDates(ci: string, co: string) {
    setCheckIn(ci);
    setCheckOut(co);
    setCalendarVisible(false);
    // Days are touched quickly; only the answer for the last ones counts.
    const turn = ++newestDates.current;
    setAvailLoading(true);
    setAvailRooms(undefined);
    let left: number | null = null;
    try {
      left = (await fetchAvailabilityRange(id, ci, co)).items[0]?.roomsAvailable ?? null;
    } catch {
      // Shown as "could not check", with a way to try again.
    }
    if (turn !== newestDates.current) return;
    setAvailRooms(left);
    setAvailLoading(false);
  }

  // Dates chosen on the list are already chosen here.
  useEffect(() => {
    if (id && route.params.checkIn && route.params.checkOut) void applyDates(route.params.checkIn, route.params.checkOut);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const [leaseRoom, setLeaseRoom] = useState<string | null>(null);
  const [byMonth, setByMonth] = useState(Boolean(route.params.monthly));
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, sysCommission] = await Promise.all([fetchPropertyDetail(slug || (given ?? 0)), fetchSystemCommission()]);
      setDetail(data);
      if (data.slug || slug) void noteStayOpened(data.slug || slug!, token);
      setCommission(getPropertyCommission(data.services, sysCommission));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load this stay.");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [given, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!startBooking || !detail || detail.rentalMode === "LONG_STAY" || route.params.monthly || bookingPromptShown.current) return;
    bookingPromptShown.current = true;
    if (!route.params.checkIn || !route.params.checkOut) return setCalendarVisible(true);
    // The nights are already chosen, so the page opens at them, with the rooms under.
    const settle = setTimeout(() => scrollToCard(datesCard), 450);
    return () => clearTimeout(settle);
  }, [detail, route.params.checkIn, route.params.checkOut, route.params.monthly, startBooking]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  if (loading) {
    return (
      <View style={styles.center}>
        <PageLoading label="Loading stay" />
      </View>
    );
  }

  if (error || !detail) {
    return (
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        <FloatingBack onPress={() => navigation.goBack()} top={0} />
        <View style={styles.center}>
          <LoadProblem what="This stay" message={error ?? "Unknown error"} onRetry={load} />
        </View>
      </SafeAreaView>
    );
  }

  const lease = leaseOf(detail, byMonth, leaseRoom);
  const location = [
    detail.locationPrecision === "EXACT" ? detail.street : null,
    detail.ward,
    detail.district,
    detail.regionName,
    detail.country
  ].map((part) => placeName(part ?? "")).filter((part, i, all) => part && all.indexOf(part) === i).join(", ");
  const parsed = parsePropertyServices(detail.services);
  // Closest first; "near airport" style labels already shown as a named place are not repeated.
  const nearKey = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const nearbyExtras = Array.from(new Set(parsed.nearby.map(labelize))).filter(
    (label) => !parsed.nearbyFacilities.some((f) => [f.type, f.name].some((v) => v && nearKey(v).includes(nearKey(label))))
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

  // Offered both ways: the visitor chooses at the top of the page, whichever list they came from.
  const waysFrom = detail.rentalMode !== "LONG_STAY" ? detail.monthly : null;
  const ways = waysFrom ? (
    <StayWays
      monthly={byMonth}
      onChange={setByMonth}
      night={grossBasePrice != null ? { amount: grossBasePrice, currency: detail.currency || "TZS" } : null}
      month={{ amount: lease?.terms.monthlyRent ?? waysFrom.monthlyRent, currency: waysFrom.currency }}
    />
  ) : null;

  if (lease) {
    const { terms, roomCode, options } = lease;
    const availableFrom = terms.availableFrom;
    const window = availableFrom ? stayDateWindow(availableFrom) : null;
    const property = detail.slug || slug;
    const unit = roomCode ? normalizedRooms.find((room) => room.sourceCode === roomCode) : undefined;
    const furnishing = homeFurnishing(rooms, terms.furnished, roomCode, terms.residencyRules?.monthlyAmenities);
    const photos = leasePhotos(detail, terms, roomCode);
    const offers = leaseOffers(detail, terms, roomCode, amenities);
    // One unit of a building is described by itself, not by the building's totals.
    const home = { ...detail, longStay: terms, ...(unit ? { totalBedrooms: unit.bedrooms.length || null, totalBathrooms: null, maxGuests: unit.maxGuestsPerUnit ?? null } : {}) };
    return (
      <SafeAreaView style={styles.root} edges={["top", "left", "right", "bottom"]}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
          <HeroGallery
            key={roomCode ?? "home"}
            images={photos.images}
            roomsSpec={detail.roomsSpec}
            homePhotoAreas={photos.areas}
            title={detail.title}
            location={location}
            onBack={() => navigation.goBack()}
          />
          <View style={[styles.body, compactLandscape && styles.bodyCompact]}>
            {ways ? <View style={styles.ways}>{ways}</View> : null}
            <LongStayPropertyContent
              property={home}
              roomCode={roomCode}
              furnishing={furnishing}
              unitPicker={options.length > 1 ? (
                <LeaseSizes options={options} value={roomCode} onChange={setLeaseRoom} />
              ) : null}
              room={unit ?? normalizedRooms.find((room) => room.bookingMode === "ENTIRE_UNIT") ?? normalizedRooms[0]}
              amenities={offers}
              includedServices={includedServices.filter((item) => offers.includes(item))}
              houseRules={leaseRules(detail, terms, houseRules)}
              reservationAction={terms.open && !terms.reserved && property && availableFrom && window && window.first <= window.last ? (
                <AppButton
                  title={token ? "Choose move-in" : "Sign in to reserve"}
                  onPress={() => token
                    ? navigation.navigate("LongStayReservation", { property, title: detail.title, availableFrom, minTermMonths: terms.minTermMonths, maxTermMonths: terms.maxTermMonths, roomCode, brings: furnishing?.lists?.brings ?? undefined })
                    : navigation.navigate("Login")}
                />
              ) : null}
              enquiryActions={property && terms.open ? (
                <LongStayEnquiryActions key={property} token={token} property={property} onSignIn={() => navigation.navigate("Login")} />
              ) : null}
              closedNote={terms.open ? null : terms.inspectionReport?.status && terms.inspectionReport.status !== "PASSED"
                ? { title: "We check this home first.", detail: "After that you can visit, ask and book." }
                : { title: "This home is paused for now.", detail: "Visits, questions and booking are closed." }}
              location={location || (detail.latitude != null && detail.longitude != null) ? (
                <Section title="Neighbourhood" icon={<MapPin color={colors.primary} size={18} />}>
                  <LocationMapCard latitude={detail.latitude} longitude={detail.longitude} address={location}
                    precision={detail.locationPrecision} radiusMeters={detail.locationRadiusMeters} />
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
  const check = !verificationRecord ? "none" : verificationRecord.status === "PENDING" ? "pending" : "checked";
  const facts = stayFacts({
    type: detail.type,
    style: bookingStyle,
    bedrooms: entireUnit ? [bedroomCount] : normalizedRooms.map((room) => room.bedrooms.length),
    bathrooms: bathroomCount,
    guests: guestCapacity,
    total: unitsListing ? totalUnits : roomCount,
    roomTypes: rooms.length,
    check
  });

  const floors = building({
    style: bookingStyle,
    rooms: Array.isArray(detail.roomsSpec) ? detail.roomsSpec : [],
    buildingType: detail.buildingType,
    totalFloors: detail.totalFloors,
    bedrooms: bedroomCount,
    bathrooms: detail.totalBathrooms
  });

  function showCheck() {
    scrollToCard(checkCard);
  }

  return (
    <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
      <ScrollView ref={page} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <View ref={pageTop} collapsable={false} />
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
            {ways}
            <StayFactsLine facts={facts} check={check} hotel={kindOfType(detail.type) !== "HOMES"} onCheck={verificationRecord ? showCheck : undefined} />

            {detail.description ? (
              <PropertyDescriptionBlock key={`words-${detail.id}`} description={detail.description} />
            ) : null}

            {entireUnit && normalizedRooms.length > 0 ? <Section title="The entire place" icon={<BedDouble color={colors.primary} size={18} />}>
              {normalizedRooms.map((room, index) => <RoomCard
                key={room.sourceCode || index}
                room={room}
                wholePlace
                commission={commission}
                currency={detail.currency || "TZS"}
                propertyId={detail.id}
                placeText={detail.description}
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

            {verificationRecord ? (
              <View ref={checkCard} collapsable={false}>
                <PhysicalVerificationCard record={verificationRecord} onOpenCertificate={openCertificate} />
              </View>
            ) : null}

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

            {detail.rentalMode === "LONG_STAY" ? null : <EventMarkLine propertyId={detail.id} checkIn={checkIn} checkOut={checkOut}
              onNights={(nights) => { if (nights) void applyDates(nights.checkIn, nights.checkOut); scrollToCard(datesCard); }}
              onOpen={(event) => navigation.navigate("Event", { slug: event }, { pop: true })} />}

            <View ref={datesCard} collapsable={false}>
              <StayDates today={todayYmd()} checkIn={checkIn} checkOut={checkOut} loading={availLoading} left={availRooms}
                sells={entireUnit ? "place" : unitsListing ? "unit" : "room"} onDates={applyDates} onCalendar={() => setCalendarVisible(true)} />
            </View>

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
                      room={nr}
                      wholePlace={entireUnit}
                      commission={commission}
                      currency={detail.currency || "TZS"}
                      propertyId={detail.id}
                      placeText={detail.description}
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
            {floors ? <BuildingFloors key={`floors-${detail.id}`} building={floors} thing={entireUnit ? "bedroom" : unitsListing ? "unit" : "room"} /> : null}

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
            <NearbyRoad places={parsed.nearbyFacilities} alsoClose={nearbyExtras} />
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
            <AppText variant="bodySmall" tone="inverse" numberOfLines={2} style={styles.flex}>
              {location.replace(/, Tanzania$/, "")}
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
  // An empty box says nothing: it shows from the first review on.
  if (loading || (stats && !count)) return null;
  const categories = REVIEW_CATEGORIES.flatMap(({ key, label }) => {
    const rating = stats?.categoryAverages?.[key];
    return rating != null ? [{ key, label, rating }] : [];
  });
  return (
    <AppCard>
      <Section title="Guest reviews" icon={<Star color={colors.primary} size={18} />}>
        {!stats ? (
          <AppText variant="bodySmall" tone="muted">Reviews are temporarily unavailable.</AppText>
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
  room,
  wholePlace,
  commission,
  currency,
  propertyId,
  placeText,
  checkIn,
  checkOut,
  onPickDates,
  onBook
}: {
  room: NormalizedRoom;
  wholePlace: boolean;
  commission: number;
  currency: string;
  propertyId: number;
  /** The place's own description, so a room never repeats it. */
  placeText: string | null | undefined;
  checkIn: string;
  checkOut: string;
  onPickDates: () => void;
  onBook: () => void;
}) {
  const [roomAvail, setRoomAvail] = useState<number | null | undefined>(undefined);
  const [roomAvailLoading, setRoomAvailLoading] = useState(false);
  const [asks, setAsks] = useState(0);

  useEffect(() => {
    if (!checkIn || !checkOut) {
      setRoomAvail(undefined);
      setRoomAvailLoading(false);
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
  }, [propertyId, checkIn, checkOut, room.sourceCode, room.roomType, asks]);

  const floorChip = formatFloors(room.floors);
  const entireUnit = wholePlace;
  // One type of several separate units: a whole place, sold by its count.
  const separateUnit = room.unitStyle === "UNIT";
  const bedrooms = entireUnit || separateUnit ? room.bedrooms : [];
  const sleeps = sleepWords(room.maxGuestsPerUnit, bedrooms.length, entireUnit || separateUnit);

  return (
    <AppCard>
      <AppStack gap={3}>
        <View style={styles.roomHead}>
          <View style={styles.flex}>
            <AppText variant="titleSm" weight="bold" numberOfLines={2}>
              {entireUnit && !separateUnit ? `Entire ${labelize(room.roomType)}` : labelize(room.roomType)}
            </AppText>
            {sleeps ? <AppText variant="label" tone="muted">{sleeps}</AppText> : null}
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
            <AppText variant="caption" tone="muted" style={styles.likeThis}>{room.roomsCount === 1 ? "Only one" : `${room.roomsCount} like this`}</AppText>
          ) : null}
        </View>

        {room.description && !sameText(room.description, placeText) ? <PropertyDescriptionBlock bare description={room.description} /> : null}

        {bedrooms.length ? <BedroomPlan bedrooms={bedrooms} /> : <RoomBeds summary={room.bedsSummary} />}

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

        <StayBookingBar
          checkIn={checkIn}
          checkOut={checkOut}
          left={roomAvail}
          loading={roomAvailLoading}
          pricePerNight={room.pricePerNight != null ? priceWithCommission(room.pricePerNight, commission) : null}
          currency={currency}
          sells={entireUnit ? "place" : separateUnit ? "unit" : "room"}
          discount={room.discountLabel}
          onPickDates={onPickDates}
          onRetry={() => setAsks((count) => count + 1)}
          onBook={onBook}
        />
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
  ways: { marginBottom: spacing[4] },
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
  layoutEyebrow: {
    letterSpacing: 1.2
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
  likeThis: { flexShrink: 0, marginTop: 4 },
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
  roomFooterRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: spacing[3]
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
