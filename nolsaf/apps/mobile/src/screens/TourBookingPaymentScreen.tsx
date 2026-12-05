import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CheckCircle2, Clock3, CreditCard, Landmark, MapPin, ReceiptText, ShieldCheck, Smartphone } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, ImageSourcePropType, Pressable, StyleSheet, View } from "react-native";
import * as WebBrowser from "expo-web-browser";

import {
  AmountText,
  AppButton,
  AppCard,
  AppInput,
  AppStack,
  AppText,
  BottomActionBar,
  CodeText,
  MnoPhoneStatus,
  SafeScreen,
  ScreenHeader,
  StateView
} from "../components";
import { useSecureScreen } from "../lib/secureScreen";
import { ApiError } from "../lib/apiClient";
import { getBankOtpInstruction } from "../lib/bankOtp";
import { classifyCardCheckoutResult } from "../lib/cardCheckout";
import { capTzPhoneInput, normalizeTzPhone } from "../lib/phone";
import { fetchPaymentMethodAvailability, toAvailabilityMap } from "../lib/serviceAvailability";
import { RootStackParamList } from "../navigation/types";
import { capTanzaniaMnoNationalInput, inspectTanzaniaMnoInput, withTanzaniaMnoCountryCode } from "../payments";
import {
  fetchTourPaymentStatus,
  initiateTourBankPayment,
  initiateTourCardPayment,
  initiateTourMnoPayment,
  TourPaymentBooking
} from "../tours";
import { colors, radius, spacing } from "../theme";

import airtelLogo from "../../assets/payments/airtel.png";
import azampesaLogo from "../../assets/payments/azampesa.png";
import crdbLogo from "../../assets/payments/crdb.png";
import halopesaLogo from "../../assets/payments/halopesa.png";
import mastercardLogo from "../../assets/payments/mastercard.png";
import mixxLogo from "../../assets/payments/mixx.png";
import mpesaLogo from "../../assets/payments/mpesa.png";
import nmbLogo from "../../assets/payments/nmb.png";
import visaLogo from "../../assets/payments/visa.png";

type Props = NativeStackScreenProps<RootStackParamList, "TourBookingPayment">;
type Status = "idle" | "pending" | "success" | "timeout" | "failed";
type Channel = "MNO" | "BANK" | "CARD";
type MnoProvider = "Mpesa" | "Tigo" | "Airtel" | "Halopesa" | "Azampesa";
type TourMnoProviderCode = "MPESA" | "Mixx" | "Airtel" | "Halopesa" | "Azampesa";

const CARD_RETURN_URL = "nolsaf://tour-card-return";
const PAYMENT_WAIT_SECONDS = 4 * 60;
const POLL_MAX_ATTEMPTS = 45;
const UNAVAILABLE_FALLBACK = "This payment method is temporarily unavailable. Please choose another method.";

function explainUnavailableMethod(name: string, reason: string | null) {
  Alert.alert(`${name} unavailable`, reason?.trim() || UNAVAILABLE_FALLBACK, [{ text: "Got it" }]);
}

const PROVIDERS: Array<{ id: MnoProvider; name: string; logo: ImageSourcePropType }> = [
  { id: "Mpesa", name: "M-Pesa", logo: mpesaLogo },
  { id: "Tigo", name: "Mixx by Yas", logo: mixxLogo },
  { id: "Airtel", name: "Airtel Money", logo: airtelLogo },
  { id: "Halopesa", name: "HaloPesa", logo: halopesaLogo },
  { id: "Azampesa", name: "AzamPesa", logo: azampesaLogo }
];

const TOUR_PROVIDER_CODES: Record<MnoProvider, TourMnoProviderCode> = {
  Mpesa: "MPESA",
  Tigo: "Mixx",
  Airtel: "Airtel",
  Halopesa: "Halopesa",
  Azampesa: "Azampesa"
};

const BANKS: Array<{ code: "CRDB" | "NMB"; name: string; logo: ImageSourcePropType }> = [
  { code: "CRDB", name: "CRDB Bank", logo: crdbLogo },
  { code: "NMB", name: "NMB Bank", logo: nmbLogo }
];

