import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useNavigation } from "@react-navigation/native";
import { ShoppingCart } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { fetchMyBookings } from "../bookings/bookingsApi";
import { paymentCaseOpen } from "../bookings/paymentCase";
import type { BookingListItem } from "../bookings/types";
import { cancelDay, tidyTitle } from "../cancellations/words";
import { fetchMyGroupBookings, GroupBookingListItem } from "../groupStays";
import { groupStayStatus } from "../groupStays/expiry";
import { useReducedMotion } from "../lib/useReducedMotion";
import { RootStackParamList } from "../navigation/types";
import { CustomerTourBookingSummary, fetchCustomerTourBooking, fetchCustomerTourBookings } from "../tours";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { type PendingRow, PendingSheet } from "./PendingSheet";

type PendingCartItem =
  | (PendingRow & { kind: "stay"; booking: BookingListItem })
  | (PendingRow & { kind: "tour"; booking: CustomerTourBookingSummary })
  | (PendingRow & { kind: "group"; booking: GroupBookingListItem });

const between = (from?: string | null, to?: string | null) => [cancelDay(from), cancelDay(to)].filter((day, i, all) => day && all.indexOf(day) === i).join(" to ");
const money = (amount: number | null | undefined, currency?: string | null) => (Number(amount) > 0 ? `${currency || "TZS"} ${Math.round(Number(amount)).toLocaleString("en-US")}` : null);

function isFutureOrUnset(value: string | null | undefined, now: number) {
  if (!value) return true;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) || timestamp > now;
}

/**
 * A navigation-level payment cart. It lives above the stack so it stays visible
 * while screens scroll and while the traveller moves between app sections.
 */
