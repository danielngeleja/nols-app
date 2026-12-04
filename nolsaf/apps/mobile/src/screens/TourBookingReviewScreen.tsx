/**
 * Tour booking: the last step before payment.
 *
 * One calm column of numbered steps, in the order a traveller thinks:
 *   1 Who is going   2 When   3 Arriving at   4 Where you sleep   5 Your details   6 Confirm
 * The trip sits on top so they never lose sight of what they are booking, and the total
 * stays in the bottom bar the whole time.
 *
 * The API refuses a booking unless the cancellation and refund policy was accepted
 * (cancellationPolicyAccepted: true, same as the web), so step 6 asks for it and the
 * button stays off until it is on.
 */
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AlertCircle,
  BedDouble,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  ExternalLink,
  Lock,
  Minus,
  Plane,
  Plus,
  Users
} from "lucide-react-native";
import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import {
  AmountText,
  AppButton,
  AppInput,
  AppText,
  BottomActionBar,
  CalendarRangeSheet,
  PhoneNumberField,
  RemoteImage,
  SafeScreen,
  ScreenHeader,
  StateView
} from "../components";
import { tripLength } from "../components/tripInsights";
import { ApiError } from "../lib/apiClient";
import { getPhoneLengthHint, joinPhone, sanitizePhoneDigits, splitPhone } from "../lib/phone";
import { webOrigin } from "../lib/webOrigin";
import { RootStackParamList } from "../navigation/types";
import { createTourBooking, DiscoveryOperator, DiscoveryPackage, fetchTourOperator, tidyDuration, tidyTourTitle } from "../tours";
import { colors, radius, shadows, spacing } from "../theme";
import airtelLogo from "../../assets/payments/airtel.png";
import crdbLogo from "../../assets/payments/crdb.png";
import halopesaLogo from "../../assets/payments/halopesa.png";
import mixxLogo from "../../assets/payments/mixx.png";
import mpesaLogo from "../../assets/payments/mpesa.png";
import nmbLogo from "../../assets/payments/nmb.png";
import visaLogo from "../../assets/payments/visa.png";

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
const PAY_LOGOS = [mpesaLogo, mixxLogo, airtelLogo, halopesaLogo, crdbLogo, nmbLogo, visaLogo];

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

