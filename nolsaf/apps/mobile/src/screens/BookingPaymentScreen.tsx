import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CheckCircle2, Clock3, CreditCard, Landmark, ReceiptText, ShieldCheck, Smartphone } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, ImageSourcePropType, Pressable, StyleSheet, View } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { useAuth } from "../auth";
import {
  fetchInvoice,
  initiateBankPayment,
  initiateCardPayment,
  initiateMnoPayment,
  type InvoiceData,
  type MnoProvider
} from "../bookings";
import {
  LoadProblem,
  PageLoading,
  RideAfterPaying,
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
  StayReceiptSheet
} from "../components";
import { useSecureScreen } from "../lib/secureScreen";
import { ApiError } from "../lib/apiClient";
import { getBankOtpInstruction } from "../lib/bankOtp";
import { classifyCardCheckoutResult } from "../lib/cardCheckout";
import { capTzPhoneInput, normalizeTzPhone } from "../lib/phone";
import { RootStackParamList } from "../navigation/types";
import { capTanzaniaMnoNationalInput, inspectTanzaniaMnoInput, withTanzaniaMnoCountryCode } from "../payments";
import { colors, radius, spacing } from "../theme";

import { fetchPaymentMethodAvailability, toAvailabilityMap } from "../lib/serviceAvailability";

import airtelLogo from "../../assets/payments/airtel.png";
import azampesaLogo from "../../assets/payments/azampesa.png";
import crdbLogo from "../../assets/payments/crdb.png";
import visaLogo from "../../assets/payments/visa.png";
import halopesaLogo from "../../assets/payments/halopesa.png";
import mixxLogo from "../../assets/payments/mixx.png";
import mpesaLogo from "../../assets/payments/mpesa.png";
import nmbLogo from "../../assets/payments/nmb.png";

type Props = NativeStackScreenProps<RootStackParamList, "BookingPayment">;

type PayStatus = "idle" | "pending" | "success" | "timeout" | "failed";
type Channel = "MNO" | "BANK" | "CARD";

const CARD_RETURN_URL = "nolsaf://card-return";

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

// AzamPay Bank Checkout only settles CRDB and NMB. Listing more would let a
// guest pick a bank that always fails. Add others only when AzamPay confirms them.
// To show real logos, drop crdb.png / nmb.png into assets/payments and set `logo`.
const BANKS: Array<{ code: string; name: string; tagline: string; color: string; logo?: ImageSourcePropType }> = [
  { code: "CRDB", name: "CRDB Bank", tagline: "Pay from your CRDB account", color: "#0E7C3A", logo: crdbLogo },
  { code: "NMB", name: "NMB Bank", tagline: "Pay from your NMB account", color: "#00A1DE", logo: nmbLogo }
];

