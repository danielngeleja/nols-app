/**
 * Tour booking: the last step before payment.
 *
 * Same look as the stay booking review (BookingReviewScreen): quiet cards with small labels,
 * a dates card, a small stepper, radio rows, a price card and the total in the bottom bar.
 *
 * The API refuses a booking unless the cancellation and refund policy was accepted
 * (cancellationPolicyAccepted: true, same as the web), so the checkbox above the button
 * must be ticked before it turns on.
 */
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, BedDouble, CalendarDays, Check, ChevronRight, ExternalLink, Minus, Plane, Plus, ShieldCheck } from "lucide-react-native";
import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import {
  AmountText,
  AppButton,
  AppCard,
  AppInput,
  AppStack,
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

/** Same small stepper as the stay booking screen. */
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
        <Minus color={value <= min ? colors.softText : colors.primary} size={16} />
      </Pressable>
      <AppText variant="bodySmall" weight="bold" style={styles.stepperValue}>
        {value}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="One traveller more"
        disabled={value >= max}
        onPress={() => onChange(Math.min(max, value + 1))}
        style={[styles.stepperBtn, value >= max && styles.stepperBtnOff]}
        hitSlop={6}
      >
        <Plus color={value >= max ? colors.softText : colors.primary} size={16} />
      </Pressable>
    </View>
  );
}

/** Card heading in the stay booking style: small, quiet, with a star when it is required. */
function Label({ text, required, aside }: { text: string; required?: boolean; aside?: string }) {
  return (
    <View style={styles.labelRow}>
      <AppText variant="label" weight="bold" tone="muted">
        {text}
        {required ? (
          <AppText variant="label" weight="bold" tone="danger">
            {" *"}
          </AppText>
        ) : null}
      </AppText>
      {aside ? (
        <AppText variant="caption" tone="soft">
          {aside}
        </AppText>
      ) : null}
    </View>
  );
}

