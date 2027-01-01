/**
 * Tour booking: the last step before payment.
 *
 * The first half of the ticket the payment page goes on with: the trip on the green part, then the
 * answers on one line each, the price and the policy. What is missing is marked where it is asked.
 *
 * The API refuses a booking unless the cancellation and refund policy was accepted
 * (cancellationPolicyAccepted: true, same as the web), so nothing is sent before it is ticked.
 */
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeft, ArrowRight, BadgeCheck, BedDouble, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, Globe2, Lock, Mail, MessageSquareText, Minus, PersonStanding, Phone, Plane, Plus, UserRound, Users } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, type ScrollView, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { LoadProblem, PageLoading, AppButton, AppText, BottomActionBar, CalendarRangeSheet, SafeScreen, ScreenHeader } from "../components";
import { LineAnswer, LineStep } from "../components/LineForm";
import { OptionPickerSheet } from "../components/OptionPickerSheet";
import { PayTear, PayWay } from "../components/pay/PayPage";
import { payMoney } from "../components/pay/payWords";
import { COUNTRY_OPTIONS } from "../components/PhoneNumberField";
import { TripStrip } from "../components/TripStrip";
import { tripLength } from "../components/tripInsights";
import { ApiError } from "../lib/apiClient";
import { getCountryFlag, getPhoneLengthHint, getPhonePlaceholder, joinPhone, sanitizePhoneDigits, splitPhone } from "../lib/phone";
import { RootStackParamList } from "../navigation/types";
import { createTourBooking, DiscoveryOperator, DiscoveryPackage, fetchTourOperator, tidyDuration, tidyTourTitle } from "../tours";
import { tripScene } from "../tours/tripScene";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "TourBookingReview">;

type Airport = {
  id: string;
  label: string;
  shortLabel: string;
  city: string;
  iataCode: string;
  lat: number;
  lng: number;
};

const INTERNATIONAL_AIRPORTS: Airport[] = [
  {
    id: "jnia",
    label: "Julius Nyerere International Airport",
    shortLabel: "Julius Nyerere",
    city: "Dar es Salaam",
    iataCode: "DAR",
    lat: -6.8781,
    lng: 39.2026
  },
  {
    id: "kia",
    label: "Kilimanjaro International Airport",
    shortLabel: "Kilimanjaro",
    city: "Kilimanjaro",
    iataCode: "JRO",
    lat: -3.4294,
    lng: 37.0745
  },
  {
    id: "znz",
    label: "Abeid Amani Karume International Airport",
    shortLabel: "Abeid Amani Karume",
    city: "Zanzibar",
    iataCode: "ZNZ",
    lat: -6.222,
    lng: 39.2249
  }
];

const SEX_OPTIONS = ["Male", "Female", "Other"] as const;

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function ymdToIso(ymd: string): string {
  return new Date(`${ymd}T12:00:00`).toISOString();
}

function ymdDate(ymd: string) {
  return new Date(`${ymd}T00:00:00`);
}

