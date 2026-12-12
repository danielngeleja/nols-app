import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CheckCircle2, Clock3, CreditCard, Landmark, MapPin, ShieldCheck, Smartphone } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, ImageSourcePropType, Pressable, StyleSheet, View } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { useAuth } from "../auth";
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
import { apiBaseUrl, ApiError } from "../lib/apiClient";
import { getBankOtpInstruction } from "../lib/bankOtp";
import { classifyCardCheckoutResult } from "../lib/cardCheckout";
import { capTzPhoneInput, normalizeTzPhone } from "../lib/phone";
import {
  fetchGroupBookingById,
  fetchGroupBookingDepositReceiptToken,
  fetchGroupBookingDepositStatus,
  GroupBookingDepositStatusResponse,
  GroupBookingDetail,
  initiateGroupBookingDepositBank,
  initiateGroupBookingDepositCard,
  initiateGroupBookingDepositMno
} from "../groupStays";
import { groupStayStatus } from "../groupStays/expiry";
import { RootStackParamList } from "../navigation/types";
import { capTanzaniaMnoNationalInput, inspectTanzaniaMnoInput, withTanzaniaMnoCountryCode } from "../payments";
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

type Props = NativeStackScreenProps<RootStackParamList, "GroupStayDeposit">;
type Status = "idle" | "pending" | "success" | "timeout" | "failed";
type Channel = "MNO" | "BANK" | "CARD";
type MnoProvider = "Mpesa" | "Tigo" | "Airtel" | "Halopesa" | "Azampesa";

const CARD_RETURN_URL = "nolsaf://group-stay-card-return";
const PAYMENT_WAIT_SECONDS = 4 * 60;
const POLL_MAX_ATTEMPTS = 45;

const PROVIDERS: Array<{ id: MnoProvider; name: string; logo: ImageSourcePropType }> = [
  { id: "Mpesa", name: "M-Pesa", logo: mpesaLogo },
  { id: "Tigo", name: "Mixx by Yas", logo: mixxLogo },
  { id: "Airtel", name: "Airtel Money", logo: airtelLogo },
  { id: "Halopesa", name: "HaloPesa", logo: halopesaLogo },
  { id: "Azampesa", name: "AzamPesa", logo: azampesaLogo }
];

const BANKS: Array<{ code: "CRDB" | "NMB"; name: string; logo: ImageSourcePropType }> = [
  { code: "CRDB", name: "CRDB Bank", logo: crdbLogo },
  { code: "NMB", name: "NMB Bank", logo: nmbLogo }
];

function formatStayDates(checkIn?: string | null, checkOut?: string | null, useDates?: boolean) {
  if (!useDates || !checkIn || !checkOut) return "Dates flexible";
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
  };
  return `${fmt(checkIn)} - ${fmt(checkOut)}`;
}