/** One selectable row with a radio, as the stay booking room picker. */
function RadioRow({
  icon,
  title,
  hint,
  active,
  onPress
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.choice, active && styles.choiceOn]}
    >
      <View style={styles.choiceIcon}>{icon}</View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
          {title}
        </AppText>
        {hint ? (
          <AppText variant="caption" tone="soft" numberOfLines={1}>
            {hint}
          </AppText>
        ) : null}
      </View>
      <View style={[styles.radio, active && styles.radioOn]}>{active ? <View style={styles.radioDot} /> : null}</View>
    </Pressable>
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
  const detailsDone = guestName.trim().length >= 2 && phoneValid && emailValid && nationality.trim().length >= 2 && Boolean(sex);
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
    if (!sex) return setFormError("Please choose your sex.");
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
  const paxWord = (n: number) => (n === 1 ? "traveller" : "travellers");

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Review booking" subtitle="Confirm the details, then pay to lock it in." onBack={() => navigation.goBack()} />

        {/* Trip summary */}
        <AppCard>
          <View style={styles.tripRow}>
            <RemoteImage uri={pkg.image} style={styles.tripPhoto} placeholderColor={colors.brand[50]} fallback={<Plane color={colors.brand[300]} size={20} />} />
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
                {title}
              </AppText>
              <AppText variant="caption" tone="muted" numberOfLines={1}>
                {[operator.operatorName || operatorName, duration].filter(Boolean).join(" · ")}
              </AppText>
              <View style={styles.verifiedRow}>
                <ShieldCheck color={colors.success} size={13} />
                <AppText variant="caption" weight="semiBold" tone="success">
                  Verified operator
                </AppText>
              </View>
            </View>
          </View>
        </AppCard>

        {/* Dates */}
        <AppCard>
          <AppStack gap={3}>
            <Label text="YOUR DATES" required />
            {start ? (
              <Pressable accessibilityRole="button" onPress={() => setCalendarVisible(true)} style={styles.dateCard}>
                <View style={styles.dateIcon}>
                  <CalendarDays color={colors.primary} size={16} />
                </View>
                <View style={styles.dateCol}>
                  <AppText variant="caption" weight="semiBold" tone="muted">
                    STARTS
                  </AppText>
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                    {shortDate(start)}
                  </AppText>
                </View>
                {end ? (
                  <>
                    <View style={styles.dateMid}>
                      <View style={styles.daysPill}>
                        <AppText variant="caption" weight="bold" tone="primary">
                          {days} days
                        </AppText>
                      </View>
                      <ArrowRight color={colors.softText} size={14} />
                    </View>
                    <View style={[styles.dateCol, styles.dateColEnd]}>
                      <AppText variant="caption" weight="semiBold" tone="muted">
                        ENDS
                      </AppText>
                      <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                        {shortDate(end)}
                      </AppText>
                    </View>
                  </>
                ) : null}
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" onPress={() => setCalendarVisible(true)} style={styles.dateCard}>
                <View style={styles.dateIcon}>
                  <CalendarDays color={colors.primary} size={16} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="bold">
                    Choose a start date
                  </AppText>
                  <AppText variant="caption" tone="soft">
                    {days ? `${days} ${days === 1 ? "day" : "days"} from the day you pick` : "The day the trip starts"}
                  </AppText>
                </View>
                <ChevronRight color={colors.softText} size={18} />
              </Pressable>
            )}
          </AppStack>
        </AppCard>

        {/* Travellers */}
        <AppCard>
          <AppStack gap={3}>
            <Label text="TRAVELLERS" />
            <View style={styles.counterRow}>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="semiBold">
                  Travellers
                </AppText>
                <AppText variant="caption" tone="soft">
                  {minTravelers === maxTravelers ? `This trip is for ${minTravelers}` : `${minTravelers} to ${maxTravelers} on this trip`}
                </AppText>
              </View>
              <Stepper value={travelers} min={minTravelers} max={maxTravelers} onChange={setTravelers} />
            </View>
          </AppStack>
        </AppCard>

        {/* Arriving at */}
        <AppCard>
          <AppStack gap={3}>
            <Label text="ARRIVING AT" aside="Optional" />
            {INTERNATIONAL_AIRPORTS.map((item) => (
              <RadioRow
                key={item.id}
                icon={<Plane color={colors.primary} size={15} />}
                title={`${item.city} (${item.iataCode})`}
                hint={item.shortLabel}
                active={item.id === airportId}
                onPress={() => setAirportId(item.id === airportId ? "" : item.id)}
              />
            ))}
          </AppStack>
        </AppCard>

        {/* Where you sleep */}
        <AppCard>
          <AppStack gap={3}>
            <Label text="WHERE YOU SLEEP" />
            <RadioRow
              icon={<BedDouble color={colors.primary} size={15} />}
              title="Package stay"
              hint="Keep the operator's choice"
              active={!wantsHotel}
              onPress={() => setWantsHotel(false)}
            />
            <RadioRow
              icon={<BedDouble color={colors.primary} size={15} />}
              title="Choose my own"
              hint="From NoLSAF verified stays"
              active={wantsHotel}
              onPress={() => {
                setWantsHotel(true);
                navigation.navigate("VerifiedStays");
              }}
            />
          </AppStack>
        </AppCard>

        {/* Your details */}
        <AppCard>
          <AppStack gap={4}>
            <Label text="YOUR DETAILS" />
            <AppInput label="Full name" required value={guestName} onChangeText={setGuestName} placeholder="As on your passport" autoCapitalize="words" />
            <PhoneNumberField
              label="Phone"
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
                Sex
                <AppText variant="label" weight="bold" tone="danger">
                  {" *"}
                </AppText>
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
                      <AppText variant="caption" weight="semiBold" tone={active ? "inverse" : "muted"}>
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
          </AppStack>
        </AppCard>

        {/* Price */}
        <AppCard>
          <AppStack gap={3}>
            <Label text="PRICE" />
            {unitPrice ? (
              <>
                <View style={styles.priceRow}>
                  <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                    {unitPrice.toLocaleString()} {currency} × {travelers} {paxWord(travelers)}
                  </AppText>
                  <AppText variant="bodySmall" weight="semiBold">
                    {total.toLocaleString()} {currency}
                  </AppText>
                </View>
                <View style={styles.divider} />
                <View style={styles.priceRow}>
                  <AppText variant="bodySmall" weight="bold" style={styles.flex}>
                    Total
                  </AppText>
                  <AmountText amount={total} currency={currency} variant="titleSm" weight="extraBold" tone="primary" />
                </View>
                <AppText variant="caption" tone="soft">
                  You pay this securely on the next step. NoLSAF holds it until the trip starts.
                </AppText>
              </>
            ) : (
              <AppText variant="bodySmall" weight="semiBold" tone="muted">
                The operator will confirm the price.
              </AppText>
            )}
          </AppStack>
        </AppCard>

        {/* Policy */}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: policyAccepted }}
          onPress={() => {
            setFormError(null);
            setPolicyAccepted((v) => !v);
          }}
          style={styles.policy}
        >
          <View style={[styles.checkbox, policyAccepted && styles.checkboxOn]}>
            {policyAccepted ? <Check color={colors.white} size={13} strokeWidth={3} /> : null}
          </View>
          <View style={styles.flex}>
            <AppText variant="caption" weight="semiBold">
              I accept the cancellation and refund policy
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
              <ExternalLink color={colors.primary} size={11} />
            </Pressable>
          </View>
        </Pressable>

        {formError ? (
          <View style={styles.errorBox} accessibilityLiveRegion="polite">
            <AppText variant="caption" weight="semiBold" tone="danger">
              {formError}
            </AppText>
          </View>
        ) : null}
      </SafeScreen>

      <BottomActionBar>
        <View style={styles.barRow}>
          <View style={styles.flex}>
            <AppText variant="caption" tone="soft">
              Total
            </AppText>
            {unitPrice ? (
              <AmountText amount={total} currency={currency} variant="titleSm" weight="extraBold" />
            ) : (
              <AppText variant="titleSm" weight="extraBold" tone="muted">
                On request
              </AppText>
            )}
          </View>
          <AppButton
            title={!dateValid ? "Choose dates" : !policyAccepted && detailsDone ? "Accept the policy" : "Continue to payment"}
            onPress={!dateValid ? () => setCalendarVisible(true) : submit}
            loading={submitting}
            disabled={dateValid && !canSubmit}
            style={styles.barBtn}
          />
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
  body: { gap: spacing[4], paddingBottom: spacing[6] },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing[5] },
  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  tripRow: { flexDirection: "row", gap: spacing[3], minWidth: 0 },
  tripPhoto: { width: 72, height: 72, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  verifiedRow: { flexDirection: "row", alignItems: "center", gap: spacing[1], marginTop: spacing[1] },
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
  daysPill: { borderRadius: radius.full, backgroundColor: colors.brand[50], paddingHorizontal: spacing[2], paddingVertical: 1 },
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
  choice: {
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
  choiceOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  choiceIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  radio: { width: 20, height: 20, borderRadius: radius.full, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 9, height: 9, borderRadius: radius.full, backgroundColor: colors.primary },
  sexLabel: { marginBottom: spacing[2] },
  segment: { flexDirection: "row", gap: spacing[2] },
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
  notesInput: { minHeight: 88, paddingTop: spacing[3], textAlignVertical: "top" },
  priceRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  divider: { height: 1, backgroundColor: colors.border },
  policy: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], paddingHorizontal: spacing[1] },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  policyLink: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2, alignSelf: "flex-start" },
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
