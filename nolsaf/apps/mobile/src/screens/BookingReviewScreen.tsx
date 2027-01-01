import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ArrowRight,
  BedDouble,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Lock,
  Minus,
  Plus,
  ShieldCheck,
  XCircle
} from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import {
  createBooking,
  createInvoiceFromBooking,
  fetchSystemCommission,
  getPropertyCommission,
  priceWithCommission,
  type CreateBookingInput,
  type CreateBookingResult,
  type GuestSex
} from "../bookings";
import {
  LoadProblem,
  PageLoading,
  AppButton,
  AppCard,
  AppInput,
  AppStack,
  AppText,
  BottomActionBar,
  CalendarRangeSheet,
  SafeScreen,
  ScreenHeader,
  StayPrice,
  TransportBundle,
  type TransportSelection
} from "../components";
import { EventRunners } from "../components/event/EventRunners";
import { useEventOffer } from "../components/event/useEventOffer";
import { convertFromTzs, formatCurrency, useCurrency } from "../currency";
import { entryWord, eventBill, missingFor, mostRunners, NOBODY, readyRunner, type Runner } from "../events/eventEntry";
import { visitForBooking } from "../events/visit";
import { ApiError } from "../lib/apiClient";
import { capTzPhoneInput, normalizeTzPhone } from "../lib/phone";
import { fetchTransportAvailability } from "../lib/serviceAvailability";
import { RootStackParamList } from "../navigation/types";
import {
  fetchAvailabilityRange,
  fetchPropertyDetail,
  getStayBookingStyle,
  normalizeRoom,
  occupancyPrice,
  resolveBookingAvailability,
  resolveRoomOptionIndex,
  type PublicPropertyDetail
} from "../properties";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "BookingReview">;

const SEX_OPTIONS: GuestSex[] = ["Male", "Female", "Other"];

