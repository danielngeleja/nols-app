import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ChevronRight, CreditCard, Route, Share2, Star } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Share, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AmountText, AppText, CustomerBottomNav, SafeScreen, StateView } from "../components";
import { RootStackParamList } from "../navigation/types";
import { CustomerTourBookingSummary, fetchCustomerTourBooking, fetchCustomerTourBookings, routeStops, tidyTourTitle } from "../tours";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "MyTours">;
type BucketFilter = "ALL" | "DRAFT" | "PAID_PACKAGES" | "ACTIVE_TIMELINE" | "COMPLETED";

const FILTERS: Array<{ key: BucketFilter; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "DRAFT", label: "To pay" },
  { key: "PAID_PACKAGES", label: "Ready" },
  { key: "ACTIVE_TIMELINE", label: "On trip" },
  { key: "COMPLETED", label: "Done" }
];

/** The four stops every trip passes; the card lights them up to where the booking is. */
const STEPS = ["Booked", "Paid", "Confirmed", "Trip"] as const;

function operatorName(item: CustomerTourBookingSummary) {
  const snap = item.operatorSnapshot || {};
  return String(snap.companyName || snap.operatorName || snap.name || "NoLSAF tour operator");
}

function bucketOf(item: CustomerTourBookingSummary) {
  return String(item.dashboardBucket || "").toUpperCase();
}

function isExpired(item: CustomerTourBookingSummary) {
  return bucketOf(item) === "DRAFT" && String(item.draftExpiryStatus || "").toUpperCase() === "EXPIRED";
}

function statusMeta(item: CustomerTourBookingSummary) {
  const bucket = bucketOf(item);
  const pay = String(item.paymentStatus || "").toUpperCase();
  if (isExpired(item)) return { label: "Expired", color: colors.danger, tint: "#fee2e2" };
  if (String(item.status || "").toUpperCase().includes("CANCEL")) return { label: "Cancelled", color: colors.danger, tint: "#fee2e2" };
  if (bucket === "COMPLETED") return { label: "Done", color: colors.success, tint: "#e9f7ef" };
  if (bucket === "ACTIVE_TIMELINE") return { label: "On trip", color: "#2563eb", tint: "#eaf2ff" };
  if (bucket === "PAID_PACKAGES" || pay === "PAID") return { label: "Ready", color: colors.primary, tint: colors.brand[50] };
  return { label: "To pay", color: colors.warningText, tint: colors.warningSurface };
}

/** How many stops are reached: 1 booked (pay next), 3 paid and confirmed, 4 on or past the trip. */
function stepOf(item: CustomerTourBookingSummary) {
  const bucket = bucketOf(item);
  if (bucket === "COMPLETED" || bucket === "ACTIVE_TIMELINE") return 4;
  if (bucket === "PAID_PACKAGES" || String(item.paymentStatus || "").toUpperCase() === "PAID") return 3;
  return 1;
}

/** "4-Day Tanzania Classic Safari" reads "Tanzania Classic Safari": the days already show below. */
function shortTitle(raw: string | null | undefined) {
  const tidy = tidyTourTitle(raw);
  return tidy.replace(/^\d+\s*-?\s*(days?|nights?)\s*[:\-–]?\s*/i, "").trim() || tidy;
}

function tripDays(item: CustomerTourBookingSummary) {
  const a = item.startDate ? new Date(item.startDate) : null;
  const b = item.endDate ? new Date(item.endDate) : null;
  if (a && b && !Number.isNaN(a.getTime()) && !Number.isNaN(b.getTime()) && b >= a) {
    return Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
  }
  const m = String(item.title || "").match(/(\d+)\s*-?\s*days?/i);
  return m ? Number(m[1]) : null;
}

function dateTile(value?: string | null) {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return { month: d.toLocaleDateString(undefined, { month: "short" }).toUpperCase(), day: String(d.getDate()) };
}

