import { AppButton, AppInput, AppText, StateView, colors, radius, spacing } from "@nolsaf/native-ui";
import { ArrowRight, ArrowUpRight, ArrowUpDown, CalendarCheck, CalendarDays, CheckCircle2, ChevronRight, LogIn, LogOut, RefreshCw, ScanLine, Search, Star, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../auth";
import { OwnerBooking, OwnerBookingLane, bookingCode, confirmOwnerCheckout, formatTzs, guestName, guestPhone, nightsBetween, normalizedStatus, propertyTitle } from "../ownerBookings";
import { bookingStayLabel, bookingStatusLabel, loadBookingWorkspace, recordedOwnerAmount } from "../ownerBookings/bookingWorkspace";
type OwnerBookingsScreenProps = { onOpenValidate: () => void };
const LANES: { key: OwnerBookingLane; label: string; heading: string; scope: string; empty: string }[] = [
  { key: "recent", label: "Latest", heading: "Latest bookings", scope: "Recent booking records", empty: "No recent bookings" },
  { key: "checkedIn", label: "In house", heading: "Guests in house", scope: "Currently checked-in stays", empty: "No guests in house" },
  { key: "checkoutDue", label: "Departures", heading: "Departure desk", scope: "Upcoming and overdue checkouts", empty: "No departures due" },
  { key: "checkedOut", label: "History", heading: "Completed stays", scope: "Recorded guest checkouts", empty: "No completed stays" },
  { key: "all", label: "All stays", heading: "Booking records", scope: "Reporting window · past and next 180 days", empty: "No stays in this period" }
];
const SORTS = [{key:"date_desc",label:"Newest check-in"},{key:"date_asc",label:"Oldest check-in"},{key:"amount_desc",label:"Highest owner amount"},{key:"amount_asc",label:"Lowest owner amount"}] as const;

export function OwnerBookingsScreen({ onOpenValidate }: OwnerBookingsScreenProps) {
  const { token } = useAuth();
  const insets = useSafeAreaInsets();
  const [lane, setLane] = useState<OwnerBookingLane>("recent");
  const [workspace, setWorkspace] = useState<Awaited<ReturnType<typeof loadBookingWorkspace>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [checkoutTarget, setCheckoutTarget] = useState<OwnerBooking | null>(null);
  const [detailBooking, setDetailBooking] = useState<OwnerBooking | null>(null);
  const [sortKey, setSortKey] = useState<"date_desc" | "date_asc" | "amount_desc" | "amount_asc">("date_desc");
  const [showSort, setShowSort] = useState(false);
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [agree, setAgree] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const loadId = useRef(0);
  const checkingOut = useRef(false);
  const load = useCallback(async (silent = false) => {
    const request = ++loadId.current;
    silent ? setRefreshing(true) : setLoading(true);
    try {
      const data = await loadBookingWorkspace(token);
      if (request === loadId.current) setWorkspace(data);
    } finally { if (request === loadId.current) { setLoading(false); setRefreshing(false); } }
  }, [token]);
  useEffect(() => {
    setWorkspace(null); void load();
    const subscription = AppState.addEventListener("change", state => { if (state === "active" && !checkingOut.current) void load(true); });
    return () => { ++loadId.current; subscription.remove(); };
  }, [load]);
  const bookings = workspace?.lanes[lane];
  const error = workspace?.errors[lane];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = (bookings || []).filter(b => !q || [guestName(b), guestPhone(b), propertyTitle(b), bookingCode(b), b.bookingReference, b.roomType, b.roomCode, b.status].join(" ").toLowerCase().includes(q));
    return items.sort((a, b) => {
      if (sortKey.startsWith("amount")) {
        const av = recordedOwnerAmount(a), bv = recordedOwnerAmount(b);
        if (av === null) return bv === null ? 0 : 1;
        if (bv === null) return -1;
        return sortKey === "amount_desc" ? bv - av : av - bv;
      }
      const av = Date.parse(a.checkIn || ""), bv = Date.parse(b.checkIn || "");
      if (!Number.isFinite(av)) return Number.isFinite(bv) ? 1 : 0;
      if (!Number.isFinite(bv)) return -1;
      return sortKey === "date_desc" ? bv - av : av - bv;
    });
  }, [bookings, query, sortKey]);
  const laneInfo = LANES.find(item => item.key === lane)!;
  const count = (key: OwnerBookingLane) => workspace?.lanes[key]?.length ?? "—";
  const openCheckout = (booking: OwnerBooking) => { setCheckoutTarget(booking); setRating(0); setFeedback(""); setAgree(false); setCheckoutError(null); };
  const submitCheckout = async () => {
    if (!checkoutTarget || checkingOut.current || rating < 1 || !agree) return;
    checkingOut.current = true; setCheckoutLoading(true); setCheckoutError(null);
    try { await confirmOwnerCheckout({ token, bookingId: checkoutTarget.id, rating, feedback }); setCheckoutTarget(null); await load(true); }
    catch (error) { setCheckoutError(error instanceof Error ? error.message : "Could not confirm checkout."); }
    finally { checkingOut.current = false; setCheckoutLoading(false); }
  };
  return <View style={styles.root}>
    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} />}>
      <View style={styles.pageHeader}>
        <View style={styles.flex}><AppText variant="caption" weight="semiBold" style={styles.eyebrow}>FRONT DESK</AppText><AppText variant="title" weight="bold" style={styles.pageTitle}>Bookings</AppText></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh bookings" disabled={loading || refreshing} onPress={() => void load(true)} style={styles.refreshButton}>{refreshing ? <ActivityIndicator size="small" color={colors.primary} /> : <RefreshCw size={19} color={colors.primary} />}</Pressable>
      </View>
      <View style={styles.frontDesk}>
        <Pressable accessibilityRole="button" accessibilityLabel="Check in a guest" onPress={onOpenValidate} style={({ pressed }) => [styles.arrivalAction, pressed && styles.pressed]}>
          <View style={styles.scanIcon}><ScanLine size={25} color={colors.onHeroSoft} strokeWidth={1.6} /></View>
          <View style={styles.flex}><AppText variant="titleSm" weight="bold" tone="inverse">Check in a guest</AppText><AppText variant="caption" style={styles.arrivalHint}>Scan a receipt or enter a booking code</AppText></View><ArrowUpRight size={20} color={colors.onHeroSoft} />
        </Pressable>
        <View style={styles.operations}>
          <Pressable accessibilityRole="button" accessibilityLabel="View in-house bookings" onPress={() => setLane("checkedIn")} style={styles.operation}>
            <LogIn size={17} color={colors.primary} /><View style={styles.flex}><AppText variant="caption" tone="muted">In house</AppText><AppText variant="titleSm" weight="bold">{count("checkedIn")}</AppText></View>
          </Pressable>
          <View style={styles.operationDivider} />
          <Pressable accessibilityRole="button" accessibilityLabel="View departures due" onPress={() => setLane("checkoutDue")} style={styles.operation}>
            <LogOut size={17} color={colors.warning} /><View style={styles.flex}><AppText variant="caption" tone="muted">Departure due</AppText><AppText variant="titleSm" weight="bold">{count("checkoutDue")}</AppText></View>
          </Pressable>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.lanes}>
        {LANES.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={`${item.label} bookings`} accessibilityState={{ selected: lane === item.key }} onPress={() => setLane(item.key)} style={[styles.lane, lane === item.key && styles.laneActive]}><AppText variant="bodySmall" weight={lane === item.key ? "bold" : "medium"} tone={lane === item.key ? "primary" : "muted"}>{item.label}</AppText></Pressable>)}
      </ScrollView>
      <View style={styles.searchRow}>
        <View style={styles.searchBar}><Search size={17} color={colors.softText} /><TextInput value={query} onChangeText={setQuery} accessibilityLabel="Search bookings" placeholder="Guest, property or reference" placeholderTextColor={colors.softText} style={styles.searchInput} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" /></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Sort bookings" accessibilityState={{ expanded: showSort }} onPress={() => setShowSort(v => !v)} style={[styles.sortButton, showSort && styles.sortButtonActive]}><ArrowUpDown size={18} color={showSort ? colors.white : colors.primary} /></Pressable>
      </View>
      <View style={styles.ledgerHeader}>
        <View style={styles.ledgerTitleRow}><AppText variant="body" weight="bold" style={styles.flex}>{laneInfo.heading}</AppText><View style={styles.resultCount}><AppText variant="caption" weight="semiBold" tone="primary">{loading ? "…" : bookings ? `${filtered.length} ${filtered.length === 1 ? "stay" : "stays"}` : "—"}</AppText></View></View>
        <AppText variant="caption" tone="muted" style={styles.ledgerScope}>{query ? `Search results · ${laneInfo.scope}` : laneInfo.scope}</AppText>
        {sortKey !== "date_desc" ? <Pressable accessibilityRole="button" accessibilityLabel="Change booking sort order" onPress={() => setShowSort(true)} style={styles.currentSort}><ArrowUpDown size={12} color={colors.primary} /><AppText variant="caption" tone="primary">{SORTS.find(item => item.key === sortKey)?.label}</AppText></Pressable> : null}
      </View>
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><AppText variant="bodySmall" tone="muted">Loading your front desk…</AppText></View> : error ? <StateView title="Bookings are unavailable" message={error} actionLabel="Try again" onAction={() => void load(true)} /> : !filtered.length ? <View style={styles.empty}><CalendarCheck size={28} color={colors.primary} /><AppText variant="titleSm" weight="bold">{query ? "No matching stays" : laneInfo.empty}</AppText><AppText variant="bodySmall" tone="muted" style={styles.emptyCopy}>{query ? "Try another guest name, property or reference." : "New activity will appear here when booking records change."}</AppText>{query ? <AppButton title="Clear search" variant="ghost" onPress={() => setQuery("")} /> : null}</View> : <View style={styles.list}>{filtered.map(booking => <BookingRow key={booking.id} booking={booking} onOpen={() => setDetailBooking(booking)} onCheckout={() => openCheckout(booking)} onValidate={onOpenValidate} />)}</View>}
    </ScrollView>
    <Modal visible={showSort} transparent animationType="slide" onRequestClose={() => setShowSort(false)}>
      <View style={styles.sortOverlay}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss sorting" style={styles.sortBackdrop} onPress={() => setShowSort(false)} />
        <View style={[styles.sortSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.sortHeader}><View style={styles.flex}><AppText variant="titleSm" weight="bold">Sort bookings</AppText><AppText variant="caption" tone="muted">Choose how stays are ordered</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Close sorting" onPress={() => setShowSort(false)} style={styles.sortClose}><X size={20} color={colors.ink} /></Pressable></View>
          {SORTS.map(item => <Pressable key={item.key} accessibilityRole="radio" accessibilityState={{ checked: sortKey === item.key }} onPress={() => { setSortKey(item.key); setShowSort(false); }} style={styles.sortOption}><AppText variant="bodySmall" weight={sortKey === item.key ? "semiBold" : "regular"} tone={sortKey === item.key ? "primary" : "muted"}>{item.label}</AppText><View style={[styles.sortRadio, sortKey === item.key && styles.sortRadioSelected]}>{sortKey === item.key ? <View style={styles.sortRadioDot} /> : null}</View></Pressable>)}
        </View>
      </View>
    </Modal>
    <BookingDetailSheet booking={detailBooking} onClose={() => setDetailBooking(null)} onCheckout={b => { setDetailBooking(null); openCheckout(b); }} />
    <CheckoutModal booking={checkoutTarget} rating={rating} feedback={feedback} agree={agree} loading={checkoutLoading} error={checkoutError} onRating={setRating} onFeedback={setFeedback} onAgree={setAgree} onClose={() => { if (!checkoutLoading) setCheckoutTarget(null); }} onConfirm={submitCheckout} />
  </View>;
}