export function PendingBookingsCart({ inline = false, joined = false }: { inline?: boolean; /** Inside one shared button with what stands after it. */ joined?: boolean }) {
  const { token } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [stayDrafts, setStayDrafts] = useState<BookingListItem[]>([]);
  const [tourDrafts, setTourDrafts] = useState<CustomerTourBookingSummary[]>([]);
  const [groupDeposits, setGroupDeposits] = useState<GroupBookingListItem[]>([]);
  const [cartVisible, setCartVisible] = useState(false);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const loadSequence = useRef(0);
  const swing = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const dragPosition = useRef(0);

  const maxDragY = Math.max(0, windowHeight - insets.top - 226);
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 5 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderGrant: () => {
          dragY.stopAnimation((value) => {
            dragPosition.current = value;
          });
        },
        onPanResponderMove: (_, gesture) => {
          dragY.setValue(Math.max(0, Math.min(maxDragY, dragPosition.current + gesture.dy)));
        },
        onPanResponderRelease: (_, gesture) => {
          const next = Math.max(0, Math.min(maxDragY, dragPosition.current + gesture.dy));
          dragPosition.current = next;
          Animated.spring(dragY, {
            toValue: next,
            damping: 18,
            stiffness: 220,
            mass: 0.7,
            useNativeDriver: true
          }).start();
        },
        onPanResponderTerminate: (_, gesture) => {
          const next = Math.max(0, Math.min(maxDragY, dragPosition.current + gesture.dy));
          dragPosition.current = next;
          dragY.setValue(next);
        }
      }),
    [dragY, maxDragY]
  );

  const load = useCallback(async () => {
    if (!token) {
      setStayDrafts([]);
      setTourDrafts([]);
      setGroupDeposits([]);
      setCartVisible(false);
      return;
    }

    const sequence = ++loadSequence.current;
    const [stayResult, tourResult, groupResult] = await Promise.allSettled([
      fetchMyBookings(token, { page: 1, pageSize: 30 }),
      fetchCustomerTourBookings(token, { page: 1, pageSize: 30 }),
      fetchMyGroupBookings(token, { page: 1, pageSize: 30 })
    ]);
    if (sequence !== loadSequence.current) return;

    if (stayResult.status === "fulfilled") {
      const stays = Array.isArray(stayResult.value.items) ? stayResult.value.items : [];
      setStayDrafts(stays.filter((booking) => !booking.isPaid && booking.dashboardBucket === "DRAFT"));
    }
    if (tourResult.status === "fulfilled") {
      const tours = Array.isArray(tourResult.value.items) ? tourResult.value.items : [];
      setTourDrafts(
        tours.filter(
          (booking) =>
            String(booking.dashboardBucket || "").toUpperCase() === "DRAFT" &&
            String(booking.paymentStatus || "").toUpperCase() !== "PAID"
        )
      );
    }
    if (groupResult.status === "fulfilled") {
      const groups = Array.isArray(groupResult.value.data) ? groupResult.value.data : [];
      setGroupDeposits(groups.filter((booking) => booking.status.toUpperCase() === "AWAITING_DEPOSIT" && !booking.depositPaid));
    }
  }, [token]);

  useEffect(() => {
    void load();
    const unsubscribe = navigation.addListener("state", () => {
      void load();
    });
    return unsubscribe;
  }, [load, navigation]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (dragPosition.current <= maxDragY) return;
    dragPosition.current = maxDragY;
    dragY.setValue(maxDragY);
  }, [dragY, maxDragY]);

  const items = useMemo<PendingCartItem[]>(
    () => [
      ...stayDrafts
        .filter(
          (booking) =>
            String(booking.draftExpiryStatus || "").toUpperCase() !== "EXPIRED" &&
            booking.draftAvailability?.available !== false &&
            // A payment already with the provider, under review or reported is not "payment required".
            !booking.paymentProcessing &&
            !booking.paymentNeedsReview &&
            !paymentCaseOpen(booking) &&
            booking.paymentOutcome !== "PROCESSING" &&
            booking.paymentOutcome !== "SLOW" &&
            isFutureOrUnset(booking.draftExpiresAt, now) &&
            isFutureOrUnset(booking.checkIn, now)
        )
        .map((booking): PendingCartItem => ({
          key: `stay-${booking.id}`,
          kind: "stay",
          title: booking.property?.title ? tidyTitle(booking.property.title) : "Your stay",
          days: between(booking.checkIn, booking.checkOut),
          // Event entries are paid together with the stay, but never counted in its own total.
          amount: booking.totalAmount == null ? null : money(Number(booking.totalAmount) + Number(booking.event?.amount ?? 0)),
          until: booking.draftExpiresAt ?? null,
          booking
        })),
      ...tourDrafts
        .filter(
          (booking) =>
            String(booking.draftExpiryStatus || "").toUpperCase() !== "EXPIRED" &&
            isFutureOrUnset(booking.draftExpiresAt, now) &&
            isFutureOrUnset(booking.startDate, now)
        )
        .map((booking): PendingCartItem => ({
          key: `tour-${booking.id}`,
          kind: "tour",
          title: booking.title || "Your tour",
          days: between(booking.startDate, booking.endDate),
          amount: money(booking.grossAmount, booking.currency),
          until: booking.draftExpiresAt ?? null,
          booking
        })),
      ...groupDeposits
        .filter((booking) => groupStayStatus(booking, now) === "AWAITING_DEPOSIT")
        .map((booking): PendingCartItem => ({
          key: `group-${booking.id}`,
          kind: "group",
          title: `${booking.toRegion || "Group"} stay`,
          days: between(booking.checkIn, booking.checkOut),
          amount: money(booking.depositAmount, booking.currency),
          until: booking.depositDueAt ?? null,
          booking
        }))
    ],
    [groupDeposits, now, stayDrafts, tourDrafts]
  );

  useEffect(() => {
    if (cartVisible && items.length === 0) setCartVisible(false);
  }, [cartVisible, items.length]);

  useEffect(() => {
    if (inline || !items.length) return undefined;
    swing.stopAnimation();
    pop.stopAnimation();
    if (reduceMotion) {
      swing.setValue(0);
      pop.setValue(1);
      return undefined;
    }

    swing.setValue(0);
    pop.setValue(0.72);
    Animated.spring(pop, {
      toValue: 1,
      damping: 8,
      stiffness: 150,
      mass: 0.75,
      useNativeDriver: true
    }).start();
    const breeze = Animated.loop(
      Animated.sequence([
        Animated.timing(swing, { toValue: -1, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(swing, { toValue: 1, duration: 3200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(swing, { toValue: -1, duration: 3200, easing: Easing.inOut(Easing.sin), useNativeDriver: true })
      ])
    );
    breeze.start();
    return () => breeze.stop();
  }, [inline, items.length, pop, reduceMotion, swing]);

  async function openItem(item: PendingCartItem) {
    setOpeningKey(item.key);
    try {
      if (item.kind === "stay") {
        setCartVisible(false);
        if (item.booking.invoiceId && item.booking.invoiceAccessToken) {
          navigation.navigate("BookingPayment", { invoiceId: item.booking.invoiceId, accessToken: item.booking.invoiceAccessToken });
        } else {
          navigation.navigate("MyBookings");
        }
        return;
      }
      if (item.kind === "group") {
        const time = Date.now();
        if (groupStayStatus(item.booking, time) !== "AWAITING_DEPOSIT") {
          setNow(time);
          return;
        }
        setCartVisible(false);
        navigation.navigate("GroupStayDeposit", { id: item.booking.id, ref: item.booking.groupStayReference });
        return;
      }
      if (!token) return;

      const detail = await fetchCustomerTourBooking(token, item.booking.tourReference || item.booking.id);
      const accessToken = String(detail.paymentResume?.paymentAccessToken || "");
      const tokenActive = String(detail.paymentResume?.paymentAccessTokenStatus || "").toUpperCase() === "ACTIVE";
      setCartVisible(false);
      if (accessToken && tokenActive) {
        navigation.navigate("TourBookingPayment", { bookingId: item.booking.id, accessToken });
      } else {
        navigation.navigate("MyTours");
      }
    } catch {
      setCartVisible(false);
      navigation.navigate(item.kind === "tour" ? "MyTours" : "MyBookings");
    } finally {
      setOpeningKey(null);
    }
  }

  if (!items.length) return null;

  const rotation = swing.interpolate({ inputRange: [-1, 1], outputRange: ["-3deg", "3deg"] });
  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${items.length} ${items.length === 1 ? "booking" : "bookings"} waiting for payment`}
      accessibilityHint="Opens your pending booking cart"
      onPress={() => setCartVisible(true)}
      style={({ pressed }) => [inline ? styles.inlineButton : styles.cartButton, joined && styles.joined, pressed && (joined ? styles.joinedPressed : styles.cartButtonPressed)]}
    >
      <ShoppingCart color={inline ? colors.primary : colors.white} size={20} strokeWidth={inline ? 2 : 2.5} />
      {joined ? <View style={styles.seam} /> : null}
      <View style={inline ? styles.inlineBadge : styles.badge}>
        <AppText variant="caption" weight="extraBold" tone="inverse" style={styles.badgeText}>
          {items.length > 9 ? "9+" : String(items.length)}
        </AppText>
      </View>
    </Pressable>
  );

  return (
    <>
      {inline ? button : <Animated.View
        pointerEvents="box-none"
        {...panResponder.panHandlers}
        style={[styles.overlay, { top: insets.top + 58, transform: [{ translateY: dragY }] }]}
      >
        <View pointerEvents="none" style={styles.anchor}>
          <View style={styles.anchorPin} />
        </View>
        <Animated.View style={[styles.hangingAssembly, { opacity: pop, transform: [{ rotate: rotation }, { scale: pop }] }]}>
          {button}
        </Animated.View>
      </Animated.View>}

      <PendingSheet visible={cartVisible} rows={items} now={now} opening={openingKey} onClose={() => setCartVisible(false)} onOpen={(key) => { const item = items.find((one) => one.key === key); if (item) void openItem(item); }} />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    right: 8,
    zIndex: 100,
    elevation: 18,
    width: 60,
    height: 72,
    alignItems: "center"
  },
  anchor: {
    zIndex: 2,
    width: 14,
    height: 8,
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    alignItems: "center",
    justifyContent: "flex-start",
    backgroundColor: colors.primaryDeep
  },
  anchorPin: {
    width: 4,
    height: 4,
    marginTop: 1,
    borderRadius: radius.full,
    backgroundColor: colors.brand[300]
  },
  hangingAssembly: {
    width: 56,
    marginTop: -1,
    alignItems: "center",
    transformOrigin: "50% 0%"
  },
  cartButton: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.white,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 10
  },
  inlineButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: "#c6ddd5",
    backgroundColor: colors.white
  },
  joined: { width: 50, borderWidth: 0, borderRadius: 0 },
  joinedPressed: { backgroundColor: "#eef8f5" },
  seam: { position: "absolute", right: 0, width: 1, height: 20, backgroundColor: "#c6ddd5" },
  inlineBadge: {
    position: "absolute",
    top: 5,
    left: "52%",
    minWidth: 17,
    height: 17,
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: colors.white,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary
  },
  cartButtonPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.94 }]
  },
  badge: {
    position: "absolute",
    top: -7,
    right: -7,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.white
  },
  badgeText: {
    fontSize: 9,
    lineHeight: 11
  }
});
