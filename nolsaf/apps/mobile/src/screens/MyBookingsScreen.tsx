import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import type { LucideIcon } from "lucide-react-native";
import {
  Luggage,
  AlertTriangle,
  Archive,
  Ban,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  CreditCard,
  House,
  LifeBuoy,
  ReceiptText,
  Route,
  Share2,
  TicketsPlane,
  UsersRound
} from "lucide-react-native";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { BookingListItem, fetchMyBookings, paymentCaseClosedNotPaid, paymentCaseOpen } from "../bookings";
import { LoadProblem, PageLoading, AppText, CustomerBottomNav, SafeScreen, StateView, StayReceiptSheet } from "../components";
import { TicketRow } from "../components/event/TicketRow";
import { useKeptTickets } from "../components/event/useTickets";
import { orderIn, savedBeside, validIn } from "../events/tickets";
import { fetchMyGroupBookings } from "../groupStays";
import { RootStackParamList } from "../navigation/types";
import { fetchCustomerTourBookings } from "../tours";
import { fetchMyRides, rideFor, type RideListItem } from "../transport";
import { createTripShare } from "../tripSafety";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "MyBookings">;

type BadgeStatus = "paid" | "pending" | "completed" | "cancelled" | "approved";
type TabKey = "upcoming" | "pay" | "past";
type ServiceCounts = { tours: number | null; groups: number | null; rides: number | null };

function isDraftBooking(booking: BookingListItem) {
  return booking.dashboardBucket === "DRAFT";
}