function BookingRow({ booking, onOpen, onCheckout, onValidate }: { booking: OwnerBooking; onOpen: () => void; onCheckout: () => void; onValidate: () => void }) {
  const status = normalizedStatus(booking);
  const inHouse = status === "CHECKED_IN";
  const awaiting = ["CONFIRMED", "PENDING_CHECKIN"].includes(status);
  const amount = recordedOwnerAmount(booking);
  const nights = booking.checkIn && booking.checkOut && Date.parse(booking.checkOut) > Date.parse(booking.checkIn) ? nightsBetween(booking.checkIn, booking.checkOut) : null;
  return <View style={styles.bookingRow}>
    <Pressable accessibilityRole="button" accessibilityLabel={`View booking for ${guestName(booking)}`} onPress={onOpen} style={({ pressed }) => [styles.bookingMain, pressed && styles.pressed]}>
      <View style={styles.rowHeading}><View style={styles.avatar}><AppText variant="bodySmall" weight="bold" tone="primary">{guestName(booking).charAt(0).toUpperCase()}</AppText></View><View style={styles.flex}><AppText variant="body" weight="bold" numberOfLines={2}>{guestName(booking)}</AppText><AppText variant="caption" tone="muted" numberOfLines={2}>{propertyTitle(booking)}</AppText></View><ChevronRight size={17} color={colors.softText} /></View>
      <View style={styles.rowMeta}><View style={[styles.statusDot, { backgroundColor: inHouse ? colors.primary : awaiting ? colors.warning : colors.softText }]} /><AppText variant="caption" tone={inHouse ? "primary" : "muted"}>{bookingStatusLabel(status)}</AppText><AppText variant="caption" tone="muted">·</AppText><AppText variant="caption" tone="muted" style={styles.reference}>{booking.bookingReference || bookingCode(booking)}</AppText></View>
      <View style={styles.stayDates}><CalendarDays size={14} color={colors.softText} /><AppText variant="caption" tone="muted">{bookingStayLabel(booking.checkIn)}</AppText><ArrowRight size={13} color={colors.softText} /><AppText variant="caption" tone="muted">{bookingStayLabel(booking.checkOut)}</AppText>{nights !== null ? <AppText variant="caption" tone="muted">· {nights}n</AppText> : null}</View>
      <View style={styles.rowBottom}><AppText variant="caption" tone="muted">Owner amount</AppText><AppText variant="bodySmall" weight="bold" tone="primary">{amount === null ? "Not recorded" : formatTzs(amount)}</AppText></View>
    </Pressable>
    {inHouse || awaiting ? <View style={styles.rowActions}><AppText variant="caption" tone="muted">{booking.roomType || booking.roomCode || ""}</AppText><Pressable accessibilityRole="button" accessibilityLabel={`${inHouse ? "Check out" : "Check in"} ${guestName(booking)}`} onPress={inHouse ? onCheckout : onValidate} style={styles.rowAction}><AppText variant="caption" weight="semiBold" tone="primary">{inHouse ? "Check out guest" : "Check in guest"}</AppText><ArrowUpRight size={14} color={colors.primary} /></Pressable></View> : null}
  </View>;
}