function formatCountdown(total: number) {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function prettyDate(value?: string | null) {
  if (!value) return "Date not set";
  const d = new Date(value);
  return isNaN(d.getTime()) ? value : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

export function TourBookingPaymentScreen({ navigation, route }: Props) {
  useSecureScreen();
  const { bookingId, accessToken } = route.params;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [booking, setBooking] = useState<TourPaymentBooking | null>(null);
  const [channel, setChannel] = useState<Channel>("MNO");
  const [provider, setProvider] = useState<MnoProvider | null>(null);
  const [phone, setPhone] = useState("");
  const [bankCode, setBankCode] = useState<"CRDB" | "NMB" | "">("");
  const [bankAccount, setBankAccount] = useState("");
  const [bankMobile, setBankMobile] = useState("");
  const [bankOtp, setBankOtp] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [paymentRef, setPaymentRef] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(PAYMENT_WAIT_SECONDS);
  const mnoPhoneState = inspectTanzaniaMnoInput(withTanzaniaMnoCountryCode(phone), provider);

  // Admin-controlled availability, the same switches the stay checkout listens to. Fails open
  // (empty map = everything enabled) so a network hiccup never blocks paying; the server
  // still refuses a method an admin has switched off.
  const [payAvailability, setPayAvailability] = useState<Map<string, { isEnabled: boolean; reason: string | null }>>(new Map());
  const methodGate = useCallback((key: string) => payAvailability.get(key) ?? { isEnabled: true, reason: null }, [payAvailability]);

  useEffect(() => {
    let alive = true;
    fetchPaymentMethodAvailability()
      .then((rows) => {
        if (alive) setPayAvailability(toAvailabilityMap(rows));
      })
      .catch(() => {
        // Fail open: leave every method enabled if we cannot reach the endpoint.
      });
    return () => {
      alive = false;
    };
  }, []);

  // A method switched off after it was picked is dropped, so the button never pays with it.
  useEffect(() => {
    if (provider && !methodGate(provider).isEnabled) setProvider(null);
    if (bankCode && !methodGate(`BANK_${bankCode}`).isEnabled) setBankCode("");
  }, [methodGate, provider, bankCode]);

  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const attemptsRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (pollRef.current) clearTimeout(pollRef.current);
    if (countdownRef.current) clearInterval(countdownRef.current);
    pollRef.current = null;
    countdownRef.current = null;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchTourPaymentStatus(bookingId, accessToken);
      setBooking(res.booking);
      if (res.booking.paymentStatus === "PAID") setStatus("success");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load this tour payment.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, bookingId]);

  useEffect(() => {
    load();
    return () => stopPolling();
  }, [load, stopPolling]);

  const beginPolling = useCallback(() => {
    stopPolling();
    attemptsRef.current = 0;
    setRemaining(PAYMENT_WAIT_SECONDS);

    countdownRef.current = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          stopPolling();
          setStatus((current) => (current === "pending" ? "timeout" : current));
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const scheduleNext = () => {
      if (attemptsRef.current >= POLL_MAX_ATTEMPTS) {
        stopPolling();
        setStatus((current) => (current === "pending" ? "timeout" : current));
        return;
      }
      const delay = attemptsRef.current < 20 ? 3000 : 10000;
      pollRef.current = setTimeout(async () => {
        attemptsRef.current += 1;
        try {
          const res = await fetchTourPaymentStatus(bookingId, accessToken);
          setBooking(res.booking);
          if (res.booking.paymentStatus === "PAID") {
            stopPolling();
            setStatus("success");
            setError(null);
            return;
          }
        } catch {
          // Keep polling through short network interruptions.
        }
        scheduleNext();
      }, delay);
    };

    scheduleNext();
  }, [accessToken, bookingId, stopPolling]);

  function handleError(err: unknown) {
    const api = err as ApiError;
    setError(api?.message || "Could not start payment. Please try again.");
    setStatus("failed");
  }

  async function payMobileMoney() {
    if (!provider) {
      setError("Choose a mobile money provider.");
      return;
    }
    const phoneCheck = inspectTanzaniaMnoInput(withTanzaniaMnoCountryCode(phone), provider);
    if (!phoneCheck.canSubmit || !phoneCheck.normalizedPhone) {
      setError(phoneCheck.message);
      return;
    }
    const phoneForApi = phoneCheck.normalizedPhone;
    setError(null);
    setStatus("pending");
    try {
      const res = await initiateTourMnoPayment({ bookingId, accessToken, phoneNumber: phoneForApi, provider: TOUR_PROVIDER_CODES[provider] });
      setPaymentRef(res.paymentRef || res.transactionId || null);
      beginPolling();
    } catch (err) {
      handleError(err);
    }
  }

  async function payBank() {
    if (!bankCode) {
      setError("Choose your bank.");
      return;
    }
    const bankMobileForApi = normalizeTzPhone(bankMobile);
    if (!bankAccount.trim()) {
      setError("Enter the bank account number you selected while generating the OTP.");
      return;
    }
    if (!bankMobileForApi) {
      setError("Enter the mobile number registered with your bank account.");
      return;
    }
    if (!bankOtp.trim()) {
      setError("Enter the OTP generated from your bank menu.");
      return;
    }
    setError(null);
    setStatus("pending");
    try {
      const res = await initiateTourBankPayment({
        bookingId,
        accessToken,
        bankCode,
        accountNumber: bankAccount.trim(),
        merchantMobileNumber: bankMobileForApi,
        otp: bankOtp.trim()
      });
      setPaymentRef(res.paymentRef || res.transactionId || null);
      beginPolling();
    } catch (err) {
      handleError(err);
    }
  }

  async function payCard() {
    setError(null);
    try {
      const res = await initiateTourCardPayment({ bookingId, accessToken });
      if (!res.checkoutUrl) {
        setError("Card payment is not available yet. Use mobile money or bank.");
        return;
      }
      setPaymentRef(res.paymentRef || res.transactionId || null);
      const browserResult = await WebBrowser.openAuthSessionAsync(res.checkoutUrl, CARD_RETURN_URL);
      const checkout = classifyCardCheckoutResult(browserResult);

      let statusCheckFailed = false;
      try {
        const latest = await fetchTourPaymentStatus(bookingId, accessToken);
        setBooking(latest.booking);
        if (latest.booking.paymentStatus === "PAID") {
          setStatus("success");
          setError(null);
          return;
        }
      } catch {
        statusCheckFailed = true;
        // Returned checkouts continue through polling; a closed browser returns
        // to payment choices instead of pretending a payment is still active.
      }

      if (checkout.kind === "closed") {
        setStatus("idle");
        setError(
          statusCheckFailed
            ? "Card checkout was closed, but payment status could not be checked. Reconnect and reopen this payment before trying again."
            : "Card checkout was closed. No payment was confirmed. You can try again or choose another method."
        );
        return;
      }
      if (checkout.status === "failed") {
        setStatus("failed");
        setError("The card payment was not completed. Please try again or choose another payment method.");
        return;
      }
      setStatus("pending");
      beginPolling();
    } catch (err) {
      handleError(err);
    }
  }

  if (loading) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Payment" onBack={() => navigation.goBack()} />
        <View style={styles.centerFill}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeScreen>
    );
  }

  if (loadError || !booking) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Payment" onBack={() => navigation.goBack()} />
        <View style={styles.centerFill}>
          <StateView title="Could not load payment" message={loadError || "Tour booking not found."} actionLabel="Try again" onAction={load} />
        </View>
      </SafeScreen>
    );
  }

  const currency = booking.currency || "TZS";
  const total = Number(booking.grossAmount || 0);
  const operatorName = booking.operatorSnapshot?.companyName || "Tour operator";
  const bankInstruction = getBankOtpInstruction(bankCode);
  const bankReady = Boolean(bankCode && bankAccount.trim() && normalizeTzPhone(bankMobile) && bankOtp.trim());

  if (status === "success") {
    return (
      <SafeScreen contentStyle={styles.body}>
        <View style={styles.successMark}>
          <CheckCircle2 color={colors.success} size={42} />
        </View>
        <AppText variant="title" weight="extraBold" style={styles.centerText}>
          Payment confirmed
        </AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.centerText}>
          Your tour package is paid. Keep the booking code ready for your trip.
        </AppText>
        <AppCard>
          <AppStack gap={3}>
            <AppText variant="label" weight="bold" tone="muted">
              BOOKING CODE
            </AppText>
            {booking.bookingCode ? (
              <CodeText value={booking.bookingCode} variant="title" weight="extraBold" tone="primary" maxLines={1} />
            ) : (
              <AppText variant="bodySmall" tone="muted">
                Your booking code will appear shortly.
              </AppText>
            )}
            <SummaryRows booking={booking} currency={currency} />
          </AppStack>
        </AppCard>
        <AppButton title="Open My Tours" onPress={() => navigation.navigate("MyTours")} icon={<ReceiptText color={colors.white} size={18} />} />
        <AppButton title="Browse more tours" variant="secondary" onPress={() => navigation.navigate("TourPackages")} />
      </SafeScreen>
    );
  }

  if (status === "pending") {
    return (
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Confirming payment" onBack={() => navigation.goBack()} />
        <AppCard>
          <AppStack gap={4}>
            <View style={styles.pendingHead}>
              <ActivityIndicator color={colors.primary} />
              <View style={styles.flex}>
                <AppText variant="titleSm" weight="bold">
                  {channel === "BANK" ? "Confirm in your bank" : channel === "CARD" ? "Verifying card payment" : "Check your phone"}
                </AppText>
                <AppText variant="bodySmall" tone="muted">
                  {channel === "BANK"
                    ? "We are confirming the bank checkout using the OTP you generated."
                    : channel === "CARD"
                      ? "We are checking the card payment result."
                      : "Approve the mobile money prompt to complete payment."}
                </AppText>
              </View>
            </View>
            <View style={styles.countdownBox}>
              <Clock3 color={colors.primary} size={16} />
              <AppText variant="title" weight="extraBold" tone="primary">
                {formatCountdown(remaining)}
              </AppText>
              <AppText variant="caption" tone="soft">
                time left
              </AppText>
            </View>
            {paymentRef ? (
              <View style={styles.refBox}>
                <AppText variant="caption" tone="soft">
                  Reference
                </AppText>
                <CodeText value={paymentRef} maxLines={1} />
              </View>
            ) : null}
          </AppStack>
        </AppCard>
      </SafeScreen>
    );
  }

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Payment" subtitle="Choose how to pay to confirm your trip." onBack={() => navigation.goBack()} />

        {status === "timeout" ? (
          <View style={styles.noticeWarn}>
            <AppText variant="caption" weight="semiBold" tone="warning">
              We did not get a confirmation yet. Your booking is saved. You can send the request again below.
            </AppText>
          </View>
        ) : null}

        {/* Summary */}
        <AppCard>
          <AppStack gap={3}>
            <SummaryHead booking={booking} operatorName={operatorName} />
            <View style={styles.divider} />
            <SummaryRows booking={booking} currency={currency} />
            <View style={styles.divider} />
            <View style={styles.priceRow}>
              <AppText variant="bodySmall" weight="bold" style={styles.flex}>
                Total
              </AppText>
              <AmountText amount={total} currency={currency} variant="titleSm" weight="extraBold" tone="primary" />
            </View>
          </AppStack>
        </AppCard>

        {/* Payment method */}
        <AppCard>
          <AppStack gap={3}>
            <AppText variant="label" weight="bold" tone="muted">
              PAY WITH
            </AppText>

            <View style={styles.channelRow}>
              {(
                [
                  { key: "MNO", label: "Mobile money", Icon: Smartphone, color: "#dc2626" },
                  { key: "BANK", label: "Bank", Icon: Landmark, color: "#15803d" },
                  { key: "CARD", label: "Card", Icon: CreditCard, color: "#6d28d9" }
                ] as Array<{ key: Channel; label: string; Icon: typeof Smartphone; color: string }>
              ).map(({ key, label, Icon, color }) => {
                const on = channel === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      setChannel(key);
                      setError(null);
                    }}
                    style={[styles.channelTab, on && styles.channelTabOn]}
                  >
                    <Icon color={color} size={18} />
                    <AppText variant="caption" weight="bold" tone={on ? "primary" : "default"} numberOfLines={1}>
                      {label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.methodPanel}>
              <AppStack gap={3}>
                {channel === "MNO" ? (
                  <>
                    <View style={styles.providerGrid}>
                      {PROVIDERS.map((item) => {
                        const gate = methodGate(item.id);
                        const disabled = !gate.isEnabled;
                        const active = provider === item.id;
                        return (
                          <Pressable
                            key={item.id}
                            accessibilityRole="button"
                            accessibilityLabel={disabled ? `${item.name}, unavailable` : item.name}
                            accessibilityHint={disabled ? "Shows why this payment method is unavailable" : undefined}
                            accessibilityState={{ disabled, selected: active }}
                            onPress={() => {
                              if (disabled) {
                                explainUnavailableMethod(item.name, gate.reason);
                                return;
                              }
                              setProvider(item.id);
                            }}
                            style={[styles.providerTile, active && styles.providerTileOn, disabled && styles.methodTileOff]}
                          >
                            <Image source={item.logo} style={[styles.providerLogo, disabled && styles.methodLogoOff]} resizeMode="contain" />
                            <AppText variant="caption" weight="semiBold" tone={disabled ? "soft" : active ? "primary" : "muted"} numberOfLines={1}>
                              {item.name}
                            </AppText>
                            {disabled ? (
                              <AppText variant="caption" weight="semiBold" numberOfLines={1} style={styles.methodOffLabel}>
                                Unavailable
                              </AppText>
                            ) : active ? (
                              <View style={styles.providerCheck}>
                                <CheckCircle2 color={colors.primary} size={16} />
                              </View>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                    <AppInput
                      label="Mobile money number"
                      prefix="+255"
                      value={phone}
                      onChangeText={(value) => setPhone(capTanzaniaMnoNationalInput(value))}
                      placeholder="765 012 370"
                      keyboardType="phone-pad"
                      maxLength={13}
                    />
                    <MnoPhoneStatus state={mnoPhoneState} selectedProvider={provider} />
                  </>
                ) : channel === "BANK" ? (
                  <>
                    <AppText variant="caption" weight="semiBold" tone="muted">
                      Select your bank
                    </AppText>
                    <View style={styles.bankList}>
                      {BANKS.map((item) => {
                        const gate = methodGate(`BANK_${item.code}`);
                        const disabled = !gate.isEnabled;
                        const active = bankCode === item.code;
                        return (
                          <Pressable
                            key={item.code}
                            accessibilityRole="button"
                            accessibilityLabel={disabled ? `${item.name}, unavailable` : item.name}
                            accessibilityHint={disabled ? "Shows why this payment method is unavailable" : undefined}
                            accessibilityState={{ disabled, selected: active }}
                            onPress={() => {
                              if (disabled) {
                                explainUnavailableMethod(item.name, gate.reason);
                                return;
                              }
                              setBankCode(item.code);
                            }}
                            style={[styles.bankTile, active && styles.bankTileOn, disabled && styles.methodTileOff]}
                          >
                            <Image source={item.logo} style={[styles.bankLogo, disabled && styles.methodLogoOff]} resizeMode="contain" />
                            <View style={styles.flex}>
                              <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                                {item.name}
                              </AppText>
                              {!disabled ? (
                                <AppText variant="caption" tone="soft" numberOfLines={1}>
                                  Pay with an OTP from your bank menu
                                </AppText>
                              ) : null}
                            </View>
                            {disabled ? (
                              <View style={styles.unavailablePill}>
                                <AppText variant="caption" weight="semiBold" style={styles.unavailablePillText}>
                                  Unavailable
                                </AppText>
                              </View>
                            ) : (
                              <View style={[styles.bankRadio, active && styles.bankRadioOn]}>
                                {active ? <CheckCircle2 color={colors.white} size={14} /> : null}
                              </View>
                            )}
                          </Pressable>
                        );
                      })}
                    </View>
                    {bankInstruction ? (
                      <View style={styles.otpGuide}>
                        <AppText variant="caption" weight="bold" tone="primary">
                          {bankInstruction.title}
                        </AppText>
                        {bankInstruction.steps.map((step, index) => (
                          <AppText key={step} variant="caption" tone="muted">
                            {index + 1}. {step}
                          </AppText>
                        ))}
                      </View>
                    ) : null}
                    <AppInput
                      label="Bank account number"
                      required
                      value={bankAccount}
                      onChangeText={setBankAccount}
                      placeholder="Account number selected for OTP"
                      keyboardType="number-pad"
                      maxLength={30}
                    />
                    <AppInput
                      label="Bank registered mobile number"
                      required
                      value={bankMobile}
                      onChangeText={(value) => setBankMobile(capTzPhoneInput(value))}
                      placeholder="07XXXXXXXX or +255 7XXXXXXXX"
                      keyboardType="phone-pad"
                      maxLength={13}
                    />
                    <AppInput
                      label="Bank OTP"
                      required
                      value={bankOtp}
                      onChangeText={setBankOtp}
                      placeholder="Enter OTP from bank menu"
                      keyboardType="number-pad"
                      maxLength={50}
                    />
                    <AppText variant="caption" tone="soft">
                      Use the OTP generated from your bank SIM menu. The OTP is submitted securely to confirm this checkout.
                    </AppText>
                  </>
                ) : (
                  <>
                    <View style={styles.cardHead}>
                      <Image source={visaLogo} style={styles.cardBrand} resizeMode="contain" />
                      <Image source={mastercardLogo} style={styles.cardBrand} resizeMode="contain" />
                    </View>
                    {methodGate("CARD").isEnabled ? (
                      <View style={styles.cardNote}>
                        <ShieldCheck color={colors.primary} size={16} />
                        <AppText variant="caption" tone="muted" style={styles.flex}>
                          You will be taken to a secure hosted checkout page to enter your card details, then brought back here.
                          We never see your card number.
                        </AppText>
                      </View>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Card payments, unavailable"
                        accessibilityHint="Shows why card payments are unavailable"
                        accessibilityState={{ disabled: true }}
                        onPress={() => explainUnavailableMethod("Card payments", methodGate("CARD").reason)}
                        style={styles.methodOffNote}
                      >
                        <AppText variant="caption" weight="semiBold" style={styles.methodOffNoteText}>
                          Unavailable · Tap for details
                        </AppText>
                      </Pressable>
                    )}
                  </>
                )}
              </AppStack>
            </View>
          </AppStack>
        </AppCard>

        {error ? (
          <View style={styles.errorBox}>
            <AppText variant="caption" weight="semiBold" tone="danger">
              {error}
            </AppText>
          </View>
        ) : null}

        <View style={styles.secureRow}>
          <ShieldCheck color={colors.primary} size={15} />
          <AppText variant="caption" tone="soft" style={styles.flex}>
            Payments are processed securely. NoLSAF holds your payment until the trip starts.
          </AppText>
        </View>
      </SafeScreen>

      <BottomActionBar>
        <AppButton
          title={
            status === "timeout" || status === "failed"
              ? "Try again"
              : channel === "CARD"
                ? `Continue to card ${total.toLocaleString()} ${currency}`
                : `Pay ${total.toLocaleString()} ${currency}`
          }
          onPress={channel === "BANK" ? payBank : channel === "CARD" ? payCard : payMobileMoney}
          disabled={
            channel === "BANK"
              ? !bankReady || !methodGate(`BANK_${bankCode}`).isEnabled
              : channel === "CARD"
                ? !methodGate("CARD").isEnabled
                : !provider || !mnoPhoneState.canSubmit || !methodGate(provider).isEnabled
          }
          icon={channel === "BANK" ? <Landmark color={colors.white} size={18} /> : channel === "CARD" ? <CreditCard color={colors.white} size={18} /> : <Smartphone color={colors.white} size={18} />}
        />
      </BottomActionBar>
    </View>
  );
}

/** The trip in one line, like the stay payment summary head. */
function SummaryHead({ booking, operatorName }: { booking: TourPaymentBooking; operatorName: string }) {
  const pax = Number(booking.travelerCount || 1);
  return (
    <View style={styles.summaryHead}>
      <View style={styles.summaryIcon}>
        <MapPin color={colors.primary} size={20} />
      </View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
          {booking.title || "Tour package"}
        </AppText>
        <AppText variant="caption" tone="soft" numberOfLines={1}>
          {operatorName}
        </AppText>
        <AppText variant="caption" tone="soft" numberOfLines={1}>
          {prettyDate(booking.startDate)} · {pax} {pax === 1 ? "traveller" : "travellers"}
        </AppText>
      </View>
    </View>
  );
}

function SummaryRows({ booking, currency }: { booking: TourPaymentBooking; currency: string }) {
  const pax = Number(booking.travelerCount || 1);
  const unit = Number(booking.unitPrice || 0);
  return (
    <AppStack gap={3}>
      {unit ? <Row label={`${unit.toLocaleString()} ${currency} × ${pax} ${pax === 1 ? "traveller" : "travellers"}`} value={`${(unit * pax).toLocaleString()} ${currency}`} /> : null}
      {/* Tax is always shown for transparency, even when it is 0. */}
      <Row label="Tax" value={`0 ${currency}`} />
    </AppStack>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.priceRow}>
      <AppText variant="bodySmall" tone="muted" style={styles.flex}>
        {label}
      </AppText>
      <AppText variant="bodySmall" weight="semiBold">
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  body: { gap: spacing[4], paddingBottom: spacing[6] },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing[5] },
  centerText: { textAlign: "center" },
  successMark: {
    alignSelf: "center",
    width: 72,
    height: 72,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#e9f7ef",
    marginTop: spacing[4]
  },
  summaryHead: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  summaryIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  divider: { height: 1, backgroundColor: colors.border },
  priceRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  channelRow: { flexDirection: "row", gap: spacing[2] },
  channelTab: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingVertical: spacing[3],
    paddingHorizontal: spacing[1]
  },
  channelTabOn: { backgroundColor: colors.brand[50], borderColor: colors.primary },
  methodPanel: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: "#f3faf9",
    padding: spacing[3]
  },
  providerGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  providerTile: {
    width: "48%",
    minWidth: 0,
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingVertical: spacing[3],
    paddingHorizontal: spacing[2]
  },
  providerTileOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  providerLogo: { width: 64, height: 28 },
  providerCheck: { position: "absolute", top: 6, right: 6 },
  // Methods an admin switched off: kept visible but quiet; the reason shows on tap.
  methodTileOff: { backgroundColor: colors.surface, borderColor: colors.border },
  methodLogoOff: { opacity: 0.5 },
  methodOffLabel: { marginTop: 2, color: colors.warningText },
  methodOffNote: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warningSurface,
    backgroundColor: colors.warningSurface,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3]
  },
  methodOffNoteText: { color: colors.warningText },
  unavailablePill: { backgroundColor: colors.warningSurface, paddingHorizontal: spacing[2], paddingVertical: 4, borderRadius: 999 },
  unavailablePillText: { color: colors.warningText },
  bankList: { gap: spacing[2] },
  bankTile: {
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
  bankTileOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  bankLogo: { width: 52, height: 38 },
  bankRadio: {
    width: 22,
    height: 22,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center"
  },
  bankRadioOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  otpGuide: {
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  cardBrand: { width: 56, height: 34 },
  cardNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2],
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    padding: spacing[3]
  },
  pendingHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], minWidth: 0 },
  countdownBox: { alignItems: "center", gap: spacing[1], borderRadius: radius.md, backgroundColor: colors.brand[50], paddingVertical: spacing[4] },
  refBox: { gap: spacing[1], borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing[3] },
  noticeWarn: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: "#fff7ed",
    padding: spacing[3]
  },
  errorBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: "#fdecec",
    padding: spacing[3]
  },
  secureRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], minWidth: 0 }
});