function labelize(value: string): string {
  return String(value || "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function ymdToIso(ymd: string): string {
  // Noon local avoids any timezone day-shift when converting to ISO.
  return new Date(`${ymd}T12:00:00`).toISOString();
}

function nightsBetween(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0;
  const a = new Date(`${checkIn}T00:00:00`).getTime();
  const b = new Date(`${checkOut}T00:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return Math.max(1, Math.round((b - a) / 86400000));
}

function formatPretty(ymd: string): string {
  if (!ymd) return "Select";
  const d = new Date(`${ymd}T00:00:00`);
  return isNaN(d.getTime()) ? ymd : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function Stepper({
  value,
  onChange,
  min = 0,
  max = 99
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <View style={styles.stepper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Decrease"
        disabled={value <= min}
        onPress={() => onChange(Math.max(min, value - 1))}
        style={[styles.stepperBtn, value <= min && styles.stepperBtnOff]}
      >
        <Minus color={value <= min ? colors.softText : colors.primary} size={16} />
      </Pressable>
      <AppText variant="bodySmall" weight="bold" style={styles.stepperValue}>
        {value}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Increase"
        disabled={value >= max}
        onPress={() => onChange(Math.min(max, value + 1))}
        style={[styles.stepperBtn, value >= max && styles.stepperBtnOff]}
      >
        <Plus color={value >= max ? colors.softText : colors.primary} size={16} />
      </Pressable>
    </View>
  );
}

/** A read-only detail pulled from the verified account. Locked so it cannot be
 *  edited, mirroring AppInput's layout for a consistent look. */
function LockedField({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.lockWrap}>
      <View style={styles.lockLabelRow}>
        <AppText variant="label" weight="semiBold" tone="muted">
          {label}
        </AppText>
        <View style={styles.lockTag}>
          <Lock color={colors.success} size={11} />
          <AppText variant="caption" weight="semiBold" tone="success">
            From your account
          </AppText>
        </View>
      </View>
      <View style={styles.lockedBox}>
        <AppText variant="body" weight="semiBold" numberOfLines={1} style={styles.flex}>
          {value}
        </AppText>
        <Lock color={colors.softText} size={15} />
      </View>
    </View>
  );
}

export function BookingReviewScreen({ navigation, route }: Props) {
  const { token, user } = useAuth();
  const { currency: displayCurrency, tzsPerUnit, ratesStale } = useCurrency();
  const { propertyId, propertySlug, propertyTitle, eventSlug } = route.params;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detail, setDetail] = useState<PublicPropertyDetail | null>(null);
  const [commission, setCommission] = useState(0);

  const [checkIn, setCheckIn] = useState(route.params.checkIn || "");
  const [checkOut, setCheckOut] = useState(route.params.checkOut || "");
  const [calendarVisible, setCalendarVisible] = useState(false);

  const [roomCode, setRoomCode] = useState<string | null>(route.params.roomCode ?? null);
  const [rooms, setRooms] = useState(1);
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [pets, setPets] = useState(0);

  const [guestName, setGuestName] = useState(user?.fullName || user?.name || "");
  const [guestPhone, setGuestPhone] = useState(user?.phone || "");
  const [guestEmail, setGuestEmail] = useState(user?.email || "");
  const [nationality, setNationality] = useState("");
  const [sex, setSex] = useState<GuestSex | "">("");

  const [roomAvailability, setRoomAvailability] = useState<Array<number | null | undefined>>([]);
  const [propertyAvailability, setPropertyAvailability] = useState<number | null | undefined>(undefined);
  const [availLoading, setAvailLoading] = useState(false);
  const [availabilityRetry, setAvailabilityRetry] = useState(0);

  const [transport, setTransport] = useState<TransportSelection>({
    include: false,
    fare: 0,
    fareSubtotal: 0,
    surgeMultiplier: 1,
    surgeAmount: 0,
    ready: true,
    fields: {}
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [runners, setRunners] = useState<Runner[]>([]);
  /** Counted, so each try to go on shows what is missing again. */
  const [runnersChecked, setRunnersChecked] = useState(false);
  const page = useRef<ScrollView>(null);
  const runnersAt = useRef(0);
  /** A booking already made from exactly these answers: trying again finishes it instead of making another. */
  const made = useRef<{ from: string; booking: CreateBookingResult } | null>(null);

  const onTransportChange = useCallback((sel: TransportSelection) => setTransport(sel), []);

  // Ride add-on is gated per property area by the same admin control the web uses.
  const [rideGate, setRideGate] = useState<{ enabled: boolean; reason: string | null }>({ enabled: true, reason: null });
  useEffect(() => {
    let alive = true;
    fetchTransportAvailability(propertyId)
      .then((gate) => {
        if (alive) setRideGate({ enabled: gate.enabled, reason: gate.reason });
      })
      .catch(() => {
        // Fail open: offer the ride add-on if we cannot reach the gate endpoint.
      });
    return () => {
      alive = false;
    };
  }, [propertyId]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [d, sys] = await Promise.all([fetchPropertyDetail(propertySlug || propertyId), fetchSystemCommission()]);
      setDetail(d);
      setCommission(getPropertyCommission(d.services, sys));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load this stay.");
    } finally {
      setLoading(false);
    }
  }, [propertyId, propertySlug]);

  useEffect(() => {
    load();
  }, [load]);

  // Autofill the guest details from the signed-in account. Only fills blanks so
  // it never clobbers what the user is typing, and it runs once the account is
  // available (the profile may resolve after first render).
  useEffect(() => {
    if (!user) return;
    setGuestName((prev) => prev || user.fullName || user.name || "");
    setGuestPhone((prev) => prev || user.phone || "");
    setGuestEmail((prev) => prev || user.email || "");
  }, [user]);

  const roomOptions = useMemo(() => {
    if (!detail) return [];
    return (detail.roomsSpec || []).map((r, i) => normalizeRoom(r, i, detail.currency, detail.basePrice));
  }, [detail]);
  // Three booking styles, matching web: by the room, the entire place, or separate units.
  // Separate units book like rooms (pick a type, choose how many) but read as whole units.
  const bookingStyle = detail ? getStayBookingStyle(detail) : "ROOM";
  const entireUnit = bookingStyle === "ENTIRE";
  const unitsListing = bookingStyle === "UNITS";
  const roomWord = unitsListing ? "unit" : "room";
  const roomsWord = unitsListing ? "units" : "rooms";

  const selectedRoomIndex = useMemo(() => {
    const selected = resolveRoomOptionIndex(roomOptions, roomCode);
    return selected ?? ((entireUnit || unitsListing) && roomOptions.length === 1 ? 0 : null);
  }, [roomOptions, roomCode, entireUnit, unitsListing]);
  const selectedRoom = selectedRoomIndex == null ? null : roomOptions[selectedRoomIndex] ?? null;
  // One value for both availability and booking. The room's own code keeps a
  // Single with 1 Queen distinct from a Single with 1 King; the room type is
  // the fallback for listings saved before codes existed.
  const selectedRoomCode = selectedRoom ? selectedRoom.sourceCode || selectedRoom.roomType : null;

  const currency = detail?.currency || "TZS";
  const priceSelectionReady = roomOptions.length === 0 || selectedRoom != null;
  const netPerNight = selectedRoom?.pricePerNight ?? (roomOptions.length === 0 && detail?.basePrice ? Number(detail.basePrice) : 0);
  const grossPerNight = priceWithCommission(netPerNight, commission);
  const nights = nightsBetween(checkIn, checkOut);
  const units = entireUnit ? 1 : rooms;
  const guestCount = adults + children;
  const occupancy = occupancyPrice(selectedRoom, guestCount, units, commission);
  const capacityLimit = occupancy.maximumGuests ?? (entireUnit && detail?.maxGuests ? detail.maxGuests : null);
  const capacityExceeded = capacityLimit != null && guestCount > capacityLimit;
  const baseStaySubtotal = grossPerNight * Math.max(1, nights) * units;
  const extraGuestSubtotal = occupancy.extraGuests * occupancy.grossExtraGuestFee * Math.max(1, nights);
  const subtotal = Math.round((baseStaySubtotal + extraGuestSubtotal) * 100) / 100;
  const transportFare = transport.include ? transport.fare : 0;
  // Entries of a sponsored event this place hosts on these nights. The room named is the one the booking will name.
  const event = useEventOffer(detail && checkIn && checkOut && nights > 0 && priceSelectionReady && currency.toUpperCase() === "TZS" ? { propertyId, checkIn, checkOut, rooms: units, guests: guestCount, room: selectedRoomCode } : null);
  const offer = event.offer;
  const running = offer && !offer.soldOut ? runners : [];
  const forEvent = Boolean(offer && (running.length || offer.slug === eventSlug));
  const bill = forEvent && offer ? eventBill(offer, subtotal, running.length) : null;
  // Somebody who came from the event most likely runs, so one runner is ready to fill in.
  const offered = Boolean(offer && !offer.soldOut && offer.slug === eventSlug);
  useEffect(() => {
    if (offered) setRunners((now) => (now.length ? now : [{ ...NOBODY, name: guestName, phone: guestPhone }]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offered]);
  // The price of the event is not known yet, or could not be asked for by somebody who came for it.
  const eventWaits = event.asking ? Boolean(offer || eventSlug) : event.failed && Boolean(eventSlug);
  const total = (bill ? bill.stay + bill.entries : subtotal) + transportFare;
  const isTzsStay = currency.toUpperCase() === "TZS";
  const formatStayAmount = (amount: number): string => {
    if (!isTzsStay) return `${amount.toLocaleString()} ${currency}`;
    const converted = convertFromTzs(amount, displayCurrency, tzsPerUnit);
    return converted == null ? formatCurrency(amount, "TZS") : formatCurrency(converted, displayCurrency);
  };

  // Check every displayed room by its exact stable identity. This lets the UI
  // disable only unavailable variants instead of treating one selected room as
  // proof that the whole property is sold out.
  useEffect(() => {
    if (!checkIn || !checkOut || nights <= 0) {
      setRoomAvailability([]);
      setPropertyAvailability(undefined);
      setAvailLoading(false);
      return;
    }
    let cancelled = false;
    setAvailLoading(true);
    setRoomAvailability(roomOptions.map(() => undefined));
    setPropertyAvailability(undefined);

    const request = roomOptions.length
      ? Promise.all(
          roomOptions.map(async (room) => {
            try {
              const filter = room.sourceCode ? { roomCode: room.sourceCode } : { roomType: room.roomType };
              const res = await fetchAvailabilityRange(propertyId, checkIn, checkOut, filter);
              return res.items[0]?.roomsAvailable ?? null;
            } catch {
              return null;
            }
          })
        ).then((values) => {
          if (!cancelled) setRoomAvailability(values);
        })
      : fetchAvailabilityRange(propertyId, checkIn, checkOut)
          .then((res) => {
            if (!cancelled) setPropertyAvailability(res.items[0]?.roomsAvailable ?? null);
          })
          .catch(() => {
            if (!cancelled) setPropertyAvailability(null);
          });

    request.finally(() => {
      if (!cancelled) setAvailLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [propertyId, checkIn, checkOut, nights, roomOptions, availabilityRetry]);

  const avail = roomOptions.length > 0 ? (selectedRoomIndex == null ? undefined : roomAvailability[selectedRoomIndex]) : propertyAvailability;
  const availability = resolveBookingAvailability({
    hasValidDates: !!checkIn && !!checkOut && nights > 0,
    requiresRoomSelection: roomOptions.length > 0,
    roomSelected: selectedRoomIndex != null,
    loading: availLoading,
    availableRooms: avail,
    requestedRooms: units
  });
  const soldOut = availability.status === "sold_out";
  const showTotal = availability.showTotal && priceSelectionReady && !eventWaits;
  const selectedRoomLabel = selectedRoom ? labelize(selectedRoom.roomType) : `Selected ${roomWord}`;
  const availabilityMessage = (() => {
    switch (availability.status) {
      case "dates_required":
        return "Choose check-in and check-out dates before pricing.";
      case "room_required":
        return entireUnit ? "Select the place before pricing." : `Select an available ${roomWord} before pricing.`;
      case "checking":
        return entireUnit ? "Checking the place for your dates..." : `Checking live ${roomWord} availability...`;
      case "unknown":
        return "Availability could not be confirmed. Retry before payment.";
      case "sold_out":
        return entireUnit ? "The place is unavailable for your dates. Try other dates." : `${selectedRoomLabel} is sold out for your dates. Choose another ${roomWord}.`;
      case "insufficient":
        return entireUnit ? "The place is unavailable for your dates. Try other dates." : `Only ${avail} ${Number(avail) === 1 ? `${roomWord} is` : `${roomsWord} are`} available. Reduce the number of ${roomsWord} or choose another option.`;
      default:
        return `${avail} available for your dates`;
    }
  })();
  const phoneValid = !!normalizeTzPhone(guestPhone);

  // Lock the details that come from the verified account so they cannot be edited.
  const nameLocked = !!(user?.fullName || user?.name);
  const phoneLocked = !!user?.phone && phoneValid;
  const emailLocked = !!user?.email;
  const roomOk = roomOptions.length === 0 || selectedRoomIndex != null;
  const canContinue =
    !!checkIn &&
    !!checkOut &&
    nights > 0 &&
    availability.canBook &&
    !capacityExceeded &&
    roomOk &&
    guestName.trim().length >= 2 &&
    phoneValid &&
    transport.ready &&
    !eventWaits &&
    !submitting;

  async function handleContinue() {
    if (!detail) return;
    setError(null);

    if (!checkIn || !checkOut || nights <= 0) {
      setError("Please choose your check in and check out dates.");
      return;
    }
    if (!availability.canBook) {
      setError(availabilityMessage);
      return;
    }
    if (capacityExceeded) {
      setError(`This selection sleeps up to ${capacityLimit} guests. Reduce the guest count or choose another ${roomWord}.`);
      return;
    }
    if (guestName.trim().length < 2) {
      setError("Please enter the guest's full name.");
      return;
    }
    const phoneForApi = normalizeTzPhone(guestPhone);
    if (!phoneForApi) {
      setError("Enter a valid phone, for example 0712 345 678 or +255 712 345 678.");
      return;
    }
    const emailForApi = guestEmail.trim().replace(/\s+/g, "");

    const unready = running.findIndex((runner) => missingFor(runner));
    if (offer && (unready >= 0 || running.length > mostRunners(offer))) {
      setRunnersChecked(true);
      setError(unready >= 0 ? `Runner ${unready + 1} still needs ${missingFor(running[unready])?.words}.` : `Only ${entryWord(mostRunners(offer))} left. Take a runner off to go on.`);
      page.current?.scrollTo({ y: Math.max(0, runnersAt.current - spacing[2]), animated: true });
      return;
    }

    if (!nationality.trim()) {
      setError("Please enter your nationality.");
      return;
    }
    if (!sex) {
      setError("Please select your sex.");
      return;
    }

    if (transport.include && !transport.ready) {
      setError("Please finish the ride steps, or slide back to No ride.");
      return;
    }

    setSubmitting(true);
    try {
      const input: CreateBookingInput = {
        propertyId,
        checkIn: ymdToIso(checkIn),
        checkOut: ymdToIso(checkOut),
        guestName: guestName.trim(),
        guestPhone: phoneForApi,
        guestEmail: emailForApi || null,
        nationality: nationality.trim() || null,
        sex: sex || null,
        adults,
        children,
        pets,
        rooms: units,
        // Never the array index: it is a screen position, not an identity, and
        // the stored roomCode is read back by availability, payment, and NRMS.
        roomCode: selectedRoomCode,
        ...(transport.include ? transport.fields : {}),
        ...(await visitForBooking()),
        ...(bill && offer ? { event: { programme: offer.key, runners: running.map(readyRunner) } } : {})
      };
      const from = JSON.stringify(input);
      const booking = made.current?.from === from ? made.current.booking : await createBooking(token, input);
      made.current = { from, booking };

      const invoice = await createInvoiceFromBooking(booking.bookingId, booking.bookingAccessToken);

      navigation.replace("BookingPayment", {
        invoiceId: invoice.invoiceId,
        accessToken: invoice.accessToken
      });
    } catch (err) {
      const api = err as ApiError;
      setError(api?.message || "Could not start your booking. Please try again.");
      // Entries may have gone, or the booking kept here may be too old: both are asked for again.
      if (api?.status && api.status >= 400 && api.status < 500) made.current = null;
      if (api?.status === 409 && offer) event.again();
      setSubmitting(false);
    }
  }

  function handleBottomAction() {
    if (availability.status === "dates_required") {
      setCalendarVisible(true);
      return;
    }
    if (availability.status === "unknown") {
      setAvailabilityRetry((value) => value + 1);
      return;
    }
    if (eventWaits && event.failed) return event.again();
    handleContinue();
  }

  const bottomActionTitle = (() => {
    if (availability.canBook && eventWaits) return event.failed ? "Retry the event" : "Checking entries";
    switch (availability.status) {
      case "dates_required":
        return "Choose dates";
      case "room_required":
        return `Select a ${roomWord}`;
      case "checking":
        return "Checking availability";
      case "unknown":
        return "Retry availability";
      case "sold_out":
        return entireUnit ? "Place unavailable" : unitsListing ? "Unit unavailable" : "Room unavailable";
      case "insufficient":
        return `Not enough ${roomsWord}`;
      default:
        return "Continue to payment";
    }
  })();

  const bottomActionDisabled =
    availability.status === "dates_required" || availability.status === "unknown" || (availability.canBook && event.failed && Boolean(eventSlug)) ? false : !canContinue;

  if (loading) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Review booking" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <PageLoading label="Loading your booking" />
        </View>
      </SafeScreen>
    );
  }

  if (loadError || !detail) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Review booking" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <LoadProblem what="This stay" message={loadError || "Stay not found."} onRetry={load} />
        </View>
      </SafeScreen>
    );
  }

  const location = [detail.regionName, detail.district, detail.city].filter(Boolean).join(", ");
  const cover = detail.images?.[0] || null;

  return (
    <View style={styles.flex}>
      <SafeScreen contentStyle={styles.body} scrollRef={page}>
        <ScreenHeader title="Review booking" subtitle="Confirm the details, then pay to lock it in." onBack={() => navigation.goBack()} />

        {/* Property summary */}
        <AppCard>
          <View style={styles.propRow}>
            {cover ? (
              <Image source={{ uri: cover }} style={styles.propImage} />
            ) : (
              <View style={[styles.propImage, styles.propImageEmpty]} />
            )}
            <View style={styles.flex}>
              <AppText variant="titleSm" weight="bold" numberOfLines={2}>
                {detail.title || propertyTitle || "Stay"}
              </AppText>
              {location ? (
                <AppText variant="caption" tone="muted" numberOfLines={2}>
                  {location}
                </AppText>
              ) : null}
              <View style={styles.verifiedRow}>
                <ShieldCheck color={colors.success} size={13} />
                <AppText variant="caption" weight="semiBold" tone="success">
                  Verified stay
                </AppText>
              </View>
            </View>
          </View>
        </AppCard>

        {/* Dates */}
        <AppCard>
          <AppStack gap={3}>
            <AppText variant="label" weight="bold" tone="muted">
              YOUR DATES
              <AppText variant="label" weight="bold" tone="danger">
                {" *"}
              </AppText>
            </AppText>
            {checkIn && checkOut && nights > 0 ? (
              <Pressable accessibilityRole="button" onPress={() => setCalendarVisible(true)} style={styles.dateCard}>
                <View style={styles.dateCol}>
                  <AppText variant="caption" weight="semiBold" tone="muted">
                    CHECK IN
                  </AppText>
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                    {formatPretty(checkIn)}
                  </AppText>
                </View>
                <View style={styles.dateMid}>
                  <View style={styles.nightsPill}>
                    <AppText variant="caption" weight="bold" tone="primary">
                      {nights} {nights === 1 ? "night" : "nights"}
                    </AppText>
                  </View>
                  <ArrowRight color={colors.softText} size={14} />
                </View>
                <View style={[styles.dateCol, styles.dateColEnd]}>
                  <AppText variant="caption" weight="semiBold" tone="muted">
                    CHECK OUT
                  </AppText>
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                    {formatPretty(checkOut)}
                  </AppText>
                </View>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" onPress={() => setCalendarVisible(true)} style={styles.dateRow}>
                <View style={styles.dateIcon}>
                  <CalendarDays color={colors.primary} size={16} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="bold">
                    Choose your dates
                  </AppText>
                  <AppText variant="caption" tone="soft">
                    Check in and check out
                  </AppText>
                </View>
                <ChevronRight color={colors.softText} size={18} />
              </Pressable>
            )}

            {checkIn && checkOut && nights > 0 ? (
              <View
                style={[
                  styles.availPill,
                  availLoading ? styles.availNeutral : soldOut ? styles.availBad : avail != null ? styles.availOk : styles.availNeutral
                ]}
              >
                {availLoading ? (
                  <AppText variant="caption" weight="semiBold" tone="muted">
                    Checking availability...
                  </AppText>
                ) : selectedRoomIndex == null && roomOptions.length > 0 ? (
                  <AppText variant="caption" weight="semiBold" tone="muted">
                    Select a room to see confirmed availability
                  </AppText>
                ) : avail != null ? (
                  <>
                    {availability.canBook ? <CheckCircle2 color={colors.success} size={13} /> : <XCircle color={colors.mutedText} size={13} />}
                    <AppText variant="caption" weight="bold" tone={availability.canBook ? "success" : "muted"}>
                      {availabilityMessage}
                    </AppText>
                  </>
                ) : (
                  <AppText variant="caption" weight="semiBold" tone="muted">
                    Availability could not be confirmed. Use Retry availability below.
                  </AppText>
                )}
              </View>
            ) : null}
          </AppStack>
        </AppCard>

        {/* Room */}
        {entireUnit && selectedRoom ? <AppCard>
          <AppStack gap={2}>
            <AppText variant="label" weight="bold" tone="muted">YOUR STAY</AppText>
            <AppText variant="body" weight="bold">Entire {labelize(selectedRoom.roomType)}</AppText>
            <AppText variant="caption" tone="muted">One booking includes every bedroom in this place.</AppText>
            {selectedRoom.bedrooms.map((bedroom, index) => <View key={`${bedroom.name}-${index}`} style={styles.priceRow}>
              <AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{bedroom.name}</AppText>
              <AppText variant="caption" tone="muted">{bedroom.bedsSummary}{bedroom.sleeps ? ` · sleeps ${bedroom.sleeps}` : ""}</AppText>
            </View>)}
            {selectedRoom.maxGuestsPerUnit ? <AppText variant="caption" weight="semiBold" tone="primary">Up to {selectedRoom.maxGuestsPerUnit} guests</AppText> : null}
          </AppStack>
        </AppCard> : roomOptions.length > 0 ? (
          <AppCard>
            <AppStack gap={3}>
              <AppText variant="label" weight="bold" tone="muted">
                {unitsListing ? "UNIT" : "ROOM"}
                <AppText variant="label" weight="bold" tone="danger">
                  {" *"}
                </AppText>
              </AppText>
              {roomOptions.map((room, index) => {
                const active = selectedRoomIndex === index;
                const roomAvail = roomAvailability[index];
                const hasDates = !!checkIn && !!checkOut && nights > 0;
                const roomUnavailable = hasDates && !availLoading && (roomAvail == null || roomAvail <= 0);
                return (
                  <Pressable
                    key={`${room.sourceCode || room.roomType}-${index}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, disabled: roomUnavailable || (hasDates && availLoading) }}
                    disabled={roomUnavailable || (hasDates && availLoading)}
                    onPress={() => setRoomCode(active ? null : String(index))}
                    style={[styles.roomRow, active && styles.roomRowActive, roomUnavailable && styles.roomRowUnavailable]}
                  >
                    <View style={styles.roomIcon}>
                      <BedDouble color={colors.primary} size={16} />
                    </View>
                    <View style={styles.flex}>
                      <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                        {labelize(room.roomType)}
                      </AppText>
                      {room.unitStyle === "UNIT" ? (
                        <AppText variant="caption" tone="soft" numberOfLines={1}>
                          {room.bedrooms.length
                            ? `${room.bedrooms.length} ${room.bedrooms.length === 1 ? "bedroom" : "bedrooms"}, all included`
                            : "Whole unit"}
                          {room.maxGuestsPerUnit ? `, sleeps ${room.maxGuestsPerUnit}` : ""}
                        </AppText>
                      ) : room.bedsSummary ? (
                        <AppText variant="caption" tone="soft" numberOfLines={1}>
                          {room.bedsSummary}
                        </AppText>
                      ) : null}
                      {hasDates ? (
                        <AppText variant="caption" weight="semiBold" tone={roomAvail != null && roomAvail > 0 ? "success" : "muted"} numberOfLines={1}>
                          {availLoading
                            ? "Checking availability..."
                            : roomAvail == null
                              ? "Availability unavailable"
                              : roomAvail > 0
                                ? `${roomAvail} available`
                                : "Sold out"}
                        </AppText>
                      ) : null}
                    </View>
                    {room.pricePerNight != null ? (
                      <AppText variant="caption" weight="semiBold" tone={roomUnavailable ? "muted" : "soft"}>
                        {formatStayAmount(priceWithCommission(room.pricePerNight, commission))}
                      </AppText>
                    ) : null}
                    <View style={[styles.radio, active && styles.radioOn]}>{active ? <View style={styles.radioDot} /> : null}</View>
                  </Pressable>
                );
              })}
            </AppStack>
          </AppCard>
        ) : null}

        {/* Guests + rooms */}
        <AppCard>
          <AppStack gap={3}>
            <AppText variant="label" weight="bold" tone="muted">
              GUESTS
            </AppText>
            <View style={styles.counterRow}>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="semiBold">
                  Adults
                </AppText>
                <AppText variant="caption" tone="soft">
                  Ages 13+
                </AppText>
              </View>
              <Stepper value={adults} onChange={setAdults} min={Math.max(1, running.length - children)} max={30} />
            </View>
            <View style={styles.counterRow}>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="semiBold">
                  Children
                </AppText>
                <AppText variant="caption" tone="soft">
                  Ages 0 to 12
                </AppText>
              </View>
              <Stepper value={children} onChange={setChildren} min={Math.max(0, running.length - adults)} max={30} />
            </View>
            <View style={styles.counterRow}>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="semiBold">
                  Pets
                </AppText>
              </View>
              <Stepper value={pets} onChange={setPets} min={0} max={10} />
            </View>
            <View style={styles.divider} />
            <View style={styles.counterRow}>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="semiBold">
                  {entireUnit ? "Entire place" : unitsListing ? "Units" : "Rooms"}
                </AppText>
                <AppText variant="caption" tone="soft">
                  {entireUnit ? "All bedrooms included" : unitsListing ? "How many of this unit, each one whole" : "How many of this room"}
                </AppText>
              </View>
              {entireUnit ? <AppText variant="bodySmall" weight="bold">1</AppText> : <Stepper value={rooms} onChange={setRooms} min={1} max={20} />}
            </View>
            {capacityLimit != null ? <AppText variant="caption" weight="semiBold" tone={capacityExceeded ? "danger" : "muted"}>
              {capacityExceeded ? `Too many guests. Maximum ${capacityLimit}.` : `Sleeps up to ${capacityLimit} guests`}
            </AppText> : null}
          </AppStack>
        </AppCard>

        {/* Entries of the event this place hosts */}
        {offer ? (
          <View onLayout={(e) => { runnersAt.current = e.nativeEvent.layout.y; }}>
            <EventRunners offer={offer} runners={runners} first={{ name: guestName, phone: guestPhone }} checked={runnersChecked}
              onChange={(next) => {
                setError(null);
                // Every runner sleeps here, so one more than the guests is one more guest.
                if (next.length > guestCount) setAdults((n) => n + next.length - guestCount);
                if (next.length !== runners.length) setRunnersChecked(false);
                setRunners(next);
              }} />
          </View>
        ) : event.failed && eventSlug ? <LoadProblem what="Entries" onRetry={event.again} slim />
          : eventSlug && !event.asking && nights > 0 && priceSelectionReady ? <AppText variant="label" weight="semiBold" tone="warning">No entry can be added on these nights. You are booking the stay only.</AppText> : null}

        {/* Guest details */}
        <AppCard>
          <AppStack gap={4}>
            <View style={styles.detailsHead}>
              <AppText variant="label" weight="bold" tone="muted">
                YOUR DETAILS
              </AppText>
              {nameLocked || phoneLocked || emailLocked ? (
                <AppText variant="caption" tone="soft">
                  Verified details are locked
                </AppText>
              ) : null}
            </View>
            {nameLocked ? (
              <LockedField label="Full name" value={guestName} />
            ) : (
              <AppInput label="Full name" value={guestName} onChangeText={setGuestName} placeholder="As on your ID" autoCapitalize="words" />
            )}
            {phoneLocked ? (
              <LockedField label="Phone" value={guestPhone} />
            ) : (
              <AppInput
                label="Phone"
                value={guestPhone}
                onChangeText={(t) => setGuestPhone(capTzPhoneInput(t))}
                placeholder="07XXXXXXXX or +255 7XXXXXXXX"
                keyboardType="phone-pad"
                maxLength={13}
                error={guestPhone.length > 0 && !phoneValid ? "Enter a valid Tanzania phone number." : undefined}
              />
            )}
            {emailLocked ? (
              <LockedField label="Email" value={guestEmail} />
            ) : (
              <AppInput
                label="Email (optional)"
                value={guestEmail}
                onChangeText={setGuestEmail}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
              />
            )}
            <AppInput
              label="Nationality"
              required
              value={nationality}
              onChangeText={(t) => setNationality(t.replace(/\d+/g, ""))}
              placeholder="Tanzanian"
              autoCapitalize="words"
            />
            <View>
              <AppText variant="label" weight="semiBold" tone="muted" style={styles.sexLabel}>
                Sex
                <AppText variant="label" weight="bold" tone="danger">
                  {" *"}
                </AppText>
              </AppText>
              <View style={styles.segment}>
                {SEX_OPTIONS.map((opt) => {
                  const active = sex === opt;
                  return (
                    <Pressable
                      key={opt}
                      accessibilityRole="button"
                      onPress={() => setSex(active ? "" : opt)}
                      style={[styles.segmentItem, active && styles.segmentItemOn]}
                    >
                      <AppText variant="caption" weight="semiBold" tone={active ? "inverse" : "muted"}>
                        {opt}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </AppStack>
        </AppCard>

        {/* Transport add-on */}
        <TransportBundle
          destination={
            detail.latitude != null && detail.longitude != null
              ? { latitude: Number(detail.latitude), longitude: Number(detail.longitude) }
              : null
          }
          currency={currency}
          defaultArrivalDate={checkIn || undefined}
          available={rideGate.enabled}
          unavailableReason={rideGate.reason}
          format={formatStayAmount}
          onChange={onTransportChange}
        />

        {/* Price summary */}
        <AppCard>
          <AppStack gap={3}>
            <AppText variant="label" weight="bold" tone="muted">
              PRICE
            </AppText>
            {showTotal ? (
              <>
                <View style={styles.priceRow}>
                  <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                    {formatStayAmount(grossPerNight)} × {Math.max(1, nights)} {nights === 1 ? "night" : "nights"}
                    {units > 1 ? ` × ${units} ${roomsWord}` : entireUnit ? " · entire place" : unitsListing ? " · whole unit" : ""}
                  </AppText>
                  <AppText variant="bodySmall" weight="semiBold">
                    {formatStayAmount(baseStaySubtotal)}
                  </AppText>
                </View>
                {occupancy.extraGuests > 0 ? <View style={styles.priceRow}>
                  <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                    {occupancy.extraGuests} additional {occupancy.extraGuests === 1 ? "guest" : "guests"} × {formatStayAmount(occupancy.grossExtraGuestFee)} × {Math.max(1, nights)} {nights === 1 ? "night" : "nights"}
                  </AppText>
                  <AppText variant="bodySmall" weight="semiBold">{formatStayAmount(extraGuestSubtotal)}</AppText>
                </View> : null}
                {bill && bill.saving > 0 ? <View style={styles.priceRow}>
                  <AppText variant="bodySmall" weight="semiBold" tone="primary" style={styles.flex}>Event price</AppText>
                  <AppText variant="bodySmall" weight="semiBold" tone="primary">less {formatStayAmount(bill.saving)}</AppText>
                </View> : null}
                {bill && offer && bill.entries > 0 ? <View style={styles.priceRow}>
                  <AppText variant="bodySmall" tone="muted" style={styles.flex}>{entryWord(running.length)} for {offer.title}</AppText>
                  <AppText variant="bodySmall" weight="semiBold">{formatStayAmount(bill.entries)}</AppText>
                </View> : null}
                {transportFare > 0 ? (
                  <AppStack gap={2}>
                    <View style={styles.priceRow}>
                      <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                        Ride to the stay
                      </AppText>
                      <AppText variant="bodySmall" weight="semiBold">
                        {formatStayAmount(transport.surgeAmount > 0 ? transport.fareSubtotal : transportFare)}
                      </AppText>
                    </View>
                    {transport.surgeAmount > 0 ? (
                      <View style={styles.priceRow}>
                        <AppText variant="caption" tone="warning" weight="semiBold" style={styles.flex}>
                          Peak fare ({Math.round((transport.surgeMultiplier - 1) * 100)}%)
                        </AppText>
                        <AppText variant="bodySmall" tone="warning" weight="semiBold">
                          +{formatStayAmount(transport.surgeAmount)}
                        </AppText>
                      </View>
                    ) : null}
                  </AppStack>
                ) : null}
                <View style={styles.divider} />
                <View style={styles.priceRow}>
                  <AppText variant="bodySmall" weight="bold" style={styles.flex}>
                    Total
                  </AppText>
                  <StayPrice
                    amount={total}
                    currency={currency}
                    showSettlementNote={false}
                    variant="titleSm"
                    weight="extraBold"
                    tone="primary"
                  />
                </View>
                <AppText variant="caption" tone="soft">
                  {isTzsStay && displayCurrency !== "TZS"
                    ? `Charged in TZS: ${formatCurrency(total, "TZS")}.${ratesStale ? ` We could not refresh the exchange rate, so the ${displayCurrency} amount may be a little different.` : ""}`
                    : "You pay this securely on the next step."}
                </AppText>
              </>
            ) : (
              <View style={styles.priceUnavailable}>
                <AppText variant="bodySmall" weight="semiBold" tone="muted">
                  {availabilityMessage}
                </AppText>
                <AppText variant="caption" tone="soft">
                  No payable total is shown until inventory is confirmed.
                </AppText>
              </View>
            )}
          </AppStack>
        </AppCard>

        {error ? (
          <View style={styles.errorBox}>
            <AppText variant="caption" weight="semiBold" tone="danger">
              {error}
            </AppText>
          </View>
        ) : null}
      </SafeScreen>

      <BottomActionBar>
        <View style={styles.barRow}>
          <View style={styles.flex}>
            <AppText variant="caption" tone="soft">
              {!showTotal ? "No confirmed total" : bill?.entries ? `Stay and ${entryWord(running.length)}` : "Total"}
            </AppText>
            {showTotal ? (
              <StayPrice
                amount={total}
                currency={currency}
                showSettlementNote={false}
                variant="titleSm"
                weight="extraBold"
              />
            ) : (
              <AppText variant="titleSm" weight="extraBold" tone="muted">
                Not ready
              </AppText>
            )}
          </View>
          <AppButton
            title={bottomActionTitle}
            onPress={handleBottomAction}
            loading={submitting}
            disabled={bottomActionDisabled}
            style={styles.barBtn}
          />
        </View>
      </BottomActionBar>

      <CalendarRangeSheet
        visible={calendarVisible}
        checkIn={checkIn}
        checkOut={checkOut}
        onClose={() => setCalendarVisible(false)}
        onApply={(ci, co) => {
          // Clear the previous range synchronously so it can never flash a
          // stale total while the new range request starts.
          setRoomAvailability([]);
          setPropertyAvailability(undefined);
          setAvailLoading(true);
          setCheckIn(ci);
          setCheckOut(co);
          setCalendarVisible(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  body: { gap: spacing[4], paddingBottom: spacing[6] },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing[5] },
  propRow: { flexDirection: "row", gap: spacing[3], minWidth: 0 },
  propImage: { width: 72, height: 72, borderRadius: radius.md, backgroundColor: colors.brand[50] },
  propImageEmpty: { borderWidth: 1, borderColor: colors.border },
  verifiedRow: { flexDirection: "row", alignItems: "center", gap: spacing[1], marginTop: spacing[1] },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3]
  },
  dateCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3]
  },
  dateIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  dateCol: { flex: 1, minWidth: 0, gap: 2 },
  dateColEnd: { alignItems: "flex-end" },
  dateMid: { alignItems: "center", gap: 3, width: 76 },
  nightsPill: {
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[2],
    paddingVertical: 1
  },
  availPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    alignSelf: "flex-start",
    borderRadius: radius.full,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  availOk: { backgroundColor: "#e9f7ef" },
  availBad: { backgroundColor: colors.brand[50] },
  availNeutral: { backgroundColor: colors.brand[50] },
  roomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3]
  },
  roomRowActive: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  roomRowUnavailable: { opacity: 0.55 },
  roomIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center"
  },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 9, height: 9, borderRadius: radius.full, backgroundColor: colors.primary },
  counterRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  stepper: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  stepperBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center"
  },
  stepperBtnOff: { borderColor: colors.border },
  stepperValue: { minWidth: 20, textAlign: "center" },
  divider: { height: 1, backgroundColor: colors.border },
  detailsHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  lockWrap: { gap: spacing[2], minWidth: 0 },
  lockLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  lockTag: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  lockedBox: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[4]
  },
  sexLabel: { marginBottom: spacing[2] },
  segment: {
    flexDirection: "row",
    gap: spacing[2]
  },
  segmentItem: {
    flex: 1,
    alignItems: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingVertical: spacing[2]
  },
  segmentItemOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  priceRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  priceUnavailable: { gap: spacing[2], paddingVertical: spacing[2] },
  errorBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: "#fdecec",
    padding: spacing[3]
  },
  barRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  barBtn: { flexShrink: 0 }
});