function BookingDetailSheet({ booking, onClose, onCheckout }: { booking: OwnerBooking | null; onClose: () => void; onCheckout: (b: OwnerBooking) => void }) {
  const insets = useSafeAreaInsets();
  if (!booking) return null;
  const status = normalizedStatus(booking);
  const isCheckedIn  = status === "CHECKED_IN";
  const isCheckedOut = status === "CHECKED_OUT";
  const nights = booking.checkIn && booking.checkOut && Date.parse(booking.checkOut) > Date.parse(booking.checkIn) ? nightsBetween(booking.checkIn, booking.checkOut) : null;
  const pillBg   = isCheckedIn ? "#ecfdf5" : isCheckedOut ? "#f8fafc" : "#fffbeb";
  const pillText = isCheckedIn ? "#059669" : isCheckedOut ? "#64748b" : "#d97706";
  const canCheckout = isCheckedIn;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={sheetStyles.overlay}>
        <Pressable style={sheetStyles.backdrop} onPress={onClose} />
        <ScrollView style={sheetStyles.sheet} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) }}>
          {/* Handle */}
          <View style={sheetStyles.handle} />

          {/* Header */}
          <View style={sheetStyles.header}>
            <View style={sheetStyles.headerLeft}>
              <AppText variant="titleSm" weight="bold" numberOfLines={1}>{propertyTitle(booking)}</AppText>
              <AppText variant="caption" tone="muted">{booking.bookingReference || bookingCode(booking)}  ·  {booking.roomType || "Room not recorded"}</AppText>
            </View>
            <View style={[sheetStyles.statusPill, { backgroundColor: pillBg }]}>
              <AppText variant="caption" weight="bold" style={{ color: pillText, fontSize: 10, letterSpacing: 0.5 }}>
                {bookingStatusLabel(status)}
              </AppText>
            </View>
          </View>

          <View style={sheetStyles.divider} />

          {/* Guest block */}
          <View style={sheetStyles.guestBlock}>
            <View style={sheetStyles.guestAvatar}>
              <AppText variant="bodySmall" weight="bold" style={sheetStyles.guestInitial}>
                {(guestName(booking) || "G").charAt(0).toUpperCase()}
              </AppText>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText variant="body" weight="bold" numberOfLines={1}>{guestName(booking)}</AppText>
              <AppText variant="caption" tone="muted">{guestPhone(booking) || "No phone"}</AppText>
            </View>
          </View>

          <View style={sheetStyles.divider} />

          {/* Stats grid */}
          <View style={sheetStyles.grid}>
            <SheetTile label="Check in"     value={bookingStayLabel(booking.checkIn)} />
            <SheetTile label="Check out"    value={bookingStayLabel(booking.checkOut)} />
            <SheetTile label="Nights"       value={nights != null ? `${nights} nights` : "—"} />
            <SheetTile label="Owner payout" value={recordedOwnerAmount(booking) === null ? "Not recorded" : formatTzs(recordedOwnerAmount(booking))} accent />
          </View>

          <View style={sheetStyles.divider} />

          {/* Checkout button or close */}
          {canCheckout ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => onCheckout(booking)}
              style={({ pressed }) => [sheetStyles.actionBtn, sheetStyles.actionBtnPrimary, pressed && { opacity: 0.85 }]}
            >
              <LogOut size={16} color="#fff" />
              <AppText variant="bodySmall" weight="bold" style={{ color: "#fff" }}>Confirm check out</AppText>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => [sheetStyles.actionBtn, pressed && { opacity: 0.75 }]}
            >
              <AppText variant="bodySmall" weight="bold" tone="muted">Close</AppText>
            </Pressable>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