function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (next: number) => void }) {
  return (
    <View style={styles.stepper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="One traveller less"
        disabled={value <= min}
        onPress={() => onChange(Math.max(min, value - 1))}
        style={[styles.stepperBtn, value <= min && styles.stepperBtnOff]}
        hitSlop={6}
      >
        <Minus color={value <= min ? colors.softText : colors.primary} size={18} />
      </Pressable>
      <AppText variant="title" weight="extraBold" style={styles.stepperValue}>
        {value}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="One traveller more"
        disabled={value >= max}
        onPress={() => onChange(Math.min(max, value + 1))}
        style={[styles.stepperBtn, styles.stepperBtnPlus, value >= max && styles.stepperBtnOff]}
        hitSlop={6}
      >
        <Plus color={value >= max ? colors.softText : colors.white} size={18} />
      </Pressable>
    </View>
  );
}

/** A numbered step: the number turns into a tick once the step is answered. */
function Step({ n, title, hint, done, optional, children }: { n: number; title: string; hint?: string; done?: boolean; optional?: boolean; children: ReactNode }) {
  return (
    <View style={styles.step}>
      <View style={styles.stepHead}>
        <View style={[styles.stepNum, done && styles.stepNumDone]}>
          {done ? (
            <Check color={colors.white} size={13} strokeWidth={3} />
          ) : (
            <AppText variant="caption" weight="extraBold" tone="primary">
              {n}
            </AppText>
          )}
        </View>
        <View style={styles.flex}>
          <View style={styles.stepTitleRow}>
            <AppText variant="body" weight="extraBold">
              {title}
            </AppText>
            {optional ? (
              <AppText variant="caption" tone="soft">
                Optional
              </AppText>
            ) : null}
          </View>
          {hint ? (
            <AppText variant="caption" tone="soft">
              {hint}
            </AppText>
          ) : null}
        </View>
      </View>
      {children}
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
  const phoneValid = Boolean(phoneForApi);
  const emailValid = guestEmail.trim().length > 0 && isValidEmail(guestEmail);
  const dateValid = isValidYmd(travelDate);
  const detailsDone = guestName.trim().length >= 2 && phoneValid && emailValid && nationality.trim().length >= 2;
  const canSubmit =
    !!pkg && !!token && dateValid && detailsDone && policyAccepted && travelers >= minTravelers && travelers <= maxTravelers && !submitting;

  async function submit() {
    if (!pkg || !operator || !token || submitting) return;
    setFormError(null);

    if (!dateValid) return setFormError("Choose the day your trip starts.");
    if (guestName.trim().length < 2) return setFormError("Please enter your full name.");
    if (!phoneForApi) return setFormError(`Please check your phone number. ${getPhoneLengthHint(phoneCode)}.`);
    if (!emailValid) return setFormError("Please enter a valid email address.");
    if (nationality.trim().length < 2) return setFormError("Please enter your nationality.");
    if (!policyAccepted) return setFormError("Please accept the cancellation and refund policy.");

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
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeScreen>
    );
  }

  if (loadError || !operator || !pkg) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Book your trip" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <StateView title="Could not load tour" message={loadError || "Tour package not found."} actionLabel="Try again" onAction={load} />
        </View>
      </SafeScreen>
    );
  }

  const title = tidyTourTitle(pkg.title || packageName || "Tour package");
  const duration = tidyDuration(pkg.duration);
  const { days } = tripLength(pkg);
  const start = dateValid ? ymdDate(travelDate) : null;
  const end = start && days && days > 1 ? new Date(start.getTime() + (days - 1) * 86400000) : null;

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Book your trip" onBack={() => navigation.goBack()} />

        {/* The trip, always in sight */}
        <View style={styles.trip}>
          <RemoteImage uri={pkg.image} style={styles.tripPhoto} placeholderColor={colors.brand[50]} fallback={<Plane color={colors.brand[300]} size={22} />} />
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="extraBold" numberOfLines={2}>
              {title}
            </AppText>
            <AppText variant="caption" tone="soft" numberOfLines={1}>
              {operator.operatorName || operatorName}
            </AppText>
            {duration ? (
              <View style={styles.inlineRow}>
                <Clock3 color={colors.primary} size={12} />
                <AppText variant="caption" weight="bold" tone="primary">
                  {duration}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>

        {/* 1 Who is going */}
        <Step n={1} title="Who is going" hint={minTravelers === maxTravelers ? `This trip is for ${minTravelers} travellers` : `${minTravelers} to ${maxTravelers} travellers on this trip`} done>
          <View style={styles.counterRow}>
            <View style={styles.rowIcon}>
              <Users color={colors.primary} size={18} />
            </View>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">
                {travelers} {travelers === 1 ? "traveller" : "travellers"}
              </AppText>
              {unitPrice ? (
                <AppText variant="caption" tone="soft">
                  {unitPrice.toLocaleString()} {currency} each
                </AppText>
              ) : null}
            </View>
            <Stepper value={travelers} min={minTravelers} max={maxTravelers} onChange={setTravelers} />
          </View>
        </Step>

        {/* 2 When */}
        <Step n={2} title="When" hint="The day the trip starts" done={dateValid}>
          <Pressable accessibilityRole="button" onPress={() => setCalendarVisible(true)} style={({ pressed }) => [styles.dateButton, dateValid && styles.dateButtonOn, pressed && styles.pressed]}>
            <View style={styles.rowIcon}>
              <CalendarDays color={colors.primary} size={18} />
            </View>
            {start ? (
              <View style={styles.flex}>
                <View style={styles.dateRange}>
                  <AppText variant="bodySmall" weight="extraBold">
                    {shortDate(start)}
                  </AppText>
                  {end ? (
                    <>
                      <ChevronRight color={colors.softText} size={14} />
                      <AppText variant="bodySmall" weight="extraBold">
                        {shortDate(end)}
                      </AppText>
                    </>
                  ) : null}
                </View>
                <AppText variant="caption" tone="soft">
                  {start.getFullYear()}
                  {days ? `  ·  ${days} ${days === 1 ? "day" : "days"}` : ""}  ·  Tap to change
                </AppText>
              </View>
            ) : (
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold">
                  Choose a start date
                </AppText>
                <AppText variant="caption" tone="soft">
                  Opens the calendar
                </AppText>
              </View>
            )}
            <ChevronRight color={colors.softText} size={16} />
          </Pressable>
        </Step>

        {/* 3 Arriving at */}
        <Step n={3} title="Arriving at" hint="Helps the operator plan your pickup" optional done={Boolean(airport)}>
          <View style={styles.airports}>
            {INTERNATIONAL_AIRPORTS.map((item) => {
              const active = item.id === airportId;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${item.label}, ${item.city}`}
                  onPress={() => setAirportId(active ? "" : item.id)}
                  style={[styles.airport, active && styles.airportOn]}
                >
                  {active ? (
                    <View style={styles.airportTick}>
                      <Check color={colors.white} size={10} strokeWidth={3.5} />
                    </View>
                  ) : null}
                  <AppText variant="title" weight="extraBold" tone={active ? "primary" : "default"}>
                    {item.iataCode}
                  </AppText>
                  <AppText variant="caption" tone="soft" numberOfLines={1}>
                    {item.city}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </Step>

        {/* 4 Where you sleep */}
        <Step n={4} title="Where you sleep" done>
          <View style={styles.choiceRow}>
            {[
              { label: "Package stay", value: false, hint: "Keep the operator's choice" },
              { label: "Choose my own", value: true, hint: "From NoLSAF verified stays" }
            ].map((item) => {
              const active = wantsHotel === item.value;
              return (
                <Pressable
                  key={item.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setWantsHotel(item.value);
                    if (item.value) navigation.navigate("VerifiedStays");
                  }}
                  style={[styles.choiceCard, active && styles.choiceCardOn]}
                >
                  <View style={styles.choiceTop}>
                    <BedDouble color={active ? colors.primary : colors.softText} size={16} />
                    <View style={[styles.radio, active && styles.radioOn]}>{active ? <View style={styles.radioDot} /> : null}</View>
                  </View>
                  <AppText variant="bodySmall" weight="bold" tone={active ? "primary" : "default"}>
                    {item.label}
                  </AppText>
                  <AppText variant="caption" tone="soft" numberOfLines={2}>
                    {item.hint}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </Step>

        {/* 5 Your details */}
        <Step n={5} title="Your details" hint="For the operator and your receipt" done={detailsDone}>
          <AppInput label="Full name" required value={guestName} onChangeText={setGuestName} placeholder="As on your passport" autoCapitalize="words" />
          <PhoneNumberField
            label="Phone, with your country code"
            countryCode={phoneCode}
            onCountryCodeChange={(code) => {
              setPhoneCode(code);
              setPhoneDigits((d) => sanitizePhoneDigits(d, code));
            }}
            value={phoneDigits}
            onChangeText={setPhoneDigits}
          />
          <AppInput
            label="Email"
            required
            value={guestEmail}
            onChangeText={setGuestEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            error={guestEmail.length > 0 && !emailValid ? "Enter a valid email address." : undefined}
          />
          <AppInput
            label="Nationality"
            required
            value={nationality}
            onChangeText={(value) => setNationality(value.replace(/\d+/g, ""))}
            placeholder="Tanzanian"
            autoCapitalize="words"
          />
          <View>
            <AppText variant="label" weight="semiBold" tone="muted" style={styles.sexLabel}>
              Sex (optional)
            </AppText>
            <View style={styles.segment}>
              {SEX_OPTIONS.map((option) => {
                const active = sex === option;
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSex(active ? "" : option)}
                    style={[styles.segmentItem, active && styles.segmentItemOn]}
                  >
                    <AppText variant="caption" weight="bold" tone={active ? "primary" : "muted"}>
                      {option}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <AppInput
            label="Notes (optional)"
            value={notes}
            onChangeText={setNotes}
            placeholder="Arrival details, accessibility needs, or preferences"
            multiline
            style={styles.notesInput}
          />
        </Step>

        {/* 6 Confirm */}
        <Step n={6} title="Confirm" done={policyAccepted}>
          <View style={styles.priceBox}>
            <View style={styles.priceRow}>
              <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                {unitPrice ? `${unitPrice.toLocaleString()} ${currency} × ${travelers} ${travelers === 1 ? "traveller" : "travellers"}` : "Operator will confirm the price"}
              </AppText>
              {unitPrice ? (
                <AppText variant="bodySmall" weight="semiBold">
                  {total.toLocaleString()} {currency}
                </AppText>
              ) : null}
            </View>
            <View style={styles.divider} />
            <View style={styles.priceRow}>
              <AppText variant="bodySmall" weight="extraBold" style={styles.flex}>
                Total
              </AppText>
              {unitPrice ? (
                <AmountText amount={total} currency={currency} variant="title" weight="extraBold" tone="primary" />
              ) : (
                <AppText variant="titleSm" weight="bold" tone="primary">
                  Price on request
                </AppText>
              )}
            </View>
          </View>

          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: policyAccepted }}
            onPress={() => {
              setFormError(null);
              setPolicyAccepted((v) => !v);
            }}
            style={[styles.policy, policyAccepted && styles.policyOn]}
          >
            <View style={[styles.switch, policyAccepted && styles.switchOn]}>
              <View style={[styles.knob, policyAccepted && styles.knobOn]} />
            </View>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">
                I accept the cancellation and refund policy
              </AppText>
              <AppText variant="caption" tone="soft">
                24-hour cooling-off, a partial refund window, some parts non-refundable, and rules once the tour starts.
              </AppText>
              <Pressable
                accessibilityRole="link"
                onPress={() => Linking.openURL(`${webOrigin()}/cancellation-policy`).catch(() => undefined)}
                hitSlop={8}
                style={styles.policyLink}
              >
                <AppText variant="caption" weight="bold" tone="primary">
                  Read the policy
                </AppText>
                <ExternalLink color={colors.primary} size={12} />
              </Pressable>
            </View>
          </Pressable>

          <View style={styles.payRow}>
            <Lock color={colors.primary} size={13} />
            <AppText variant="caption" tone="muted" style={styles.flex}>
              You pay on the next screen. NoLSAF holds your payment until the trip starts.
            </AppText>
          </View>
          <View style={styles.logos}>
            {PAY_LOGOS.map((logo, index) => (
              <View key={index} style={styles.logoWrap}>
                <Image source={logo} style={styles.logo} resizeMode="contain" />
              </View>
            ))}
          </View>
        </Step>

        {formError ? (
          <View style={styles.errorBox} accessibilityLiveRegion="polite">
            <AlertCircle color={colors.danger} size={16} />
            <AppText variant="caption" weight="semiBold" tone="danger" style={styles.flex}>
              {formError}
            </AppText>
          </View>
        ) : null}
      </SafeScreen>

      <BottomActionBar>
        <View style={styles.barRow}>
          <View style={styles.flex}>
            <AppText variant="caption" tone="soft">
              Total for {travelers} {travelers === 1 ? "traveller" : "travellers"}
            </AppText>
            {unitPrice ? (
              <AmountText amount={total} currency={currency} variant="titleSm" weight="extraBold" />
            ) : (
              <AppText variant="titleSm" weight="extraBold">
                Request price
              </AppText>
            )}
          </View>
          <AppButton title="Continue to pay" onPress={submit} loading={submitting} disabled={!canSubmit} style={styles.barButton} />
        </View>
      </BottomActionBar>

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
  pressed: { opacity: 0.85 },
  body: { gap: spacing[4], paddingBottom: spacing[6] },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing[5] },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },

  // Trip
  trip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[3],
    ...shadows.card
  },
  tripPhoto: { width: 64, height: 64, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },

  // Steps
  step: {
    gap: spacing[3],
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[4]
  },
  stepHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  stepNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  stepNumDone: { backgroundColor: colors.primary, borderColor: colors.primary },
  stepTitleRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing[2] },

  // 1
  counterRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  rowIcon: { width: 38, height: 38, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  stepper: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  stepperBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50]
  },
  stepperBtnPlus: { backgroundColor: colors.primary, borderColor: colors.primary },
  stepperBtnOff: { backgroundColor: colors.surface, borderColor: colors.border },
  stepperValue: { minWidth: 28, textAlign: "center" },

  // 2
  dateButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3],
    minWidth: 0
  },
  dateButtonOn: { borderColor: colors.brand[200], backgroundColor: colors.brand[50] },
  dateRange: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },

  // 3
  airports: { flexDirection: "row", gap: spacing[2] },
  airport: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    gap: 2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingVertical: spacing[3],
    paddingHorizontal: spacing[2]
  },
  airportOn: { borderColor: colors.primary, backgroundColor: colors.brand[50], borderWidth: 1.5 },
  airportTick: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary
  },

  // 4
  choiceRow: { flexDirection: "row", gap: spacing[2] },
  choiceCard: {
    flex: 1,
    minWidth: 0,
    gap: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  choiceCardOn: { borderColor: colors.primary, backgroundColor: colors.brand[50], borderWidth: 1.5 },
  choiceTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 2 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },

  // 5
  sexLabel: { marginBottom: spacing[2] },
  segment: {
    flexDirection: "row",
    gap: 4,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    padding: 4
  },
  segmentItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
    borderRadius: radius.sm,
    paddingHorizontal: spacing[2]
  },
  segmentItemOn: { backgroundColor: colors.white, ...shadows.card },
  notesInput: { minHeight: 96, paddingTop: spacing[3], textAlignVertical: "top" },

  // 6
  priceBox: { gap: spacing[3], borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing[3] },
  priceRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  policy: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[3]
  },
  policyOn: { borderColor: colors.brand[200], backgroundColor: colors.brand[50] },
  switch: { width: 44, height: 26, borderRadius: 13, backgroundColor: "#cbd5e1", padding: 3, marginTop: 2 },
  switchOn: { backgroundColor: colors.primary },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.white },
  knobOn: { transform: [{ translateX: 18 }] },
  policyLink: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6, alignSelf: "flex-start" },
  payRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  logos: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  logoWrap: {
    width: 40,
    height: 26,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 3
  },
  logo: { width: 32, height: 18 },

  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "#fecaca",
    backgroundColor: "#fef2f2",
    padding: spacing[3]
  },
  barRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  barButton: { minWidth: 160 }
});
