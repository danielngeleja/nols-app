import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, Hourglass, ReceiptText, UsersRound } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { useAuth } from "../auth";
import { AppButton, AppText, LoadProblem, PageLoading, SafeScreen, ScreenHeader } from "../components";
import { PayForm } from "../components/pay/PayForm";
import { PayBar, PayPage } from "../components/pay/PayPage";
import { PayEnd, PayWaiting } from "../components/pay/PayStates";
import { payDays, payMoney, timeLeft } from "../components/pay/payWords";
import { usePayFields } from "../components/pay/usePayFields";
import { PAYMENT_WAIT_SECONDS, type PayStatus } from "../components/pay/ways";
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
import { apiBaseUrl, ApiError } from "../lib/apiClient";
import { classifyCardCheckoutResult } from "../lib/cardCheckout";
import { normalizeTzPhone } from "../lib/phone";
import { useSecureScreen } from "../lib/secureScreen";
import { RootStackParamList } from "../navigation/types";
import { inspectTanzaniaMnoInput, withTanzaniaMnoCountryCode } from "../payments";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "GroupStayDeposit">;

const CARD_RETURN_URL = "nolsaf://group-stay-card-return";
const POLL_MAX_ATTEMPTS = 45;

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
  const fields = usePayFields();
  const { channel, provider, phone, bankCode, bankAccount, bankMobile, bankOtp } = fields;
  const [status, setStatus] = useState<PayStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [paymentRef, setPaymentRef] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(PAYMENT_WAIT_SECONDS);
  const [now, setNow] = useState(() => Date.now());
  const [receiptLoading, setReceiptLoading] = useState(false);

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
    return <SafeScreen scroll={false}><View style={styles.center}><PageLoading label="Loading your deposit" /></View></SafeScreen>;
  }
  if (loadError || !booking || !deposit) {
    return <SafeScreen scroll={false}><ScreenHeader title="Pay deposit" onBack={() => navigation.goBack()} /><View style={styles.center}><LoadProblem what="Your payment" message={loadError || "Group stay request not found."} onRetry={load} /></View></SafeScreen>;
  }

  const money = (amount: number) => payMoney(amount, deposit.currency || booking.currency || "TZS");
  const depositAmount = Number(deposit.depositAmount || 0), all = Number(deposit.totalAmount ?? booking.totalAmount ?? 0);
  const rest = Number(deposit.ownerAmount ?? Math.max(0, all - depositAmount)), total = money(depositAmount);
  const stage = groupStayStatus({ ...deposit, checkIn: booking.checkIn }, now);
  const left = deposit.depositDueAt ? new Date(deposit.depositDueAt).getTime() - now : null, soon = left != null && left < 3 * 3_600_000;
  const bill = {
    title: [booking.toRegion, booking.toDistrict, booking.toWard].filter(Boolean).join(", ") || "Group stay", Blank: UsersRound, total, totalLabel: "Deposit to pay", small: `of ${money(all)} in all`,
    about: `${(booking.useDates && payDays(booking.checkIn, booking.checkOut)) || "Dates flexible"} · ${booking.headcount} ${booking.headcount === 1 ? "person" : "people"}`,
    lines: [{ label: "Whole stay", amount: money(all) }, { label: "Deposit now", amount: total }, { label: "Left to pay for the stay", amount: money(rest) }]
  };
  const open = () => navigation.navigate("GroupStayDetail", { id, ref });

  if (status === "success") {
    return (
      <PayPage status={status} bill={bill}>
        <PayEnd title="You are booked" text="Your deposit arrived and the group stay is confirmed. Our team will tell you the next steps.">
          {error ? <AppText accessibilityRole="alert" variant="label" tone="danger">{error}</AppText> : null}
          <AppButton title="Open my group stay" icon={<ArrowRight color={colors.white} size={18} />} onPress={open} />
          <AppButton title="Download receipt" variant="secondary" icon={<ReceiptText color={colors.primary} size={18} />} loading={receiptLoading} onPress={downloadReceipt} />
        </PayEnd>
      </PayPage>
    );
  }
  if (status === "pending") {
    return <PayPage status={status} onBack={() => navigation.goBack()} bill={bill}><PayWaiting fields={fields} seconds={remaining} reference={paymentRef} /></PayPage>;
  }
  if (stage !== "AWAITING_DEPOSIT" || deposit.depositPaid) {
    const over = !deposit.depositPaid && stage === "EXPIRED";
    return (
      <PayPage status={deposit.depositPaid ? "success" : "idle"} onBack={() => navigation.goBack()} bill={bill}>
        {over ? (
          <PayEnd late Icon={Hourglass} title="This offer has ended" text="The time to pay the deposit is over. Ask for a new group stay to get fresh offers."><AppButton title="Back to my group stays" onPress={() => navigation.navigate("MyGroupStays")} /></PayEnd>
        ) : (
          <PayEnd title={deposit.depositPaid ? "Deposit already paid" : "No deposit to pay"} text={deposit.depositPaid ? "Your deposit arrived and this group stay is confirmed." : "This request does not need a deposit now."}><AppButton title="Open my group stay" onPress={open} /></PayEnd>
        )}
      </PayPage>
    );
  }
  return (
    <PayPage status={status} onBack={() => navigation.goBack()} bill={bill}
      over={left != null ? <View style={[styles.due, soon && styles.soon]}><Hourglass color={soon ? "#8a4526" : colors.primary} size={18} /><AppText variant="bodySmall" weight="bold" style={{ color: soon ? "#8a4526" : colors.primary }}>{timeLeft(left)} left to pay</AppText></View> : null}
      bar={<PayBar fields={fields} status={status} error={error} total={total} onLook={open} onPay={channel === "BANK" ? payBank : channel === "CARD" ? payCard : payMobileMoney} />}>
      <PayForm fields={fields} onTouch={() => setError(null)} />
    </PayPage>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center" },
  due: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  soon: { backgroundColor: "#fff6e9" }
});