function SheetTile({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={sheetStyles.tile}>
      <AppText variant="caption" weight="bold" style={sheetStyles.tileLabel}>{label}</AppText>
      <AppText variant="bodySmall" weight="bold" style={accent ? sheetStyles.tileValueAccent : sheetStyles.tileValue}>{value}</AppText>
    </View>
  );
}

const sheetStyles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(15,23,42,0.45)" },
  sheet: {
    maxHeight: "90%",
    flexGrow: 0,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    backgroundColor: colors.white,
    paddingBottom: spacing[6],
    overflow: "hidden"
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: "center",
    marginTop: spacing[3],
    marginBottom: spacing[2]
  },
  header: {
    flexDirection: "row", alignItems: "flex-start",
    gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3]
  },
  headerLeft: { flex: 1, minWidth: 0, gap: 3 },
  statusPill: {
    paddingHorizontal: spacing[2], paddingVertical: 3,
    borderRadius: 8, flexShrink: 0
  },
  divider: { height: 1, backgroundColor: colors.border, marginHorizontal: spacing[4] },
  guestBlock: {
    flexDirection: "row", alignItems: "center",
    gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[4]
  },
  guestAvatar: {
    width: 44, height: 44, borderRadius: 8,
    backgroundColor: colors.primaryDeep,
    alignItems: "center", justifyContent: "center", flexShrink: 0
  },
  guestInitial: { color: colors.white, fontSize: 18 },
  grid: {
    flexDirection: "row", flexWrap: "wrap",
    paddingHorizontal: spacing[4], paddingVertical: spacing[4], gap: spacing[2]
  },
  tile: {
    width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3], gap: 4
  },
  tileLabel: { color: colors.softText, fontSize: 10, letterSpacing: 1 },
  tileValue: { color: colors.primaryDeep },
  tileValueAccent: { color: colors.primary },
  actionBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing[2], marginHorizontal: spacing[4], marginTop: spacing[3],
    paddingVertical: spacing[4], borderRadius: 8,
    borderWidth: 1, borderColor: colors.border
  },
  actionBtnPrimary: { backgroundColor: colors.primaryDeep, borderColor: colors.primaryDeep }
});