function isPastStay(booking: BookingListItem) {
  if (isDraftBooking(booking) || !booking.checkOut) return false;
  const checkOut = new Date(booking.checkOut);
  if (Number.isNaN(checkOut.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  checkOut.setHours(0, 0, 0, 0);
  return checkOut.getTime() < today.getTime();
}

/** A draft that can still be paid, or one whose payment is with the provider. */
function isOpenDraft(booking: BookingListItem) {
  return isDraftBooking(booking) && (draftPayability(booking).canPay || Boolean(paymentHold(booking)));
}

const DAY = 86400000;

function dayStart(value: string | Date) {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function shortDay(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function nightsOf(booking: BookingListItem) {
  if (!booking.checkIn || !booking.checkOut) return null;
  const n = Math.round((dayStart(booking.checkOut) - dayStart(booking.checkIn)) / DAY);
  return n > 0 ? n : null;
}

/** "in 9 days", "tomorrow", "today", or "staying now" for a paid stay. */
function countdown(booking: BookingListItem) {
  if (!booking.checkIn) return null;
  const today = dayStart(new Date());
  const start = dayStart(booking.checkIn);
  const end = booking.checkOut ? dayStart(booking.checkOut) : start;
  if (today >= start && today < end) return "staying now";
  const days = Math.round((start - today) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

/** How long a payable draft is still held, from its expiry. */
function heldFor(booking: BookingListItem) {
  if (!booking.draftExpiresAt) return null;
  const ms = new Date(booking.draftExpiresAt).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `held ${Math.max(1, mins)} min`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `held ${hours} h`;
  return `held ${Math.round(hours / 24)} days`;
}

function rideWhen(ride: RideListItem) {
  if (!ride.scheduledDate) return null;
  const d = new Date(ride.scheduledDate);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

/** What was booked, worded the way it was sold: "2 rooms", "1 whole unit", "Entire place".
 *  Hidden for a single room, where it adds nothing. */
function bookedSpaceLabel(booking: Pick<BookingListItem, "rooms" | "bookingStyle">): string | null {
  const n = Math.max(1, Number(booking.rooms) || 1);
  if (booking.bookingStyle === "ENTIRE") return "Entire place";
  if (booking.bookingStyle === "UNITS") return `${n} whole ${n === 1 ? "unit" : "units"}`;
  return n > 1 ? `${n} rooms` : null;
}

function formatAmount(amount: number | null) {
  if (amount == null) return null;
  return `${Number(amount).toLocaleString()} TZS`;
}

/** Entries were paid in the same payment as the stay. */
const paidTogether = (booking: BookingListItem) => (booking.totalAmount == null ? null : Number(booking.totalAmount) + Number(booking.event?.amount ?? 0));

function draftPayability(booking: BookingListItem) {
  if (!isDraftBooking(booking)) return { canPay: false };
  const expired = String(booking.draftExpiryStatus || "").toUpperCase() === "EXPIRED";
  if (expired) return { canPay: false };
  if (booking.draftAvailability && !booking.draftAvailability.available) {
    return { canPay: false };
  }
  if (!booking.invoiceId || !booking.invoiceAccessToken) {
    return { canPay: false };
  }
  return { canPay: true };
}

/**
 * A payment that is live, under review or reported must never invite a second
 * payment or a re-book. Returns the held state to show, or null.
 */
function paymentHold(booking: BookingListItem) {
  if (paymentCaseOpen(booking)) {
    return { label: "Checking", detail: "We are checking your payment report. Do not pay again while it is open." };
  }
  if (booking.paymentNeedsReview) {
    return { label: "Under review", detail: "Your payment is being verified with the provider. Do not pay again." };
  }
  if (booking.paymentOutcome === "SLOW") {
    return { label: "Waiting", detail: "We have not heard back from your bank or mobile network yet. Do not pay again; this updates within a few minutes." };
  }
  if (booking.paymentOutcome === "PROCESSING" || (booking.paymentProcessing && booking.paymentOutcome == null)) {
    return { label: "Processing", detail: "Your payment is processing. Please wait a moment; do not pay again." };
  }
  return null;
}

/** True while the list should refresh itself to pick up the provider's answer. */
function paymentInFlight(booking: BookingListItem) {
  return isDraftBooking(booking) && (booking.paymentOutcome === "PROCESSING" || booking.paymentOutcome === "SLOW" || (Boolean(booking.paymentProcessing) && booking.paymentOutcome == null));
}

function stayStage(booking: BookingListItem) {
  if (isDraftBooking(booking)) {
    const hold = paymentHold(booking);
    if (hold) {
      return {
        title: "Payment in progress",
        detail: hold.detail,
        status: "pending" as BadgeStatus,
        label: hold.label,
        actionLabel: "Please wait",
        iconColor: colors.info,
        bg: "#eef2ff",
        border: "#c7d2fe",
        canPress: false,
        action: null
      };
    }
    const payability = draftPayability(booking);
    const expired = String(booking.draftExpiryStatus || "").toUpperCase() === "EXPIRED";
    const unavailable = Boolean(booking.draftAvailability && !booking.draftAvailability.available);
    // How the last attempt ended, so a failed payment never just looks "due".
    const lastFailed = booking.paymentOutcome === "FAILED";
    const lastNoResult = booking.paymentOutcome === "NO_RESULT";
    // NoLSAF checked a payment report and found no money arrived: say so, and let them pay again.
    const notPaid = paymentCaseClosedNotPaid(booking);
    const lastNote = notPaid
      ? "We checked with the payment provider: no payment reached NoLSAF for this booking. "
      : lastFailed || lastNoResult
        ? "Your last payment attempt did not go through. "
        : "";
    return {
      title: "Draft stay",
      detail: payability.canPay
        ? notPaid
          ? `${lastNote}You can pay again.`
          : lastFailed
          ? "Your last payment attempt did not go through. You can try again."
          : lastNoResult
            ? "Your last payment attempt was not completed. If money left your account, contact NoLSAF support. Otherwise you can pay again."
            : "Complete payment to confirm this stay."
        : expired
          ? `${lastNote}Choose new available dates to book this property again.`
          : unavailable
            ? "Your previous selection is unavailable. Choose new dates or another room."
            : "Start a fresh booking with the latest availability and price.",
      status: expired || unavailable ? ("cancelled" as BadgeStatus) : ("pending" as BadgeStatus),
      label: expired ? "Expired" : unavailable ? "Update needed" : payability.canPay ? (notPaid ? "No payment received" : lastFailed ? "Payment failed" : lastNoResult ? "Not completed" : "Payment due") : "Restart",
      actionLabel: payability.canPay ? (notPaid || lastFailed || lastNoResult ? "Try again" : "Pay now") : "Re-book",
      iconColor: expired || unavailable ? colors.danger : "#b45309",
      bg: expired || unavailable ? "#fee2e2" : "#fffbeb",
      border: expired || unavailable ? "#fecaca" : "#fde68a",
      canPress: payability.canPay || Boolean(booking.property?.id),
      action: payability.canPay ? ("pay" as const) : ("rebook" as const)
    };
  }
  if (isPastStay(booking)) {
    return {
      title: "Past stay",
      detail: "This stay has passed. Keep the booking code for your records.",
      status: "completed" as BadgeStatus,
      label: "Past",
      actionLabel: "Record saved",
      iconColor: colors.softText,
      bg: "#f8fafc",
      border: colors.border,
      canPress: false,
      action: null
    };
  }
  return {
    title: "Active stay",
    detail: booking.isPaid ? "Confirmed stay. Tap to add NoLSAF transport for door-to-door pickup." : "Stay is waiting for confirmation.",
    status: booking.isPaid ? ("paid" as BadgeStatus) : ("approved" as BadgeStatus),
    label: booking.isPaid ? "Active" : "Pending",
    actionLabel: booking.isPaid ? "Add transport" : "Pending",
    iconColor: colors.primary,
    bg: colors.brand[50],
    border: colors.brand[100],
    canPress: booking.isPaid,
    action: booking.isPaid ? ("transport" as const) : null
  };
}

export function MyBookingsScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [items, setItems] = useState<BookingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  // Paid stay whose official receipt is open in the sheet.
  const [receiptFor, setReceiptFor] = useState<BookingListItem | null>(null);
  const [serviceCounts, setServiceCounts] = useState<ServiceCounts>({ tours: null, groups: null, rides: null });
  const [rides, setRides] = useState<RideListItem[]>([]);
  const [sharingId, setSharingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setError("Please sign in to view your bookings.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetchMyBookings(token, { page: 1, pageSize: 20 });
      setItems(response.items || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load bookings.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  // While a payment is with the provider, refresh quietly (no spinner) so the
  // card moves to paid, failed or not completed on its own.
  const anyInFlight = items.some(paymentInFlight);
  useFocusEffect(
    useCallback(() => {
      if (!token || !anyInFlight) return undefined;
      const timer = setInterval(() => {
        fetchMyBookings(token, { page: 1, pageSize: 20 })
          .then((response) => setItems(response.items || []))
          .catch(() => undefined);
      }, 15_000);
      return () => clearInterval(timer);
    }, [token, anyInFlight])
  );

  const loadServiceCounts = useCallback(async () => {
    if (!token) {
      setServiceCounts({ tours: null, groups: null, rides: null });
      return;
    }
    const [tourResult, groupResult, rideResult] = await Promise.allSettled([
      fetchCustomerTourBookings(token, { page: 1, pageSize: 50 }),
      fetchMyGroupBookings(token, { page: 1, pageSize: 50 }),
      fetchMyRides(token, { page: 1, pageSize: 50 })
    ]);
    if (rideResult.status === "fulfilled") setRides(rideResult.value.items || []);
    setServiceCounts((current) => ({
      tours:
        tourResult.status === "fulfilled"
          ? (tourResult.value.items || []).filter((booking) => {
              const status = String(booking.status || "").toUpperCase();
              const bucket = String(booking.dashboardBucket || "").toUpperCase();
              return bucket !== "COMPLETED" && !["CANCELED", "CANCELLED", "COMPLETED", "EXPIRED"].includes(status);
            }).length
          : current.tours,
      groups:
        groupResult.status === "fulfilled"
          ? (groupResult.value.data || []).filter(
              (booking) => !["CANCELED", "CANCELLED", "COMPLETED", "EXPIRED"].includes(String(booking.status || "").toUpperCase())
            ).length
          : current.groups,
      rides:
        rideResult.status === "fulfilled" ? (rideResult.value.items || []).filter((ride) => ride.isValid).length : current.rides
    }));
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      void load();
      void loadServiceCounts();
    }, [load, loadServiceCounts])
  );

  const groups = useMemo(() => {
    const byCheckIn = (a: BookingListItem, b: BookingListItem) => String(a.checkIn || "").localeCompare(String(b.checkIn || ""));
    // A stay being moved may need an answer, so it stands first.
    const upcoming = items.filter((item) => !isDraftBooking(item) && !isPastStay(item)).sort((a, b) => Number(Boolean(b.moving)) - Number(Boolean(a.moving)) || byCheckIn(a, b));
    const pay = items.filter(isOpenDraft).sort(byCheckIn);
    const closed = items.filter((item) => isDraftBooking(item) && !isOpenDraft(item));
    const past = items.filter((item) => !isDraftBooking(item) && isPastStay(item)).sort((a, b) => byCheckIn(b, a));
    return { upcoming, pay, closed, past };
  }, [items]);

  // Open on the tab that has something, unless the traveller picked one.
  const activeTab: TabKey = tab ?? (groups.upcoming.length ? "upcoming" : groups.pay.length ? "pay" : groups.past.length ? "past" : "upcoming");
  const visible = activeTab === "upcoming" ? groups.upcoming : activeTab === "pay" ? groups.pay : groups.past;

  // Tickets come onto the phone by themselves, and stand here when their stay is not on the list or the list cannot load.
  const kept = useKeptTickets(groups.upcoming.map((item) => item.event?.tickets), !loading && !error);
  const apart = loading ? [] : savedBeside(kept, items.map((item) => item.event?.tickets));

  const openBookingAction = useCallback(
    (booking: BookingListItem) => {
      const title = booking.property?.title || "NoLSAF stay";
      if (paymentHold(booking)) return;
      const payability = draftPayability(booking);
      if (payability.canPay && booking.invoiceId && booking.invoiceAccessToken) {
        navigation.navigate("BookingPayment", { invoiceId: booking.invoiceId, accessToken: booking.invoiceAccessToken });
      } else if (booking.property?.id) {
        navigation.navigate("PropertyDetail", { id: booking.property.id, slug: booking.property.slug || undefined, title, startBooking: true });
      }
    },
    [navigation]
  );

  const addTransport = (booking: BookingListItem) => {
    const title = booking.property?.title || "NoLSAF stay";
    navigation.navigate("AddTransport", {
      bookingId: booking.id,
      bookingRef: booking.bookingReference,
      propertyId: booking.property?.id ?? null,
      propertyTitle: title
    });
  };

  const shareStay = async (booking: BookingListItem) => {
    if (!token || sharingId) return;
    setSharingId(booking.id);
    try {
      const result = await createTripShare(token, { serviceKind: "STAY", serviceId: booking.id });
      await Share.share({
        title: "My NoLSAF trip",
        message: `I am sharing my active NoLSAF trip for safety. Open the secure live link: ${result.url}`,
        url: result.url
      });
    } catch (cause) {
      Alert.alert("Share my trip", cause instanceof Error ? cause.message : "Could not create a secure trip link.");
    } finally {
      setSharingId(null);
    }
  };

  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: "upcoming", label: "Upcoming", count: groups.upcoming.length },
    { key: "pay", label: "To pay", count: groups.pay.length },
    { key: "past", label: "Past", count: groups.past.length }
  ];

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <View style={styles.stack}>
          <View style={styles.head}>
            <AppText variant="titleSm" weight="bold" style={styles.flex}>
              My stay
            </AppText>
            {items.length ? (
              <AppText variant="caption" tone="soft">
                {items.length} {items.length === 1 ? "booking" : "bookings"}
              </AppText>
            ) : null}
          </View>

          {/* Other travel, one tap away */}
          <ScrollView
            horizontal
            directionalLockEnabled
            showsHorizontalScrollIndicator={false}
            style={styles.pillScroll}
            contentContainerStyle={styles.pills}
          >
            <Pill Icon={House} label="Long stays" onPress={() => navigation.navigate("MyLongStays")} />
            <Pill Icon={TicketsPlane} label="Tours" count={serviceCounts.tours} onPress={() => navigation.navigate("MyTours")} />
            <Pill Icon={UsersRound} label="Groups" count={serviceCounts.groups} onPress={() => navigation.navigate("MyGroupStays")} />
            <Pill Icon={Car} label="Rides" count={serviceCounts.rides} onPress={() => navigation.navigate("MyRides")} />
            <Pill Icon={CreditCard} label="Payments" onPress={() => navigation.navigate("Payments")} />
          </ScrollView>

          {apart.map(({ order, page }) => (
            <TicketRow key={order} alone title={page.event.title} entries={validIn(page)} note={error ? "Saved on this phone" : page.event.dates} onOpen={() => navigation.navigate("EventTickets", { order })} />
          ))}

          {loading ? (
            <View style={styles.loading}>
              <PageLoading label="Loading your bookings" />
            </View>
          ) : error ? (
            <LoadProblem what="Your bookings" message={error} onRetry={load} slim={apart.length > 0} />
          ) : items.length === 0 ? (
            <StateView
              Icon={Luggage} title="No bookings yet"
              message="Your trips will show here."
              actionLabel="Find a stay"
              onAction={() => navigation.navigate("VerifiedStays")}
            />
          ) : (
            <>
              <View style={styles.segment}>
                {tabs.map(({ key, label, count }) => {
                  const on = activeTab === key;
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      onPress={() => setTab(key)}
                      style={[styles.segmentItem, on && styles.segmentOn]}
                    >
                      <AppText variant="caption" weight={on ? "bold" : "medium"} tone={on ? "primary" : "soft"} numberOfLines={1}>
                        {label} {count}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>

              {visible.length === 0 ? (
                <View style={styles.emptyTab}>
                  <AppText variant="caption" tone="muted" style={styles.centerText}>
                    {activeTab === "upcoming" ? "No upcoming stays." : activeTab === "pay" ? "Nothing waiting for payment." : "No past stays yet."}
                  </AppText>
                </View>
              ) : null}

              {visible.map((booking) => (
                <StayPass
                  key={booking.id}
                  booking={booking}
                  ride={rideFor({ propertyId: booking.property?.id, checkIn: booking.checkIn, checkOut: booking.checkOut }, rides)}
                  sharing={sharingId === booking.id}
                  onAction={() => openBookingAction(booking)}
                  onAddTransport={() => addTransport(booking)}
                  onOpenRide={(ride) => navigation.navigate("RideDetail", { id: ride.id, ref: ride.rideReference })}
                  onReceipt={() => setReceiptFor(booking)}
                  onTickets={(order) => navigation.navigate("EventTickets", { order })}
                  onShare={() => void shareStay(booking)}
                  onMove={() => (booking.bookingReference ? navigation.navigate("MoveStay", { reference: booking.bookingReference, title: booking.property?.title || undefined }) : undefined)}
                  onCancel={() =>
                    booking.bookingCode
                      ? navigation.navigate("CancelBooking", { reference: booking.bookingReference, bookingCode: booking.bookingCode, propertyTitle: booking.property?.title || "NoLSAF stay" })
                      : undefined
                  }
                />
              ))}

              {activeTab === "pay" && groups.closed.length ? (
                <>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: showClosed }} onPress={() => setShowClosed((v) => !v)} style={styles.foldRow}>
                    <Archive color={colors.softText} size={15} />
                    <AppText variant="caption" tone="soft" style={styles.flex}>
                      {groups.closed.length} expired {groups.closed.length === 1 ? "draft" : "drafts"}
                    </AppText>
                    <ChevronDown color={colors.softText} size={15} style={showClosed ? styles.chevronUp : undefined} />
                  </Pressable>
                  {showClosed
                    ? groups.closed.map((booking) => (
                        <StayPass
                          key={booking.id}
                          booking={booking}
                          ride={null}
                          sharing={false}
                          onAction={() => openBookingAction(booking)}
                          onAddTransport={() => undefined}
                          onOpenRide={() => undefined}
                          onReceipt={() => undefined}
                          onTickets={() => undefined}
                          onShare={() => undefined}
                          onMove={() => undefined}
                          onCancel={() => undefined}
                        />
                      ))
                    : null}
                </>
              ) : null}
            </>
          )}
        </View>
      </SafeScreen>

      <CustomerBottomNav active="MyBookings" />

      {receiptFor && token ? (
        <StayReceiptSheet
          visible
          token={token}
          bookingKey={receiptFor.bookingReference || receiptFor.id}
          bookingCode={receiptFor.bookingCode}
          propertyTitle={receiptFor.property?.title || "NoLSAF stay"}
          checkIn={receiptFor.checkIn}
          checkOut={receiptFor.checkOut}
          amountLabel={formatAmount(paidTogether(receiptFor))}
          bookedLabel={bookedSpaceLabel(receiptFor)}
          onClose={() => setReceiptFor(null)}
        />
      ) : null}
    </View>
  );
}

function Pill({ Icon, label, count, onPress }: { Icon: LucideIcon; label: string; count?: number | null; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
      <Icon color={colors.primary} size={14} />
      <AppText variant="caption" weight="medium" numberOfLines={1}>
        {label}
      </AppText>
      {count ? (
        <AppText variant="caption" weight="bold" tone="primary">
          {count}
        </AppText>
      ) : null}
    </Pressable>
  );
}

type StepState = "done" | "now" | "todo" | "optional";

/**
 * One stay as a pass: what and when, then Booked, Paid, Ride, Check-in on one track,
 * then the one thing to do. The ride is optional: without one the track runs past it
 * to check-in, and a ride booked anywhere (while booking or later) shows as done.
 */
function StayPass({
  booking,
  ride,
  sharing,
  onAction,
  onAddTransport,
  onOpenRide,
  onReceipt,
  onTickets,
  onShare,
  onMove,
  onCancel
}: {
  booking: BookingListItem;
  ride: RideListItem | null;
  sharing: boolean;
  onAction: () => void;
  onAddTransport: () => void;
  onOpenRide: (ride: RideListItem) => void;
  onReceipt: () => void;
  onTickets: (order: string) => void;
  onShare: () => void;
  onMove: () => void;
  onCancel: () => void;
}) {
  const stage = stayStage(booking);
  const order = orderIn(booking.event?.tickets);
  const draft = isDraftBooking(booking);
  const past = isPastStay(booking);
  const hold = draft ? paymentHold(booking) : null;
  const payable = draft && draftPayability(booking).canPay;
  const closed = draft && !payable && !hold;
  const moving = Boolean(booking.moving) && !draft && !past;
  const paid = !draft && booking.isPaid;
  const title = booking.property?.title || "NoLSAF stay";
  const area = [booking.property?.district, booking.property?.regionName || booking.property?.city].filter(Boolean).join(", ");
  const nights = nightsOf(booking);
  const dates = [shortDay(booking.checkIn), shortDay(booking.checkOut)].filter(Boolean).join(" to ");
  const space = bookedSpaceLabel(booking);
  const when = closed ? null : draft ? (hold ? null : heldFor(booking)) : past ? null : countdown(booking);
  const staying = when === "staying now";
  const amount = formatAmount(paidTogether(booking));
  const failed = payable && (booking.paymentOutcome === "FAILED" || booking.paymentOutcome === "NO_RESULT" || paymentCaseClosedNotPaid(booking));
  const checkIn = booking.checkIn ? new Date(booking.checkIn) : null;
  const tileOk = Boolean(checkIn && !Number.isNaN(checkIn.getTime()));

  const steps: Array<{ label: string; state: StepState }> = [
    { label: "Booked", state: "done" },
    { label: draft ? "Pay" : "Paid", state: paid || past ? "done" : closed ? "todo" : "now" },
    { label: "Ride", state: ride ? "done" : "optional" },
    { label: past || staying ? "Checked in" : "Check-in", state: past || staying ? "done" : paid ? "now" : "todo" }
  ];

  return (
    <View style={[styles.pass, closed && styles.passMuted]}>
      <View style={styles.passTop}>
        <View style={[styles.dateTile, draft && !closed && styles.dateTileWarn, (closed || past) && styles.dateTileMuted]}>
          {tileOk && checkIn ? (
            <>
              <AppText variant="bodySmall" weight="bold" style={{ color: draft && !closed ? colors.warningText : closed || past ? colors.softText : colors.primary }}>
                {checkIn.getDate()}
              </AppText>
              <AppText variant="caption" weight="bold" style={[styles.dateMonth, { color: draft && !closed ? colors.warningText : closed || past ? colors.softText : colors.primary }]}>
                {checkIn.toLocaleDateString("en-GB", { month: "short" }).toUpperCase()}
              </AppText>
            </>
          ) : (
            <Clock3 color={colors.softText} size={16} />
          )}
        </View>
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
            {title}
          </AppText>
          {area ? (
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {area}
            </AppText>
          ) : null}
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {[dates || "Dates pending", nights ? `${nights} ${nights === 1 ? "night" : "nights"}` : null, space].filter(Boolean).join(" · ")}
          </AppText>
        </View>
        {when ? (
          <AppText variant="caption" weight="semiBold" style={[styles.when, { color: draft ? colors.warningText : staying ? colors.success : colors.softText }]}>
            {when}
          </AppText>
        ) : closed ? (
          <AppText variant="caption" weight="semiBold" style={[styles.when, { color: colors.danger }]}>
            {stage.label}
          </AppText>
        ) : null}
      </View>

      {!closed ? (
        <View style={styles.track}>
          {steps.map((step, index) => (
            <View key={step.label} style={styles.step}>
              {index > 0 ? <View style={[styles.link, // A skipped ride never breaks the line: the track runs past it to check-in.
                (steps[index - 1].state === "done" || (steps[index - 1].state === "optional" && steps[index - 2]?.state === "done")) && step.state !== "todo" && styles.linkDone]} /> : null}
              <View
                style={[
                  styles.dot,
                  step.state === "done" && styles.dotDone,
                  step.state === "now" && styles.dotNow,
                  step.state === "optional" && styles.dotOptional
                ]}
              >
                {step.state === "done" ? <Check color={colors.white} size={9} strokeWidth={3} /> : null}
              </View>
              <AppText
                variant="caption"
                weight={step.state === "now" ? "bold" : "medium"}
                tone={step.state === "done" ? "default" : "soft"}
                style={[styles.stepLabel, step.state === "now" && { color: colors.warningText }]}
                numberOfLines={1}
              >
                {step.label}
              </AppText>
              {step.state === "optional" ? (
                <AppText variant="caption" tone="soft" style={styles.stepHint}>
                  optional
                </AppText>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {failed || hold ? (
        <View style={[styles.note, hold ? styles.noteInfo : styles.noteDanger]}>
          {hold ? <Clock3 color={colors.info} size={13} /> : <AlertTriangle color={colors.danger} size={13} />}
          <AppText variant="caption" style={[styles.flex, { color: hold ? colors.info : colors.danger }]}>
            {hold ? hold.detail : stage.detail}
          </AppText>
        </View>
      ) : null}

      {booking.event && order ? <TicketRow title={booking.event.title} entries={booking.event.entries} onOpen={() => onTickets(order)} /> : null}

      {booking.movedFrom && !past && !moving ? (
        <Pressable accessibilityRole="button" onPress={onMove} style={styles.moved}>
          <Route color={colors.primary} size={14} />
          <AppText variant="caption" style={styles.flex} numberOfLines={2}>Moved here from {booking.movedFrom.title}{booking.codeStatus === "ACTIVE" ? ". Use the new code" : ""}</AppText>
          <ChevronRight color={colors.softText} size={14} />
        </Pressable>
      ) : null}

      {/* The one next step */}
      <View style={[styles.foot, moving && styles.footMove]}>
        {moving ? (
          <>
            <Route color={colors.warningText} size={16} />
            <View style={styles.flex}>
              <AppText variant="label" weight="bold" numberOfLines={1}>This stay is being moved</AppText>
              <AppText variant="caption" tone="muted" numberOfLines={1}>Same dates, nothing more to pay</AppText>
            </View>
            <Pressable accessibilityRole="button" onPress={onMove} style={({ pressed }) => [styles.btn, pressed && styles.pressed]}><AppText variant="caption" weight="bold" tone="inverse">See the move</AppText></Pressable>
          </>
        ) : draft ? (
          <>
            <AppText variant="caption" weight="bold" tone={closed ? "muted" : "default"} style={styles.flex} numberOfLines={1}>
              {closed ? (amount ? `Previous estimate ${amount}` : "Check current price") : amount || "Amount pending"}
            </AppText>
            {hold ? (
              <AppText variant="caption" weight="bold" style={{ color: colors.info }}>
                {hold.label}
              </AppText>
            ) : (
              <Pressable accessibilityRole="button" onPress={onAction} style={({ pressed }) => [closed ? styles.btnGhost : styles.btn, pressed && styles.pressed]}>
                <AppText variant="caption" weight="bold" tone={closed ? "primary" : "inverse"}>
                  {stage.actionLabel}
                </AppText>
              </Pressable>
            )}
          </>
        ) : past ? (
          <>
            <AppText variant="caption" tone="muted" style={styles.flex} numberOfLines={1}>
              {amount ? `Paid ${amount}` : "Stay completed"}
            </AppText>
            {booking.bookingCode ? (
              <Pressable accessibilityRole="button" onPress={onReceipt} style={styles.linkBtn} hitSlop={6}>
                <ReceiptText color={colors.primary} size={13} />
                <AppText variant="caption" weight="bold" tone="primary">Receipt</AppText>
              </Pressable>
            ) : null}
          </>
        ) : ride ? (
          <Pressable accessibilityRole="button" onPress={() => onOpenRide(ride)} style={styles.footRow}>
            <Car color={ride.status === "PAYMENT_PENDING" ? colors.warning : colors.success} size={14} />
            <AppText variant="caption" style={styles.flex} numberOfLines={1}>
              {ride.status === "PAYMENT_PENDING" ? "Ride not paid yet" : "Ride set"}{rideWhen(ride) ? ` · ${rideWhen(ride)}` : ""}
            </AppText>
            {ride.status === "PAYMENT_PENDING" ? <Pressable accessibilityRole="button" hitSlop={10} onPress={onAddTransport}><AppText variant="caption" weight="bold" tone="primary">Change</AppText></Pressable> : null}
            <ChevronRight color={colors.softText} size={14} />
          </Pressable>
        ) : (
          <>
            <Car color={colors.primary} size={14} />
            <AppText variant="caption" tone="muted" style={styles.flex} numberOfLines={1}>
              Need a ride to the stay?
            </AppText>
            <Pressable accessibilityRole="button" onPress={onAddTransport} style={({ pressed }) => [styles.btnGhost, pressed && styles.pressed]}>
              <AppText variant="caption" weight="bold" tone="primary">Add a ride</AppText>
            </Pressable>
          </>
        )}
      </View>

      {/* Quiet extras on a paid stay */}
      {paid && !past ? (
        <View style={styles.extras}>
          {booking.bookingCode ? (
            <Pressable accessibilityRole="button" onPress={onReceipt} style={styles.linkBtn} hitSlop={6}>
              <ReceiptText color={colors.softText} size={13} />
              <AppText variant="caption" tone="soft">Receipt</AppText>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={onShare} style={styles.linkBtn} hitSlop={6} disabled={sharing}>
            {sharing ? <ActivityIndicator color={colors.softText} size="small" /> : <Share2 color={colors.softText} size={13} />}
            <AppText variant="caption" tone="soft">Share trip</AppText>
          </Pressable>
          {booking.bookingReference && !moving ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Something is wrong with this stay" onPress={onMove} style={styles.linkBtn} hitSlop={6}>
              <LifeBuoy color={colors.softText} size={13} />
              <AppText variant="caption" tone="soft">Problem</AppText>
            </Pressable>
          ) : null}
          {booking.bookingCode && !moving ? (
            <Pressable accessibilityRole="button" onPress={onCancel} style={[styles.linkBtn, styles.cancelLink]} hitSlop={6}>
              <Ban color={colors.danger} size={13} />
              <AppText variant="caption" tone="danger">Cancel</AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  screen: { paddingBottom: spacing[8] },
  stack: { gap: spacing[3] },
  flex: { flex: 1, minWidth: 0 },
  centerText: { textAlign: "center" },
  pressed: { opacity: 0.75 },
  head: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  pillScroll: { flexGrow: 0 },
  pills: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  pill: {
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
  loading: { alignItems: "center", justifyContent: "center", gap: spacing[2], padding: spacing[6] },
  segment: { flexDirection: "row", borderRadius: radius.md, backgroundColor: colors.brand[50], padding: 3, gap: 3 },
  segmentItem: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, paddingVertical: 7 },
  segmentOn: { backgroundColor: colors.white, ...shadows.card },
  emptyTab: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, padding: spacing[4] },
  pass: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, overflow: "hidden" },
  passMuted: { opacity: 0.85 },
  passTop: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], padding: spacing[3] },
  dateTile: { width: 42, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  dateTileWarn: { backgroundColor: colors.warningSurface },
  dateTileMuted: { backgroundColor: "#f3f4f6" },
  dateMonth: { fontSize: 9, lineHeight: 11, marginTop: -2 },
  when: { marginTop: 1 },
  track: { flexDirection: "row", paddingHorizontal: spacing[2], paddingBottom: spacing[2] },
  step: { flex: 1, alignItems: "center", gap: 3 },
  link: { position: "absolute", top: 6, right: "50%", width: "100%", height: 2, backgroundColor: colors.brand[100] },
  linkDone: { backgroundColor: colors.primary },
  dot: {
    width: 14,
    height: 14,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center"
  },
  dotDone: { borderColor: colors.primary, backgroundColor: colors.primary },
  dotNow: { borderColor: colors.warning, backgroundColor: colors.warningSurface },
  dotOptional: { borderStyle: "dashed", borderColor: colors.softText },
  stepLabel: { fontSize: 10.5, lineHeight: 13 },
  stepHint: { fontSize: 9, lineHeight: 11, marginTop: -3 },
  note: { flexDirection: "row", alignItems: "flex-start", gap: 6, marginHorizontal: spacing[3], marginBottom: spacing[2], borderRadius: radius.md, padding: spacing[2] },
  noteDanger: { backgroundColor: "#fef2f2" },
  noteInfo: { backgroundColor: "#eef2ff" },
  foot: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    minHeight: 44
  },
  footMove: { backgroundColor: "#fff6e9" },
  moved: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingHorizontal: spacing[3], backgroundColor: "#eef8f5" },
  footRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  btn: { borderRadius: radius.md, backgroundColor: colors.primary, paddingHorizontal: spacing[3], paddingVertical: 6 },
  btnGhost: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary, paddingHorizontal: spacing[3], paddingVertical: 5 },
  extras: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[4],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: "#fafbfb",
    paddingHorizontal: spacing[3],
    paddingVertical: 7
  },
  linkBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  cancelLink: { marginLeft: "auto" },
  foldRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  chevronUp: { transform: [{ rotate: "180deg" }] }
});