function formatCountdown(total: number): string {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function BookingPaymentScreen({ navigation, route }: Props) {
  useSecureScreen();
  const { token } = useAuth();
  const { invoiceId, accessToken } = route.params;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);

  const [channel, setChannel] = useState<Channel>("MNO");
  const [provider, setProvider] = useState<MnoProvider | null>(null);
  const [phone, setPhone] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [bankMobile, setBankMobile] = useState("");
  const [bankOtp, setBankOtp] = useState("");
  const [status, setStatus] = useState<PayStatus>("idle");
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentRef, setPaymentRef] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(PAYMENT_WAIT_SECONDS);
  const mnoPhoneState = inspectTanzaniaMnoInput(withTanzaniaMnoCountryCode(phone), provider);

  // Admin-controlled availability, fetched live so nothing is hardcoded. Fails
  // open (empty map = everything enabled) so a network hiccup never blocks paying.
  const [payAvailability, setPayAvailability] = useState<Map<string, { isEnabled: boolean; reason: string | null }>>(
    new Map()
  );
  const methodGate = useCallback(
    (key: string) => payAvailability.get(key) ?? { isEnabled: true, reason: null },
    [payAvailability]
  );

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

  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const attemptsRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
    if (countdownRef.current) {
      clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const inv = await fetchInvoice(invoiceId, accessToken);
      setInvoice(inv);
      // Do not prefill: the payer enters the number for the account they want
      // charged, which may differ from the booking contact.
      if (inv.status === "PAID") setStatus("success");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load this invoice.");
    } finally {
      setLoading(false);
    }
  }, [invoiceId, accessToken]);

  useEffect(() => {
    load();
    return () => stopPolling();
  }, [load, stopPolling]);

  const beginPolling = useCallback(() => {
    attemptsRef.current = 0;
    setRemaining(PAYMENT_WAIT_SECONDS);

    countdownRef.current = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          stopPolling();
          setStatus((s) => (s === "pending" ? "timeout" : s));
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const pollOnce = async (): Promise<boolean> => {
      const inv = await fetchInvoice(invoiceId, accessToken);
      setInvoice(inv);
      if (inv.status === "PAID") {
        stopPolling();
        setStatus("success");
        setError(null);
        return true;
      }
      return false;
    };

    const scheduleNext = () => {
      if (attemptsRef.current >= POLL_MAX_ATTEMPTS) {
        stopPolling();
        setStatus((s) => (s === "pending" ? "timeout" : s));
        return;
      }
      const delay = attemptsRef.current < 20 ? 3000 : 10000;
      pollRef.current = setTimeout(async () => {
        attemptsRef.current += 1;
        try {
          const done = await pollOnce();
          if (done) return;
        } catch {
          // transient — keep polling
        }
        scheduleNext();
      }, delay);
    };

    scheduleNext();
  }, [invoiceId, accessToken, stopPolling]);

  async function handlePay() {
    if (!invoice || !provider) {
      setError("Choose a mobile network to continue.");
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
      const res = await initiateMnoPayment(token, {
        invoiceId: invoice.id,
        phoneNumber: phoneForApi,
        provider,
        accessToken
      });
      setPaymentRef(res.paymentRef || res.transactionId || invoice.paymentRef || null);
      beginPolling();
    } catch (err) {
      handlePayError(err);
    }
  }

  async function handleBankPay() {
    if (!invoice || !bankCode) {
      setError("Choose your bank to continue.");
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
      const res = await initiateBankPayment(token, {
        invoiceId: invoice.id,
        bankCode,
        accountNumber: bankAccount.trim(),
        merchantMobileNumber: bankMobileForApi,
        otp: bankOtp.trim(),
        accessToken
      });
      setPaymentRef(res.paymentRef || res.transactionId || invoice.paymentRef || null);
      beginPolling();
    } catch (err) {
      handlePayError(err);
    }
  }

  async function handleCardPay() {
    if (!invoice) return;
    setError(null);
    try {
      const res = await initiateCardPayment(token, { invoiceId: invoice.id, accessToken });
      const url = res.checkoutUrl;
      if (!url) {
        setError("Card payment could not start. Please use mobile money or bank for now.");
        return;
      }
      setPaymentRef(res.paymentRef || res.transactionId || invoice.paymentRef || null);
      const browserResult = await WebBrowser.openAuthSessionAsync(url, CARD_RETURN_URL);
      const checkout = classifyCardCheckoutResult(browserResult);

      // Always ask our API once after the browser returns. This catches a payment
      // that settled just before the customer closed the browser without ever
      // trusting the redirect itself as proof of payment.
      let statusCheckFailed = false;
      try {
        const latest = await fetchInvoice(invoiceId, accessToken);
        setInvoice(latest);
        if (latest.status === "PAID") {
          setStatus("success");
          setError(null);
          return;
        }
      } catch {
        statusCheckFailed = true;
        // A short API interruption must not turn a browser close into a fake
        // waiting state. Returned checkouts can continue through normal polling.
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
      const api = err as ApiError;
      if (api?.status === 503) {
        setError(api?.message || "Card payment is being set up. Please use mobile money or bank for now.");
      } else if (api?.status === 401) {
        setError("Your session expired. Please sign in again to pay.");
      } else {
        setError(api?.message || "Could not start the card payment. Please try again.");
      }
    }
  }

  function handlePayError(err: unknown) {
    const api = err as ApiError;
    if (api?.status === 429) {
      setError("Too many payment attempts. Please wait a moment and try again.");
    } else if (api?.status === 401) {
      setError("Your session expired. Please sign in again to pay.");
    } else {
      setError(api?.message || "Could not start the payment. Please try again.");
    }
    setStatus("failed");
  }

  if (loading) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Payment" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <PageLoading label="Loading your payment" />
        </View>
      </SafeScreen>
    );
  }

  if (loadError || !invoice) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Payment" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <LoadProblem what="Your payment" message={loadError || "Invoice not found."} onRetry={load} />
        </View>
      </SafeScreen>
    );
  }

  const currency = invoice.currency || "TZS";
  const breakdown = invoice.priceBreakdown;
  const bookingCode = invoice.booking.bookingCode;
  const bankInstruction = getBankOtpInstruction(bankCode);
  const bankReady = Boolean(bankCode && bankAccount.trim() && normalizeTzPhone(bankMobile) && bankOtp.trim());

  // ── Success ──
  if (status === "success") {
    return (
      <SafeScreen contentStyle={styles.body}>
        <View style={styles.successMark}>
          <CheckCircle2 color={colors.success} size={40} />
        </View>
        <AppText variant="title" weight="extraBold" style={styles.center}>
          Payment successful
        </AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.center}>
          Your stay at {invoice.property.title} is confirmed.
        </AppText>

        <AppCard>
          <AppStack gap={3}>
            <AppText variant="label" weight="bold" tone="muted">
              BOOKING CODE
            </AppText>
            {bookingCode ? (
              <CodeText value={bookingCode} variant="title" weight="bold" tone="primary" maxLines={1} />
            ) : (
              <AppText variant="bodySmall" tone="muted">
                Your booking code is being generated and will appear in My Bookings shortly.
              </AppText>
            )}
            <AppText variant="caption" tone="soft">
              Present this code at check in.
            </AppText>
          </AppStack>
        </AppCard>

        {invoice.booking.includeTransport !== false && token ? (
          <RideAfterPaying
            token={token}
            stay={{ propertyId: invoice.property.id, checkIn: invoice.booking.checkIn, checkOut: invoice.booking.checkOut }}
            onOpen={(ride) => navigation.navigate("RideDetail", ride)}
          />
        ) : null}

        {bookingCode && token ? (
          <AppButton
            title="Download receipt"
            variant="secondary"
            icon={<ReceiptText color={colors.primary} size={18} />}
            onPress={() => setReceiptOpen(true)}
          />
        ) : null}
        <AppButton
          title="Go to My Bookings"
          icon={<ReceiptText color={colors.white} size={18} />}
          onPress={() => navigation.navigate("MyBookings", undefined, { pop: true })}
        />
        <AppButton title="Back to home" variant="secondary" onPress={() => navigation.navigate("Onboarding", undefined, { pop: true })} />

        {receiptOpen && bookingCode && token ? (
          <StayReceiptSheet
            visible
            token={token}
            bookingKey={invoice.booking.id}
            bookingCode={bookingCode}
            propertyTitle={invoice.property.title}
            checkIn={invoice.booking.checkIn}
            checkOut={invoice.booking.checkOut}
            amountLabel={`${Number(invoice.totalAmount).toLocaleString()} ${invoice.currency || "TZS"}`}
            onClose={() => setReceiptOpen(false)}
          />
        ) : null}
      </SafeScreen>
    );
  }

  // ── Pending ──
  if (status === "pending") {
    return (
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Waiting for payment" onBack={() => navigation.goBack()} />
        <AppCard>
          <AppStack gap={4}>
            <View style={styles.pendingHead}>
              <ActivityIndicator color={colors.primary} />
              <View style={styles.flex}>
                <AppText variant="titleSm" weight="bold">
                  {channel === "BANK" ? "Confirm in your bank" : channel === "CARD" ? "Verifying your card" : "Check your phone"}
                </AppText>
                <AppText variant="bodySmall" tone="muted">
                  {channel === "BANK"
                    ? `We are confirming the ${BANKS.find((b) => b.code === bankCode)?.name || "bank"} checkout using the OTP you generated.`
                    : channel === "CARD"
                      ? "We are confirming your card payment. This can take a moment."
                      : `We sent a payment request to ${phone}. Approve the prompt on your mobile money account to confirm.`}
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
              <View style={styles.refRow}>
                <AppText variant="caption" tone="soft">
                  Reference
                </AppText>
                <CodeText value={paymentRef} maxLines={1} />
              </View>
            ) : null}
            <AppText variant="caption" tone="soft" style={styles.center}>
              Keep this screen open while we confirm.
            </AppText>
          </AppStack>
        </AppCard>
      </SafeScreen>
    );
  }

  // ── Idle / failed / timeout: choose method + pay ──
  return (
    <View style={styles.flex}>
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Payment" subtitle="Choose how to pay to confirm your stay." onBack={() => navigation.goBack()} />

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
            <View style={styles.summaryHead}>
              {invoice.property.primaryImage ? (
                <Image source={{ uri: invoice.property.primaryImage }} style={styles.summaryImage} />
              ) : (
                <View style={[styles.summaryImage, styles.summaryImageEmpty]} />
              )}
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
                  {invoice.property.title}
                </AppText>
                <AppText variant="caption" tone="soft">
                  {invoice.booking.nights} {invoice.booking.nights === 1 ? "night" : "nights"}
                  {invoice.booking.roomCode ? ` · ${invoice.booking.roomCode}` : ""}
                </AppText>
              </View>
            </View>
            <View style={styles.divider} />
            {breakdown ? (
              <>
                <Row label="Accommodation" value={`${breakdown.accommodationSubtotal.toLocaleString()} ${currency}`} />
                {breakdown.transportFare > 0 ? (
                  <Row label="Transport" value={`${breakdown.transportFare.toLocaleString()} ${currency}`} />
                ) : null}
                {/* Tax is always shown for transparency, even when it is 0. */}
                <Row
                  label={`Tax${breakdown.taxPercent ? ` (${breakdown.taxPercent}%)` : ""}`}
                  value={`${(breakdown.taxAmount || 0).toLocaleString()} ${currency}`}
                />
                {breakdown.discount > 0 ? <Row label="Discount" value={`-${breakdown.discount.toLocaleString()} ${currency}`} /> : null}
                <View style={styles.divider} />
              </>
            ) : null}
            <View style={styles.priceRow}>
              <AppText variant="bodySmall" weight="bold" style={styles.flex}>
                Total
              </AppText>
              <AmountText amount={invoice.totalAmount} currency={currency} variant="titleSm" weight="extraBold" tone="primary" />
            </View>
          </AppStack>
        </AppCard>

        {/* Payment method */}
        <AppCard>
          <AppStack gap={3}>
            <AppText variant="label" weight="bold" tone="muted">
              PAY WITH
            </AppText>

            {/* Channel selector */}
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
                  {PROVIDERS.map((p) => {
                    const gate = methodGate(p.id);
                    const disabled = !gate.isEnabled;
                    const active = provider === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        accessibilityRole="button"
                        accessibilityLabel={disabled ? `${p.name}, unavailable` : p.name}
                        accessibilityHint={disabled ? "Shows why this payment method is unavailable" : undefined}
                        accessibilityState={{ disabled, selected: active }}
                        onPress={() => {
                          if (disabled) {
                            explainUnavailableMethod(p.name, gate.reason);
                            return;
                          }
                          setProvider(p.id);
                        }}
                        style={[styles.providerTile, active && styles.providerTileOn, disabled && styles.methodTileOff]}
                      >
                        <Image
                          source={p.logo}
                          style={[styles.providerLogo, disabled && styles.methodLogoOff]}
                          resizeMode="contain"
                        />
                        <AppText
                          variant="caption"
                          weight="semiBold"
                          tone={disabled ? "soft" : active ? "primary" : "muted"}
                          numberOfLines={1}
                        >
                          {p.name}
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
                  {BANKS.map((b) => {
                    const gate = methodGate(`BANK_${b.code}`);
                    const disabled = !gate.isEnabled;
                    const active = bankCode === b.code;
                    return (
                      <Pressable
                        key={b.code}
                        accessibilityRole="button"
                        accessibilityLabel={disabled ? `${b.name}, unavailable` : b.name}
                        accessibilityHint={disabled ? "Shows why this payment method is unavailable" : undefined}
                        accessibilityState={{ disabled, selected: active }}
                        onPress={() => {
                          if (disabled) {
                            explainUnavailableMethod(b.name, gate.reason);
                            return;
                          }
                          setBankCode(b.code);
                        }}
                        style={[styles.bankTile, active && styles.bankTileOn, disabled && styles.methodTileOff]}
                      >
                        {b.logo ? (
                          <Image
                            source={b.logo}
                            style={[styles.bankLogo, disabled && styles.methodLogoOff]}
                            resizeMode="contain"
                          />
                        ) : (
                          <View style={[styles.bankBadge, { backgroundColor: b.color }]}>
                            <AppText variant="caption" weight="extraBold" tone="inverse">
                              {b.code}
                            </AppText>
                          </View>
                        )}
                        <View style={styles.flex}>
                          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                            {b.name}
                          </AppText>
                          {!disabled ? (
                            <AppText variant="caption" tone="soft" numberOfLines={1}>
                              {b.tagline}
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
                  onChangeText={(t) => setBankMobile(capTzPhoneInput(t))}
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
                  <View style={styles.cardMastercard}>
                    <View style={[styles.mcDot, styles.mcRed]} />
                    <View style={[styles.mcDot, styles.mcYellow]} />
                  </View>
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
            Payments are processed securely through our payment partner.
          </AppText>
        </View>
      </SafeScreen>

      <BottomActionBar>
        <AppButton
          title={
            status === "timeout" || status === "failed"
              ? "Try again"
              : channel === "CARD"
                ? `Continue to card ${invoice.totalAmount.toLocaleString()} ${currency}`
                : `Pay ${invoice.totalAmount.toLocaleString()} ${currency}`
          }
          icon={
            channel === "BANK" ? (
              <Landmark color={colors.white} size={18} />
            ) : channel === "CARD" ? (
              <CreditCard color={colors.white} size={18} />
            ) : (
              <Smartphone color={colors.white} size={18} />
            )
          }
          onPress={channel === "BANK" ? handleBankPay : channel === "CARD" ? handleCardPay : handlePay}
          disabled={
            channel === "BANK"
              ? !bankReady || !methodGate(`BANK_${bankCode}`).isEnabled
              : channel === "CARD"
                ? !methodGate("CARD").isEnabled
                : !provider || !mnoPhoneState.canSubmit || !methodGate(provider).isEnabled
          }
        />
      </BottomActionBar>
    </View>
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
  flex: { flex: 1, backgroundColor: colors.surface },
  body: { gap: spacing[4], paddingBottom: spacing[6] },
  center: { alignItems: "center", justifyContent: "center", textAlign: "center" },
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
  pendingHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], minWidth: 0 },
  countdownBox: {
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    paddingVertical: spacing[4]
  },
  refRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  summaryHead: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  summaryImage: { width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.brand[50] },
  summaryImageEmpty: { borderWidth: 1, borderColor: colors.border },
  divider: { height: 1, backgroundColor: colors.border },
  priceRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  channelRow: { flexDirection: "row", gap: spacing[2] },
  channelTab: {
    flex: 1,
    minWidth: 0,
    flexDirection: "column",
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
  cardHead: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  cardBrand: { width: 56, height: 34 },
  cardMastercard: { flexDirection: "row", alignItems: "center" },
  mcDot: { width: 22, height: 22, borderRadius: radius.full },
  mcRed: { backgroundColor: "#EB001B" },
  mcYellow: { backgroundColor: "#F79E1B", marginLeft: -8, opacity: 0.9 },
  cardNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2],
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    padding: spacing[3]
  },
  methodPanel: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: "#f3faf9",
    padding: spacing[3]
  },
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
  bankBadge: {
    minWidth: 52,
    height: 38,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing[2]
  },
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
  // Keep disabled methods concise; their admin-provided reason is shown on tap.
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
  unavailablePill: {
    backgroundColor: colors.warningSurface,
    paddingHorizontal: spacing[2],
    paddingVertical: 4,
    borderRadius: 999
  },
  unavailablePillText: { color: colors.warningText },
  errorBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: "#fdecec",
    padding: spacing[3]
  },
  noticeWarn: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: "#fff7ed",
    padding: spacing[3]
  },
  secureRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], minWidth: 0 }
});