function CheckoutModal({
  booking,
  rating,
  feedback,
  agree,
  loading,
  onRating,
  onFeedback,
  onAgree,
  onClose,
  onConfirm,
  error
}: {
  booking: OwnerBooking | null;
  rating: number;
  feedback: string;
  agree: boolean;
  loading: boolean;
  onRating: (rating: number) => void;
  onFeedback: (value: string) => void;
  onAgree: (value: boolean) => void;
  onClose: () => void;
  onConfirm: () => void;
  error: string | null;
}) {
  const insets = useSafeAreaInsets();
  if (!booking) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 20) }]} style={{ maxHeight: "90%" }}>
          <AppText variant="title" weight="bold">
            Confirm check out
          </AppText>
          <AppText variant="bodySmall" tone="muted">
            Rate {guestName(booking)} before closing this stay at {propertyTitle(booking)}.
          </AppText>

          <View style={styles.starRow}>
            {[1, 2, 3, 4, 5].map((value) => (
              <Pressable key={value} accessibilityRole="button" accessibilityLabel={`Rate guest ${value} of 5 stars`} disabled={loading} onPress={() => onRating(value)} style={[styles.starButton, rating >= value && styles.starButtonActive]}>
                <Star size={20} color={rating >= value ? colors.white : colors.softText} fill={rating >= value ? colors.white : "transparent"} />
              </Pressable>
            ))}
          </View>

          <AppInput editable={!loading} label="Note" value={feedback} onChangeText={onFeedback} placeholder="Optional check out note" multiline numberOfLines={3} style={styles.feedbackInput} />

          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agree }} disabled={loading} onPress={() => onAgree(!agree)} style={styles.agreeRow}>
            <View style={[styles.checkbox, agree && styles.checkboxOn]}>
              {agree ? <CheckCircle2 size={14} color={colors.white} /> : null}
            </View>
            <AppText variant="bodySmall" tone="muted" style={styles.agreeText}>
              I confirm the guest has checked out and this owner action should be recorded.
            </AppText>
          </Pressable>

          {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
          <View style={styles.modalActions}>
            <AppButton title="Cancel" disabled={loading} variant="ghost" onPress={onClose} style={styles.modalAction} />
            <AppButton title="Confirm" loading={loading} disabled={rating < 1 || !agree} onPress={onConfirm} style={styles.modalAction} />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing[4], paddingBottom: spacing[8], gap: spacing[4] },
  flex: { flex: 1, minWidth: 0 },
  pageHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  eyebrow: { color: colors.primary, fontSize: 10, letterSpacing: 1.6, marginBottom: 3 },
  pageTitle: { fontSize: 29, lineHeight: 36, letterSpacing: -0.8 },
  refreshButton: { width: 44, height: 44, borderRadius: 8, backgroundColor: colors.white, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  frontDesk: { borderRadius: 10, overflow: "hidden", backgroundColor: colors.white },
  arrivalAction: { flexDirection: "row", alignItems: "center", padding: 16, gap: 12, backgroundColor: "#031f1b", minHeight: 88 },
  scanIcon: { width: 44, height: 44, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.08)", alignItems: "center", justifyContent: "center" },
  arrivalHint: { color: colors.onHeroSoft, fontSize: 11, marginTop: 4, lineHeight: 17 },
  operations: { flexDirection: "row", alignItems: "center", paddingVertical: 6 },
  operation: { flex: 1, flexDirection: "row", alignItems: "center", minHeight: 62, paddingHorizontal: 16, gap: 10 },
  operationDivider: { width: StyleSheet.hairlineWidth, height: 32, backgroundColor: colors.border },
  lanes: { gap: 20, paddingRight: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  lane: { minHeight: 44, justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent", paddingHorizontal: 2 },
  laneActive: { borderBottomColor: colors.primary },
  searchRow: { flexDirection: "row", gap: 8 },
  searchBar: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 12, minHeight: 46, borderRadius: 8, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.inputBorder },
  searchInput: { flex: 1, minWidth: 0, fontSize: 13, color: colors.ink, paddingVertical: 0 },
  sortButton: { width: 46, height: 46, borderRadius: 8, backgroundColor: colors.white, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  sortButtonActive: { backgroundColor: colors.primaryDeep },
  sortOverlay: { flex: 1, justifyContent: "flex-end" },
  sortBackdrop: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(2,20,17,0.45)" },
  sortSheet: { backgroundColor: colors.white, borderTopLeftRadius: 12, borderTopRightRadius: 12, paddingHorizontal: 20, paddingTop: 16 },
  sortHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 12 },
  sortClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sortOption: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  sortRadio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: colors.inputBorder, alignItems: "center", justifyContent: "center" },
  sortRadioSelected: { borderColor: colors.primary },
  sortRadioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  ledgerHeader: { gap: 5 },
  ledgerTitleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  resultCount: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5, backgroundColor: colors.brand[50] },
  ledgerScope: { fontSize: 11, lineHeight: 17 },
  currentSort: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32, alignSelf: "flex-start" },
  loading: { minHeight: 180, alignItems: "center", justifyContent: "center", gap: 12 },
  empty: { minHeight: 180, padding: 20, alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: colors.white, borderRadius: 8 },
  emptyCopy: { textAlign: "center", lineHeight: 21 },
  list: { backgroundColor: colors.white, borderRadius: 8, overflow: "hidden" },
  bookingRow: { padding: 15, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  bookingMain: { gap: 11 },
  rowHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 38, height: 38, borderRadius: 10, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center" },
  rowMeta: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  reference: { flexShrink: 1, fontSize: 10 },
  stayDates: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 6, rowGap: 4 },
  rowBottom: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 6, paddingTop: 3 },
  rowActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: 12, paddingTop: 3 },
  rowAction: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  pressed: { opacity: 0.7 },
  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2,20,17,0.5)", padding: 16 },
  modalSheet: { borderRadius: 10, backgroundColor: colors.white, padding: 20, gap: 16 },
  starRow: { flexDirection: "row", gap: 8 },
  starButton: { width: 44, height: 44, borderRadius: 6, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  starButtonActive: { backgroundColor: colors.warning, borderColor: colors.warning },
  feedbackInput: { minHeight: 86, textAlignVertical: "top" },
  agreeRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, minHeight: 44 },
  checkbox: { width: 22, height: 22, borderRadius: 4, borderWidth: 1, borderColor: colors.inputBorder, alignItems: "center", justifyContent: "center", marginTop: 1 },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  agreeText: { flex: 1, minWidth: 0 },
  modalActions: { flexDirection: "row", gap: 8 },
  modalAction: { flex: 1, borderRadius: 6 }
});