function formatCountdown(total: number) {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function formatDueCountdown(ms: number): string {
  if (ms <= 0) return "Offer expired";
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `Expires in ${hours}h ${minutes}m`;
  return `Expires in ${minutes}m`;
}

export function GroupStayDepositPaymentScreen({ navigation, route }: Props) {
  useSecureScreen();
  const { token } = useAuth();
  const { id, ref } = route.params;
  // customer/group-stays routes resolve the gs_ reference; /api/group-bookings/:id still needs the id.
  const stayKey = ref || id;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [booking, setBooking] = useState<GroupBookingDetail | null>(null);
  const [deposit, setDeposit] = useState<GroupBookingDepositStatusResponse | null>(null);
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
  const [now, setNow] = useState(() => Date.now());
  const [receiptLoading, setReceiptLoading] = useState(false);
  const mnoPhoneState = inspectTanzaniaMnoInput(withTanzaniaMnoCountryCode(phone), provider);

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
    if (!token) {
      setLoadError("Please sign in to continue.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [detailRes, depositRes] = await Promise.all([fetchGroupBookingById(token, id), fetchGroupBookingDepositStatus(token, stayKey)]);
      setBooking(detailRes.data);
      setDeposit(depositRes);
      if (depositRes.depositPaid) setStatus("success");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load this booking.");
    } finally {
      setLoading(false);
    }
  }, [token, id]);

  useEffect(() => {
    load();
    return () => stopPolling();
  }, [load, stopPolling]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  async function downloadReceipt() {
    if (!token) return;
    setReceiptLoading(true);
    setError(null);
    try {
      const res = await fetchGroupBookingDepositReceiptToken(token, stayKey);
      const url = `${apiBaseUrl()}/api/public/group-stays/receipt?token=${encodeURIComponent(res.token)}`;
      await WebBrowser.openBrowserAsync(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the receipt. Please try again.");
    } finally {
      setReceiptLoading(false);
    }
  }

  const beginPolling = useCallback(() => {
    if (!token) return;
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
          const res = await fetchGroupBookingDepositStatus(token, stayKey);
          setDeposit(res);
          if (res.depositPaid) {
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
  }, [token, id, stopPolling]);

  function handleError(err: unknown) {
    const api = err as ApiError;
    setError(api?.message || "Could not start payment. Please try again.");
    setStatus("failed");
  }

  async function payMobileMoney() {
    if (!token || !canStartPayment()) return;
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
      const res = await initiateGroupBookingDepositMno(token, stayKey, { phoneNumber: phoneForApi, provider });
      setPaymentRef(res.paymentRef || res.transactionId || null);
      beginPolling();
    } catch (err) {
      handleError(err);
    }
  }

  async function payBank() {
    if (!token || !canStartPayment()) return;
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
      const res = await initiateGroupBookingDepositBank(token, stayKey, {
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

  function canStartPayment() {
    const time = Date.now();
    setNow(time);
    return Boolean(deposit && booking && !deposit.depositPaid
      && groupStayStatus({ ...deposit, checkIn: booking.checkIn }, time) === "AWAITING_DEPOSIT");
  }

  async function payCard() {
    if (!token || !canStartPayment()) return;
    setError(null);
    try {
      const res = await initiateGroupBookingDepositCard(token, stayKey);
      if (!res.checkoutUrl) {
        setError("Card payment is not available yet. Use mobile money or bank.");
        return;
      }
      setPaymentRef(res.paymentRef || res.transactionId || null);
      const browserResult = await WebBrowser.openAuthSessionAsync(res.checkoutUrl, CARD_RETURN_URL);
      const checkout = classifyCardCheckoutResult(browserResult);

      let statusCheckFailed = false;
      try {
        const latest = await fetchGroupBookingDepositStatus(token, stayKey);
        setDeposit(latest);
        if (latest.depositPaid) {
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
        <ScreenHeader title="Pay deposit" onBack={() => navigation.goBack()} />
        <View style={styles.centerFill}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeScreen>
    );
  }

  if (loadError || !booking || !deposit) {
    return (
      <SafeScreen scroll={false}>
        <ScreenHeader title="Pay deposit" onBack={() => navigation.goBack()} />
        <View style={styles.centerFill}>
          <StateView title="Could not load payment" message={loadError || "Group stay request not found."} actionLabel="Try again" onAction={load} />
        </View>
      </SafeScreen>
    );
  }

  const currency = deposit.currency || booking.currency || "TZS";
  const depositAmount = Number(deposit.depositAmount || 0);
  const totalAmount = Number(deposit.totalAmount ?? booking.totalAmount ?? 0);
  const remainingAmount = Number(deposit.ownerAmount ?? Math.max(0, totalAmount - depositAmount));
  const commissionPercent = deposit.commissionPercent != null ? Number(deposit.commissionPercent) : null;
  const destination = [booking.toRegion, booking.toDistrict, booking.toWard].filter(Boolean).join(", ");
  const statusUpper = groupStayStatus({ ...deposit, checkIn: booking.checkIn }, now);
  const dueAt = deposit.depositDueAt ? new Date(deposit.depositDueAt).getTime() : null;
  const msUntilDue = dueAt ? dueAt - now : null;
  const isExpired = !deposit.depositPaid && statusUpper === "EXPIRED";
  const alreadyConfirmed = deposit.depositPaid || (statusUpper !== "AWAITING_DEPOSIT" && !isExpired);
  const bankInstruction = getBankOtpInstruction(bankCode);
  const bankReady = Boolean(bankCode && bankAccount.trim() && normalizeTzPhone(bankMobile) && bankOtp.trim());

  if (status !== "success" && status !== "pending" && isExpired) {
    return (
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Pay deposit" onBack={() => navigation.goBack()} />
        <View style={styles.successMark}>
          <Clock3 color={colors.danger} size={42} />
        </View>
        <AppText variant="title" weight="extraBold" style={styles.centerText}>
          This offer has expired
        </AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.centerText}>
          The payment window for this offer has ended. Request a new group stay to get fresh offers.
        </AppText>
        <AppButton title="Back to my group stays" onPress={() => navigation.navigate("MyGroupStays")} />
      </SafeScreen>
    );
  }

  if (status !== "success" && status !== "pending" && alreadyConfirmed) {
    return (
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Pay deposit" onBack={() => navigation.goBack()} />
        <View style={styles.successMark}>
          <CheckCircle2 color={colors.success} size={42} />
        </View>
        <AppText variant="title" weight="extraBold" style={styles.centerText}>
          {deposit.depositPaid ? "Deposit already paid" : "No deposit due"}
        </AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.centerText}>
          {deposit.depositPaid
            ? "Your deposit has been received and this group stay is confirmed."
            : "This request does not currently require a deposit payment."}
        </AppText>
        <AppButton title="View group stay" onPress={() => navigation.navigate("GroupStayDetail", { id, ref })} />
      </SafeScreen>
    );
  }

  if (status === "success") {
    return (
      <SafeScreen contentStyle={styles.body}>
        <View style={styles.successMark}>
          <CheckCircle2 color={colors.success} size={42} />
        </View>
        <AppText variant="title" weight="extraBold" style={styles.centerText}>
          Deposit confirmed
        </AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.centerText}>
          Thanks! Your booking is now confirmed. Our team will be in touch with the next steps.
        </AppText>
        <AppCard>
          <AppStack gap={3}>
            {destination ? (
              <View style={styles.summaryRow}>
                <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                  Destination
                </AppText>
                <AppText variant="bodySmall" weight="bold">
                  {destination}
                </AppText>
              </View>
            ) : null}
            <View style={styles.summaryRow}>
              <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                Deposit paid
              </AppText>
              <AmountText amount={depositAmount} currency={currency} variant="bodySmall" weight="bold" tone="primary" />
            </View>
          </AppStack>
        </AppCard>
        <AppButton title="View My Group Stay" onPress={() => navigation.navigate("GroupStayDetail", { id, ref })} />
        <AppButton title="Download receipt" variant="secondary" loading={receiptLoading} onPress={downloadReceipt} />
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
    <View style={styles.flex}>
      <SafeScreen contentStyle={styles.body}>
        <ScreenHeader title="Pay deposit" subtitle="Pay the deposit below to confirm this booking." onBack={() => navigation.goBack()} />

        {status === "timeout" ? (
          <View style={styles.noticeWarn}>
            <AppText variant="caption" weight="semiBold" tone="warning">
              Payment confirmation took too long. You can try again below.
            </AppText>
          </View>
        ) : null}

        <AppCard>
          <AppStack gap={3}>
            <View style={styles.heroSummary}>
              <View style={styles.summaryIcon}>
                <MapPin color={colors.white} size={20} />
              </View>
              <View style={styles.flex}>
                <AppText variant="titleSm" weight="extraBold" tone="inverse" numberOfLines={2}>
                  {destination || "Group stay request"}
                </AppText>
                <AppText variant="caption" tone="inverse" numberOfLines={1} style={styles.heroSubtitle}>
                  {formatStayDates(booking.checkIn, booking.checkOut, booking.useDates)} · {booking.headcount} {booking.headcount === 1 ? "person" : "people"}
                </AppText>
              </View>
            </View>
            <View style={styles.totalRow}>
              <AppText variant="bodySmall" weight="bold" style={styles.flex}>
                Total cost
              </AppText>
              <AmountText amount={totalAmount} currency={currency} variant="bodySmall" weight="bold" />
            </View>
            <View style={styles.depositRow}>
              <AppText variant="bodySmall" weight="bold" style={styles.flex}>
                Deposit to secure
              </AppText>
              <AmountText amount={depositAmount} currency={currency} variant="titleSm" weight="extraBold" tone="primary" />
            </View>
            <View style={styles.totalRow}>
              <AppText variant="bodySmall" weight="bold" style={styles.flex} tone="muted">
                Stay balance
              </AppText>
              <AmountText amount={remainingAmount} currency={currency} variant="bodySmall" weight="bold" tone="muted" />
            </View>
            {msUntilDue != null ? (
              <View style={styles.dueRow}>
                <Clock3 color={msUntilDue < 3 * 60 * 60 * 1000 ? colors.danger : colors.primary} size={14} />
                <AppText variant="caption" weight="bold" tone={msUntilDue < 3 * 60 * 60 * 1000 ? "danger" : "primary"}>
                  {formatDueCountdown(msUntilDue)}
                </AppText>
              </View>
            ) : null}
          </AppStack>
        </AppCard>

        <AppCard>
          <AppStack gap={3}>
            <AppText variant="label" weight="bold" tone="muted">
              PAY WITH
            </AppText>
            <View style={styles.channelRow}>
              {[
                { key: "MNO" as Channel, label: "Mobile", Icon: Smartphone, color: "#dc2626", bg: "#fff1f2", border: "#fecdd3" },
                { key: "BANK" as Channel, label: "Bank", Icon: Landmark, color: "#15803d", bg: "#f0fdf4", border: "#bbf7d0" },
                { key: "CARD" as Channel, label: "Card", Icon: CreditCard, color: "#6d28d9", bg: "#f5f3ff", border: "#ddd6fe" }
              ].map(({ key, label, Icon, color, bg, border }) => {
                const active = channel === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    onPress={() => {
                      setChannel(key);
                      setError(null);
                    }}
                    style={[styles.channelTab, active ? { backgroundColor: bg, borderColor: color } : { borderColor: colors.border }]}
                  >
                    <View style={[styles.channelIconWrap, { backgroundColor: active ? colors.white : colors.surface, borderColor: active ? color : border }]}>
                      <Icon color={color} size={20} />
                    </View>
                    <AppText variant="caption" weight="bold" style={{ color: active ? color : colors.mutedText }} numberOfLines={1}>
                      {label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>

            {channel === "MNO" ? (
              <>
                <View style={styles.providerGrid}>
                  {PROVIDERS.map((item) => {
                    const active = provider === item.id;
                    return (
                      <Pressable key={item.id} accessibilityRole="button" onPress={() => setProvider(item.id)} style={[styles.providerTile, active && styles.providerTileOn]}>
                        <Image source={item.logo} style={styles.providerLogo} resizeMode="contain" />
                        <AppText variant="caption" weight="semiBold" tone={active ? "primary" : "muted"} numberOfLines={1}>
                          {item.name}
                        </AppText>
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
                <View style={styles.bankList}>
                  {BANKS.map((item) => {
                    const active = bankCode === item.code;
                    return (
                      <Pressable key={item.code} accessibilityRole="button" onPress={() => setBankCode(item.code)} style={[styles.bankTile, active && styles.bankTileOn]}>
                        <Image source={item.logo} style={styles.bankLogo} resizeMode="contain" />
                        <View style={styles.flex}>
                          <AppText variant="bodySmall" weight="bold">
                            {item.name}
                          </AppText>
                          <AppText variant="caption" tone="soft">
                            OTP checkout
                          </AppText>
                        </View>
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
              </>
            ) : (
              <View style={styles.cardPanel}>
                <View style={styles.cardLogos}>
                  <Image source={visaLogo} style={styles.cardLogo} resizeMode="contain" />
                  <Image source={mastercardLogo} style={styles.cardLogo} resizeMode="contain" />
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="bold">
                    Card checkout
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    Opens secure hosted checkout.
                  </AppText>
                </View>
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

        <View style={styles.secureRow}>
          <ShieldCheck color={colors.primary} size={15} />
          <AppText variant="caption" tone="soft" style={styles.flex}>
            Payments are processed securely.
          </AppText>
        </View>
      </SafeScreen>

      <BottomActionBar>
        <AppButton
          title={`Pay ${depositAmount.toLocaleString()} ${currency}`}
          onPress={channel === "BANK" ? payBank : channel === "CARD" ? payCard : payMobileMoney}
          disabled={channel === "BANK" ? !bankReady : channel === "CARD" ? false : !provider || !mnoPhoneState.canSubmit}
          icon={channel === "BANK" ? <Landmark color={colors.white} size={18} /> : channel === "CARD" ? <CreditCard color={colors.white} size={18} /> : <Smartphone color={colors.white} size={18} />}
        />
      </BottomActionBar>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  body: { gap: spacing[4], paddingBottom: spacing[6] },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing[5] },
  centerText: { textAlign: "center" },
  successMark: {
    alignSelf: "center",
    width: 76,
    height: 76,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#e9f7ef",
    marginTop: spacing[4]
  },
  heroSummary: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minWidth: 0,
    borderRadius: radius.lg,
    backgroundColor: colors.primaryDeep,
    padding: spacing[4]
  },
  heroSubtitle: { opacity: 0.78 },
  summaryIcon: {
    width: 46,
    height: 46,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)"
  },
  summaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3], minWidth: 0 },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[3]
  },
  depositRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    padding: spacing[3]
  },
  channelRow: { flexDirection: "row", gap: spacing[2], alignItems: "stretch" },
  channelTab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[2],
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingVertical: spacing[3],
    paddingHorizontal: spacing[1]
  },
  channelIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1
  },
  providerGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  providerTile: {
    width: "48%",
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
  bankList: { gap: spacing[2] },
  bankTile: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  bankTileOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  bankLogo: { width: 52, height: 34 },
  otpGuide: {
    gap: spacing[1],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  cardPanel: {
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
  cardLogos: { flexDirection: "row", gap: spacing[2] },
  cardLogo: { width: 46, height: 30 },
  pendingHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], minWidth: 0 },
  countdownBox: { alignItems: "center", gap: spacing[1], borderRadius: radius.md, backgroundColor: colors.brand[50], paddingVertical: spacing[4] },
  refBox: { gap: spacing[1], borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing[3] },
  dueRow: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  noticeWarn: { borderRadius: radius.md, borderWidth: 1, borderColor: "#fde68a", backgroundColor: "#fff8e6", padding: spacing[3] },
  errorBox: { borderRadius: radius.md, borderWidth: 1, borderColor: "#fecaca", backgroundColor: "#fef2f2", padding: spacing[3] },
  secureRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], minWidth: 0, paddingHorizontal: spacing[1] }
});