function shortDate(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = ymdDate(value);
  if (isNaN(d.getTime())) return false;
  return value === `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** What the API's reason codes mean to a traveller. Never shows a raw code. */
function bookingErrorMessage(err: unknown, range: { min: number; max: number }): string {
  const api = err as ApiError | undefined;
  const payload = (api?.payload || {}) as { error?: string; minPax?: number; maxPax?: number };
  const code = String(payload.error || api?.message || "");
  switch (code) {
    case "invalid_tour_booking":
      return "Some booking details could not be accepted. Check the form and try again.";
    case "operator_not_found":
    case "operator_not_approved":
      return "This operator is not taking bookings right now.";
    case "package_not_found":
    case "package_not_approved":
      return "This trip is no longer on sale.";
    case "invalid_traveler_count":
      return `This trip takes ${payload.minPax ?? range.min} to ${payload.maxPax ?? range.max} travellers.`;
    case "package_price_missing":
      return "The operator has not set a price for this trip yet.";
    case "rate_limited":
      return "Too many tries in a short time. Please wait a minute and try again.";
    default:
      if (api?.message && !/^[a-z][a-z0-9_]*$/.test(api.message)) return api.message;
      return "Could not create your booking. Please try again.";
  }
}

/** What still has to be answered, in the order it is asked. `say` stands at the answer, `next` under the button. */
type Gap = "date" | "name" | "phone" | "email" | "nationality" | "sex" | "policy";

/** One choice out of a few, each on its own row, with a tick on the chosen one. */
function Pick<T extends string>({ label, options, value, onPick }: { label: string; options: Array<{ key: T; name: string; note?: string }>; value: T | ""; onPick: (key: T) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(({ key, name, note }, n) => {
        const on = key === value;
        return (
          <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={[name, note].filter(Boolean).join(", ")} onPress={() => onPick(key)} style={({ pressed }) => [styles.option, n > 0 && styles.optionNext, pressed && styles.pressed]}>
            <View style={styles.flex}>
              <AppText variant="body" weight={on ? "bold" : "medium"} tone={on ? "primary" : "default"}>{name}</AppText>
              {note ? <AppText variant="label" tone="muted">{note}</AppText> : null}
            </View>
            <View style={[styles.tick, on && styles.tickOn]}>{on ? <Check color={colors.white} size={14} strokeWidth={3.2} /> : null}</View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function TourBookingReviewScreen({ navigation, route }: Props) {
  const { token, user } = useAuth();
  const { agentId, operatorKey, packageId, packageName, operatorName } = route.params;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [operator, setOperator] = useState<DiscoveryOperator | null>(null);
  const [pkg, setPkg] = useState<DiscoveryPackage | null>(null);

  const [travelers, setTravelers] = useState(1);
  const [travelDate, setTravelDate] = useState("");
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [airportId, setAirportId] = useState("");
  const [wantsHotel, setWantsHotel] = useState(false);
  const [guestName, setGuestName] = useState(user?.fullName || user?.name || "");
  // Travellers come from everywhere: country code plus national digits, sent as one international number.
  const [phoneCode, setPhoneCode] = useState(() => splitPhone(user?.phone).code);
  const [phoneDigits, setPhoneDigits] = useState(() => splitPhone(user?.phone).digits);
  const [guestEmail, setGuestEmail] = useState(user?.email || "");
  const [nationality, setNationality] = useState("");
  const [sex, setSex] = useState<(typeof SEX_OPTIONS)[number] | "">("");
  const [notes, setNotes] = useState("");
  const [policyAccepted, setPolicyAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  /** The guest tried to go on, so the first thing missing is marked. */
  const [tried, setTried] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const page = useRef<ScrollView>(null), tops = useRef({ ticket: 0, trip: 0, you: 0, end: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const op = await fetchTourOperator(operatorKey || agentId);
      if (!op) throw new Error("This tour operator is no longer available.");
      const found = op.packages.find((item) => String(item.id ?? "") === String(packageId)) ?? null;
      if (!found) throw new Error("This tour package is no longer available.");
      setOperator(op);
      setPkg(found);
      const min = Math.max(1, Math.round(found.minPax || 1));
      setTravelers(min);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load this tour package.");
    } finally {
      setLoading(false);
    }
  }, [agentId, operatorKey, packageId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!user) return;
    setGuestName((prev) => prev || user.fullName || user.name || "");
    setPhoneDigits((prev) => {
      if (prev || !user.phone) return prev;
      const saved = splitPhone(user.phone);
      setPhoneCode(saved.code);
      return saved.digits;
    });
    setGuestEmail((prev) => prev || user.email || "");
  }, [user]);

  const minTravelers = Math.max(1, Math.round(pkg?.minPax || 1));
  // Same rule as the API: no maximum set means the minimum is also the maximum.
  const maxTravelers = Math.max(minTravelers, Math.round(pkg?.maxPax || minTravelers));
  const currency = pkg?.currency || "TZS";
  const unitPrice = pkg?.pricePerPerson || 0;
  const total = unitPrice * travelers;
  const airport = useMemo(() => INTERNATIONAL_AIRPORTS.find((item) => item.id === airportId) || null, [airportId]);
  const phoneForApi = joinPhone(phoneCode, phoneDigits);
  const emailValid = guestEmail.trim().length > 0 && isValidEmail(guestEmail);
  const dateValid = isValidYmd(travelDate);
  const gaps: Array<{ gap: Gap; open: boolean; say: string; next: string }> = [
    { gap: "date", open: !dateValid, say: "Choose the day your trip starts.", next: "Choose the day your trip starts." },
    { gap: "name", open: guestName.trim().length < 2, say: "Add your full name.", next: "Add your full name." },
    { gap: "phone", open: !phoneForApi, say: phoneDigits ? `${getPhoneLengthHint(phoneCode)}.` : "Add your phone number.", next: "Add your phone number." },
    { gap: "email", open: !emailValid, say: guestEmail.trim() ? "This email does not look complete." : "Add your email.", next: "Add your email." },
    { gap: "nationality", open: nationality.trim().length < 2, say: "Add your nationality.", next: "Add your nationality." },
    { gap: "sex", open: !sex, say: "Choose one.", next: "Choose your sex." },
    { gap: "policy", open: !policyAccepted, say: "Accept the policy to go on.", next: "Accept the cancellation policy." }
  ];
  const missing = gaps.find(({ open }) => open);
  const at = (gap: Gap) => ({ done: !gaps.find((each) => each.gap === gap)?.open, wrong: tried && missing?.gap === gap ? missing.say : undefined });

  async function submit() {
    if (!pkg || !operator || !token || submitting) return;
    setFormError(null);
    if (missing) {
      setTried(true);
      const { ticket, trip, you, end } = tops.current;
      page.current?.scrollTo({ y: Math.max(0, ticket + (missing.gap === "date" ? trip : missing.gap === "policy" ? end : you) - spacing[4]), animated: true });
      if (missing.gap === "date") setCalendarVisible(true);
      return;
    }
    if (!phoneForApi) return;

    setSubmitting(true);
    try {
      const result = await createTourBooking(token, {
        operatorAgentId: agentId,
        // The API only accepts the package id as text.
        packageId: String(packageId),
        travelerCount: travelers,
        startDate: ymdToIso(travelDate),
        guestName: guestName.trim(),
        guestPhone: phoneForApi,
        guestEmail: guestEmail.trim(),
        nationality: nationality.trim(),
        notes: notes.trim(),
        cancellationPolicyAccepted: true,
        metadata: {
          departureAirport: airport
            ? {
                id: airport.id,
                label: airport.label,
                shortLabel: airport.shortLabel,
                city: airport.city,
                iataCode: airport.iataCode,
                lat: airport.lat,
                lng: airport.lng
              }
            : null,
          hotelLodgeBooking: {
            wantsToBookViaNolsaf: wantsHotel
          },
          sex: sex || null
        }
      });

      const bookingId = result.booking?.id ?? result.bookingId ?? result.tourBookingId;
      if (!bookingId || !result.accessToken) {
        throw new Error("Booking was created, but payment details were missing.");
      }
      navigation.replace("TourBookingPayment", {
        bookingId: Number(bookingId),
        accessToken: result.accessToken
      });
    } catch (err) {
      setFormError(bookingErrorMessage(err, { min: minTravelers, max: maxTravelers }));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Book your trip" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <PageLoading label="Loading your trip" />
        </View>
      </SafeScreen>
    );
  }

  if (loadError || !operator || !pkg) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Book your trip" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <LoadProblem what="This tour" message={loadError || "Tour package not found."} onRetry={load} />
        </View>
      </SafeScreen>
    );
  }

  const title = tidyTourTitle(pkg.title || packageName || "Tour package");
  const { days, nights } = tripLength(pkg);
  const length = days ? `${days} ${days === 1 ? "day" : "days"}${nights ? `, ${nights} ${nights === 1 ? "night" : "nights"}` : ""}` : tidyDuration(pkg.duration);
  const start = dateValid ? ymdDate(travelDate) : null;
  const end = start && days && days > 1 ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + days - 1) : null;
  const party = `${travelers} ${travelers === 1 ? "traveller" : "travellers"}`;
  const answered = gaps.filter(({ open }) => !open).length / gaps.length;

  return (
    <View style={styles.root}>
      <SafeScreen scrollRef={page} contentStyle={styles.body}>
        <View style={styles.head}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" hitSlop={6} onPress={() => navigation.goBack()} style={({ pressed }) => [styles.back, pressed && styles.pressed]}><ArrowLeft color={colors.ink} size={22} /></Pressable>
          <PayWay at={0} />
        </View>
        <View onLayout={(event) => { tops.current.ticket = event.nativeEvent.layout.y; }} style={styles.ticket}>
          {/* The car moves on with every answer, and goes on driving on the payment page. */}
          <TripStrip scene={tripScene(pkg)} at={answered * 0.6} />
          <View style={styles.bill}>
            <AppText variant="titleSm" weight="bold" tone="inverse" numberOfLines={2}>{title}</AppText>
            <View style={styles.by}>
              <BadgeCheck color="#cfe9e2" size={15} accessibilityLabel="Verified operator" />
              <AppText variant="label" numberOfLines={2} style={[styles.flex, styles.pale]}>{[operator.operatorName || operatorName, length].filter(Boolean).join(" · ")}</AppText>
            </View>
          </View>
          <PayTear />

          <View onLayout={(event) => { tops.current.trip = event.nativeEvent.layout.y; }} style={styles.band}>
            <AppText variant="titleSm" weight="bold">Your trip</AppText>
            <View>
              <LineStep Icon={CalendarDays} {...at("date")}>
                <Pressable accessibilityRole="button" accessibilityLabel={start ? `Starts ${shortDate(start)}${end ? `, ends ${shortDate(end)}` : ""}. Change` : "Choose a start date"} onPress={() => setCalendarVisible(true)} style={({ pressed }) => [styles.dates, pressed && styles.pressed]}>
                  <View style={styles.flex}>
                    <AppText variant="label" tone="muted">Starts</AppText>
                    <AppText variant="body" weight="bold" tone={start ? "default" : "primary"}>{start ? shortDate(start) : "Choose the day"}</AppText>
                  </View>
                  {end ? <><View style={styles.road}><View style={styles.roadEnd} /></View><View style={[styles.flex, styles.right]}><AppText variant="label" tone="muted">Ends</AppText><AppText variant="body" weight="bold">{shortDate(end)}</AppText></View></> : <ChevronRight color={colors.primary} size={19} />}
                </Pressable>
              </LineStep>
              <LineStep Icon={Users} done>
                <View style={styles.count}>
                  <View style={styles.flex}>
                    <AppText variant="label" tone="muted">{minTravelers === maxTravelers ? `This trip is for ${minTravelers}` : `${minTravelers} to ${maxTravelers} can go`}</AppText>
                    <AppText variant="body" weight="bold">{party}</AppText>
                  </View>
                  {minTravelers === maxTravelers ? null : [{ Sign: Minus, to: travelers - 1, name: "One traveller less" }, { Sign: Plus, to: travelers + 1, name: "One traveller more" }].map(({ Sign, to, name }) => {
                    const off = to < minTravelers || to > maxTravelers;
                    return <Pressable key={name} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ disabled: off }} disabled={off} onPress={() => setTravelers(to)} style={({ pressed }) => [styles.sign, off && styles.signOff, pressed && styles.pressed]}><Sign color={off ? "#9db5ae" : colors.primary} size={19} strokeWidth={2.6} /></Pressable>;
                  })}
                </View>
              </LineStep>
              <LineStep Icon={Plane} done={Boolean(airport)}>
                <View style={styles.asked}>
                  <AppText variant="label" tone="muted">Landing at, if you fly in</AppText>
                  <Pick label="Landing at" value={airportId} onPick={(key) => setAirportId(key === airportId ? "" : key)} options={INTERNATIONAL_AIRPORTS.map(({ id, iataCode, city, shortLabel }) => ({ key: id, name: city, note: `${shortLabel}, ${iataCode}` }))} />
                </View>
              </LineStep>
              <LineStep Icon={BedDouble} done last>
                <AppText variant="label" tone="muted">Where you sleep</AppText>
                <Pick label="Where you sleep" value={wantsHotel ? "own" : "package"} options={[{ key: "package", name: "With the trip", note: "The operator chooses" }, { key: "own", name: "My own choice", note: "From NoLSAF verified stays" }]}
                  onPick={(key) => { setWantsHotel(key === "own"); if (key === "own") navigation.navigate("VerifiedStays"); }} />
              </LineStep>
            </View>
          </View>
          <View style={styles.gap} />

          <View onLayout={(event) => { tops.current.you = event.nativeEvent.layout.y; }} style={styles.band}>
            <AppText variant="titleSm" weight="bold">Who is booking</AppText>
            <View>
              <LineAnswer Icon={UserRound} label="Full name" {...at("name")} value={guestName} onChangeText={setGuestName} placeholder="As on your passport" autoCapitalize="words" accessibilityLabel="Full name" />
              <LineAnswer Icon={Phone} label="Phone" {...at("phone")} value={phoneDigits} onChangeText={(text) => setPhoneDigits(sanitizePhoneDigits(text, phoneCode))} placeholder={getPhonePlaceholder(phoneCode)} keyboardType="number-pad" textContentType="telephoneNumber" accessibilityLabel="Phone number"
                before={<Pressable accessibilityRole="button" accessibilityLabel={`Country code ${phoneCode}. Change`} hitSlop={8} onPress={() => setCodeOpen(true)} style={({ pressed }) => [styles.code, pressed && styles.pressed]}><AppText variant="body">{getCountryFlag(phoneCode)}</AppText><AppText variant="body" weight="semiBold">{phoneCode}</AppText><ChevronDown color={colors.primary} size={16} /></Pressable>} />
              <LineAnswer Icon={Mail} label="Email" {...at("email")} value={guestEmail} onChangeText={setGuestEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Email" />
              <LineAnswer Icon={Globe2} label="Nationality" {...at("nationality")} value={nationality} onChangeText={(value) => setNationality(value.replace(/\d+/g, ""))} placeholder="Tanzanian" autoCapitalize="words" accessibilityLabel="Nationality" />
              <LineStep Icon={PersonStanding} {...at("sex")}>
                <View style={styles.asked}><AppText variant="label" tone="muted">Sex</AppText><Pick label="Sex" value={sex} onPick={(key) => setSex(key === sex ? "" : key)} options={SEX_OPTIONS.map((key) => ({ key, name: key }))} /></View>
              </LineStep>
              <LineAnswer Icon={MessageSquareText} label="Note for the operator, optional" done={Boolean(notes.trim())} last value={notes} onChangeText={setNotes} placeholder="Food, health, arrival" multiline accessibilityLabel="A note for the operator, optional" />
            </View>
          </View>
          <View style={styles.gap} />

          <View onLayout={(event) => { tops.current.end = event.nativeEvent.layout.y; }} style={styles.band}>
            {unitPrice ? (
              <View style={styles.sum}>
                <View style={styles.flex}><AppText variant="titleSm" weight="bold">Total</AppText><AppText variant="label" tone="muted">{payMoney(unitPrice, currency)} × {party}</AppText></View>
                <AppText variant="title" weight="extraBold" tone="primary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.total}>{payMoney(total, currency)}</AppText>
              </View>
            ) : <AppText variant="body" weight="semiBold">The operator will confirm the price.</AppText>}
            <View style={styles.promise}><Lock color={colors.primary} size={17} /><AppText variant="label" tone="muted" style={styles.flex}>NoLSAF holds your payment until the trip starts.</AppText></View>
            <View>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: policyAccepted }} accessibilityLabel="I accept the cancellation and refund policy" onPress={() => { setFormError(null); setPolicyAccepted((v) => !v); }} style={styles.policy}>
                <View style={[styles.box, policyAccepted && styles.boxOn, at("policy").wrong ? styles.boxWrong : null]}>{policyAccepted ? <Check color={colors.white} size={15} strokeWidth={3.2} /> : null}</View>
                <AppText variant="bodySmall" weight="semiBold" style={styles.flex}>I accept the cancellation and refund policy</AppText>
              </Pressable>
              <Pressable accessibilityRole="link" hitSlop={8} onPress={() => navigation.navigate("Policy", { policy: "cancellation" })} style={styles.read}><AppText variant="label" weight="bold" tone="primary">Read the policy</AppText><ChevronRight color={colors.primary} size={15} /></Pressable>
            </View>
          </View>
        </View>
      </SafeScreen>

      <BottomActionBar>
        {formError ? <View accessibilityRole="alert" style={styles.problem}><CircleAlert color={colors.danger} size={19} /><AppText variant="bodySmall" style={styles.flex}>{formError}</AppText></View> : null}
        <AppButton title={unitPrice ? `Continue, ${payMoney(total, currency)}` : "Continue"} icon={<ArrowRight color={colors.white} size={18} />} onPress={submit} loading={submitting} disabled={submitting || !token} />
        <AppText accessibilityLiveRegion="polite" variant="label" tone={tried && missing ? "danger" : "muted"} style={styles.middle}>{missing ? missing.next : "You pay on the next page."}</AppText>
      </BottomActionBar>

      <OptionPickerSheet visible={codeOpen} title="Country code" options={COUNTRY_OPTIONS} value={phoneCode} onSelect={(code) => { setPhoneCode(code); setPhoneDigits((digits) => sanitizePhoneDigits(digits, code)); }} onClose={() => setCodeOpen(false)} />
      <CalendarRangeSheet
        visible={calendarVisible}
        checkIn={travelDate}
        checkOut={travelDate}
        mode="single"
        title="When does your trip start?"
        onClose={() => setCalendarVisible(false)}
        onApply={(date) => {
          setTravelDate(date);
          setCalendarVisible(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.65 },
  middle: { textAlign: "center" },
  right: { alignItems: "flex-end" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing[5] },
  body: { gap: spacing[4], paddingTop: spacing[3], paddingBottom: spacing[6] },
  head: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  back: { width: 36, height: 44, justifyContent: "center" },
  // The same ticket as the payment page: what is booked on the green part, the answers on the white part.
  ticket: { overflow: "hidden", borderRadius: radius.lg, borderWidth: 1, borderColor: "#b9d9d0", backgroundColor: colors.white },
  bill: { gap: 3, paddingHorizontal: spacing[4], paddingTop: spacing[3], backgroundColor: colors.primary },
  by: { flexDirection: "row", alignItems: "center", gap: 6 },
  pale: { color: "#cfe9e2" },
  band: { gap: spacing[3], padding: spacing[4] },
  gap: { height: 10, backgroundColor: "#e3edea" },
  dates: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  road: { width: 34, height: 2, backgroundColor: colors.primary, alignItems: "flex-end", justifyContent: "center" },
  roadEnd: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  count: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 7 },
  sign: { width: 44, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  signOff: { backgroundColor: "#f3f6f5" },
  asked: { paddingTop: 5, paddingBottom: 8 },
  option: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: 7 },
  optionNext: { borderTopWidth: 1, borderTopColor: "#e3edea" },
  tick: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#a9cfc3" },
  tickOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  code: { flexDirection: "row", alignItems: "center", gap: 4 },
  sum: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  total: { flexShrink: 1, letterSpacing: -0.4 },
  promise: { flexDirection: "row", alignItems: "center", gap: 9 },
  policy: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 11 },
  box: { width: 24, height: 24, alignItems: "center", justifyContent: "center", borderRadius: 7, borderWidth: 2, borderColor: "#a9cfc3", backgroundColor: colors.white },
  boxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  boxWrong: { borderColor: colors.danger },
  read: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, marginLeft: 35 },
  problem: { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[3], borderRadius: radius.sm, backgroundColor: "#fdf0f0" }
});