export function MyToursScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [items, setItems] = useState<CustomerTourBookingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<BucketFilter>("ALL");
  const [payingId, setPayingId] = useState<number | null>(null);

  const load = useCallback(async (mode: "initial" | "refresh" = "initial") => {
    if (!token) {
      setError("Please sign in to view your trips.");
      setLoading(false);
      return;
    }
    if (mode === "refresh") setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fetchCustomerTourBookings(token, { page: 1, pageSize: 30 });
      setItems(res.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load your trips.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(() => {
    const next = { ALL: items.length, DRAFT: 0, PAID_PACKAGES: 0, ACTIVE_TIMELINE: 0, COMPLETED: 0 };
    for (const item of items) {
      const key = bucketOf(item) as BucketFilter;
      if (key in next) next[key] += 1;
    }
    return next;
  }, [items]);

  const visible = filter === "ALL" ? items : items.filter((item) => bucketOf(item) === filter);

  const openPayment = useCallback(async (bookingId: number, ref?: string | null) => {
    if (!token || payingId) return;
    setPayingId(bookingId);
    try {
      const detail = await fetchCustomerTourBooking(token, ref || bookingId);
      const accessToken = String(detail.paymentResume?.paymentAccessToken || "");
      const tokenActive = String(detail.paymentResume?.paymentAccessTokenStatus || "").toUpperCase() === "ACTIVE";
      if (accessToken && tokenActive) {
        navigation.navigate("TourBookingPayment", { bookingId, accessToken });
        return;
      }
      Alert.alert("Payment expired", "This payment session has expired. Please book the package again.");
    } catch (err) {
      Alert.alert("Payment", err instanceof Error ? err.message : "Could not open secure payment.");
    } finally {
      setPayingId(null);
    }
  }, [navigation, payingId, token]);

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load("refresh")} tintColor={colors.primary} />}
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.head}>
            <AppText variant="titleSm" weight="bold">
              My trips
            </AppText>
            <AppText variant="caption" tone="soft">
              {loading ? "Loading" : `${items.length} ${items.length === 1 ? "booking" : "bookings"}`}
            </AppText>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.filterRail}>
            {FILTERS.map((item) => {
              const active = filter === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setFilter(item.key)}
                  style={({ pressed }) => [styles.chip, active && styles.chipOn, pressed && styles.pressed]}
                >
                  <AppText variant="caption" weight="semiBold" tone={active ? "inverse" : "default"}>
                    {item.label}
                  </AppText>
                  <AppText variant="caption" style={active ? styles.chipCountOn : styles.chipCount}>
                    {summary[item.key]}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.primary} />
              <AppText variant="caption" tone="muted">
                Loading your trips...
              </AppText>
            </View>
          ) : error ? (
            <StateView title="Could not load trips" message={error} actionLabel="Try again" onAction={() => load()} />
          ) : visible.length === 0 ? (
            <StateView
              title="No trips here"
              message={filter === "ALL" ? "Book a tour package first, then follow it here." : "Nothing in this status yet."}
              actionLabel="Browse packages"
              onAction={() => navigation.navigate("TourPackages")}
            />
          ) : (
            <View style={styles.list}>
              {visible.map((item) => (
                <TripCard
                  key={item.id}
                  item={item}
                  onOpen={() => navigation.navigate("TourDetail", { id: item.id, ref: item.tourReference })}
                  onBookAgain={() => navigation.navigate("TourPackages")}
                  onPay={() => openPayment(item.id, item.tourReference)}
                  paying={payingId === item.id}
                />
              ))}
            </View>
          )}
        </ScrollView>
      </SafeScreen>

      <CustomerBottomNav active="MyBookings" />
    </View>
  );
}

/**
 * One booking, read at a glance: a date tile, the trip and who runs it, its route, a four
 * step progress line, and one action that fits where the booking is.
 */
function TripCard({
  item,
  onOpen,
  onPay,
  onBookAgain,
  paying
}: {
  item: CustomerTourBookingSummary;
  onOpen: () => void;
  onPay: () => void;
  onBookAgain: () => void;
  paying?: boolean;
}) {
  const meta = statusMeta(item);
  const expired = isExpired(item);
  const draft = bucketOf(item) === "DRAFT";
  const done = bucketOf(item) === "COMPLETED";
  const step = stepOf(item);
  const tile = dateTile(item.startDate);
  const stops = routeStops(item.destination).slice(0, 4);
  const days = tripDays(item);
  const pax = Number(item.travelerCount || 1);
  const amount = Number(item.grossAmount || 0);
  const ratingCount = Number(item.timelineRatingSummary?.totalRatings || 0);
  const ratingAverage = Number(item.timelineRatingSummary?.averageRating || 0);
  const facts = [days ? `${days} ${days === 1 ? "day" : "days"}` : null, `${pax} ${pax === 1 ? "traveller" : "travellers"}`].filter(Boolean).join(" · ");

  const recommend = () => {
    const title = shortTitle(item.title);
    const where = item.destination ? ` in ${item.destination}` : "";
    Share.share({
      message: `I completed ${title}${where} with ${operatorName(item)} on NoLSAF. I recommend checking their approved tour packages.`
    }).catch(() => undefined);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${shortTitle(item.title)}, ${meta.label}`}
      onPress={expired ? onBookAgain : draft ? onPay : onOpen}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <View style={styles.dateTile}>
          <View style={styles.dateMonth}>
            <AppText variant="caption" weight="bold" tone="inverse" style={styles.dateMonthText}>
              {tile ? tile.month : "DATE"}
            </AppText>
          </View>
          <AppText variant="bodySmall" weight="bold" style={styles.dateDay}>
            {tile ? tile.day : "?"}
          </AppText>
        </View>
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
            {shortTitle(item.title)}
          </AppText>
          <AppText variant="caption" tone="soft" numberOfLines={1}>
            {operatorName(item)}
          </AppText>
        </View>
        <View style={[styles.status, { backgroundColor: meta.tint }]}>
          <AppText variant="caption" weight="semiBold" style={[styles.statusText, { color: meta.color }]}>
            {meta.label}
          </AppText>
        </View>
      </View>

      {stops.length ? (
        <View style={styles.route}>
          <Route color={colors.primary} size={13} />
          <AppText variant="caption" numberOfLines={1} style={styles.flex}>
            {stops.join(" › ")}
          </AppText>
        </View>
      ) : null}
      <AppText variant="caption" tone="soft" style={styles.facts}>
        {facts}
      </AppText>

      {!expired && meta.label !== "Cancelled" ? (
        <View style={styles.steps}>
          {STEPS.map((label, i) => {
            const reached = i < step;
            // Amber marks the one stop that waits on the traveller: paying.
            const now = step === 1 && i === 1;
            return (
              <View key={label} style={styles.stepWrap}>
                {i > 0 ? <View style={[styles.stepLine, i < step && styles.stepLineOn]} /> : null}
                <View style={styles.stepNode}>
                  <View style={[styles.stepDot, reached && styles.stepDotOn, now && styles.stepDotNow]} />
                  <AppText variant="caption" numberOfLines={1} style={[styles.stepLabel, now && styles.stepLabelNow]}>
                    {i === 1 && step <= 1 ? "Pay" : label}
                  </AppText>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={styles.foot}>
        <View style={styles.flex}>
          <AppText variant="caption" tone="soft" style={styles.footLabel}>
            {draft ? "Total" : "Paid"}
          </AppText>
          {amount > 0 ? (
            <AmountText amount={amount} currency={item.currency || "USD"} variant="bodySmall" weight="bold" tone="primary" />
          ) : (
            <AppText variant="caption" weight="semiBold" tone="muted">
              Amount pending
            </AppText>
          )}
        </View>
        {expired ? (
          <Pressable accessibilityRole="button" onPress={onBookAgain} style={styles.linkBtn} hitSlop={6}>
            <AppText variant="caption" weight="bold" tone="primary">
              Book again
            </AppText>
            <ChevronRight color={colors.primary} size={14} />
          </Pressable>
        ) : draft ? (
          <Pressable accessibilityRole="button" onPress={onPay} disabled={paying} style={({ pressed }) => [styles.payBtn, pressed && styles.pressed]}>
            {paying ? <ActivityIndicator color={colors.white} size="small" /> : <CreditCard color={colors.white} size={14} />}
            <AppText variant="caption" weight="bold" tone="inverse">
              Pay now
            </AppText>
          </Pressable>
        ) : done ? (
          <View style={styles.doneActions}>
            {ratingCount ? (
              <View style={styles.rating}>
                <Star color="#d97706" fill="#f59e0b" size={11} />
                <AppText variant="caption" weight="semiBold">
                  {ratingAverage.toFixed(1)}
                </AppText>
              </View>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel="Recommend this trip" onPress={recommend} style={styles.iconBtn} hitSlop={6}>
              <Share2 color={colors.primary} size={14} />
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onOpen} style={styles.linkBtn} hitSlop={6}>
              <AppText variant="caption" weight="bold" tone="primary">
                View record
              </AppText>
              <ChevronRight color={colors.primary} size={14} />
            </Pressable>
          </View>
        ) : (
          <Pressable accessibilityRole="button" onPress={onOpen} style={styles.linkBtn} hitSlop={6}>
            <AppText variant="caption" weight="bold" tone="primary">
              {bucketOf(item) === "ACTIVE_TIMELINE" ? "Follow the trip" : "Voucher and meetup"}
            </AppText>
            <ChevronRight color={colors.primary} size={14} />
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  screen: { paddingBottom: 0 },
  scrollContent: { paddingBottom: spacing[10], gap: spacing[3] },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.92 },
  head: { gap: 1, paddingTop: spacing[1] },
  bleed: { marginHorizontal: -spacing[4] },
  filterRail: { gap: spacing[2], paddingHorizontal: spacing[4] },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: 6
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipCount: { color: colors.softText },
  chipCountOn: { color: colors.brand[100] },
  center: { alignItems: "center", justifyContent: "center", gap: spacing[3], paddingVertical: spacing[8] },
  list: { gap: spacing[3] },

  card: {
    gap: spacing[2],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[2] + 2 },
  dateTile: { width: 42, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, overflow: "hidden", alignItems: "center" },
  dateMonth: { alignSelf: "stretch", alignItems: "center", backgroundColor: colors.primary, paddingVertical: 1 },
  dateMonthText: { fontSize: 9, lineHeight: 12, letterSpacing: 0.5 },
  dateDay: { paddingVertical: 2 },
  status: { borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 2 },
  statusText: { fontSize: 10.5, lineHeight: 14 },
  route: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  facts: { marginTop: -4, paddingLeft: 19 },

  steps: { flexDirection: "row", alignItems: "flex-start", marginTop: 2 },
  stepWrap: { flex: 1, flexDirection: "row", alignItems: "flex-start" },
  stepLine: { position: "absolute", left: "-50%", right: "50%", top: 6, height: 2, backgroundColor: colors.border },
  stepLineOn: { backgroundColor: colors.primary },
  stepNode: { flex: 1, alignItems: "center", gap: 3 },
  stepDot: { width: 14, height: 14, borderRadius: radius.full, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.white },
  stepDotOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  stepDotNow: { borderColor: colors.warning, backgroundColor: colors.warningSurface },
  stepLabel: { fontSize: 10, lineHeight: 13, color: colors.softText },
  stepLabelNow: { color: colors.warningText, fontWeight: "600" },

  foot: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing[2],
    marginTop: 2
  },
  footLabel: { fontSize: 10, lineHeight: 13 },
  payBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing[3],
    paddingVertical: 7
  },
  linkBtn: { flexDirection: "row", alignItems: "center", gap: 2 },
  doneActions: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  rating: { flexDirection: "row", alignItems: "center", gap: 3 },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  }
});
