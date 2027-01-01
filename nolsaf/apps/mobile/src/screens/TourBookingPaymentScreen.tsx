import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, Mountain } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import * as WebBrowser from "expo-web-browser";

import type { MnoProvider } from "../bookings";
import { AppButton, LoadProblem, PageLoading, SafeScreen, ScreenHeader } from "../components";
import { PayForm } from "../components/pay/PayForm";
import { PayBar, PayPage } from "../components/pay/PayPage";
import { PayEnd, PayWaiting } from "../components/pay/PayStates";
import { payDay, payMoney } from "../components/pay/payWords";
import { TripStrip } from "../components/TripStrip";
import { usePayFields } from "../components/pay/usePayFields";
import { PAYMENT_WAIT_SECONDS, type PayStatus } from "../components/pay/ways";
import { ApiError } from "../lib/apiClient";
import { classifyCardCheckoutResult } from "../lib/cardCheckout";
import { normalizeTzPhone } from "../lib/phone";
import { useSecureScreen } from "../lib/secureScreen";
import { RootStackParamList } from "../navigation/types";
import { inspectTanzaniaMnoInput, withTanzaniaMnoCountryCode } from "../payments";
import { colors } from "../theme";
import { fetchTourPaymentStatus, initiateTourBankPayment, initiateTourCardPayment, initiateTourMnoPayment, tidyTourTitle, TourPaymentBooking } from "../tours";
import { tripScene } from "../tours/tripScene";

type Props = NativeStackScreenProps<RootStackParamList, "TourBookingPayment">;
type TourMnoProviderCode = "MPESA" | "Mixx" | "Airtel" | "Halopesa" | "Azampesa";

const CARD_RETURN_URL = "nolsaf://tour-card-return";
const POLL_MAX_ATTEMPTS = 45;
const TOUR_PROVIDER_CODES: Record<MnoProvider, TourMnoProviderCode> = { Mpesa: "MPESA", Tigo: "Mixx", Airtel: "Airtel", Halopesa: "Halopesa", Azampesa: "Azampesa" };

export function TourBookingPaymentScreen({ navigation, route }: Props) {
  useSecureScreen();
  const { bookingId, accessToken } = route.params;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [booking, setBooking] = useState<TourPaymentBooking | null>(null);
  const fields = usePayFields();
  const { channel, provider, phone, bankCode, bankAccount, bankMobile, bankOtp } = fields;
  const [status, setStatus] = useState<PayStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [paymentRef, setPaymentRef] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(PAYMENT_WAIT_SECONDS);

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
    return <SafeScreen scroll={false}><View style={styles.center}><PageLoading label="Loading your payment" /></View></SafeScreen>;
  }
  if (loadError || !booking) {
    return <SafeScreen scroll={false}><ScreenHeader title="Payment" onBack={() => navigation.goBack()} /><View style={styles.center}><LoadProblem what="Your payment" message={loadError || "Tour booking not found."} onRetry={load} /></View></SafeScreen>;
  }

  const money = (amount: number) => payMoney(amount, booking.currency || "TZS");
  const people = Number(booking.travelerCount || 1), unit = Number(booking.unitPrice || 0), total = money(Number(booking.grossAmount || 0));
  const party = `${people} ${people === 1 ? "traveller" : "travellers"}`;
  const bill = {
    title: tidyTourTitle(booking.title || "Tour package"), Blank: Mountain, total,
    picture: <TripStrip scene={tripScene(booking)} at={status === "success" ? 1 : status === "pending" ? 0.85 : 0.7} />,
    about: [booking.operatorSnapshot?.companyName || "Tour operator", payDay(booking.startDate) ? `from ${payDay(booking.startDate)}` : "", party].filter(Boolean).join(" · "),
    // Tax is always shown, even when there is none.
    lines: [...(unit ? [{ label: `${money(unit)} × ${party}`, amount: money(unit * people) }] : []), { label: "Tax", amount: money(0) }],
    foot: "NoLSAF holds your payment until the trip starts."
  };

  if (status === "success") {
    return (
      <PayPage status={status} bill={bill}>
        <PayEnd title="You are booked" text={booking.bookingCode ? "Your tour is paid and confirmed." : "Your booking code will appear shortly."} code={booking.bookingCode} codeNote="Keep this code for your trip">
          <AppButton title="Open My Tours" icon={<ArrowRight color={colors.white} size={18} />} onPress={() => navigation.navigate("MyTours")} />
          <AppButton title="Browse more tours" variant="secondary" onPress={() => navigation.navigate("TourPackages")} />
        </PayEnd>
      </PayPage>
    );
  }
  if (status === "pending") {
    return <PayPage status={status} onBack={() => navigation.goBack()} bill={bill}><PayWaiting fields={fields} seconds={remaining} reference={paymentRef} /></PayPage>;
  }
  return (
    <PayPage status={status} onBack={() => navigation.goBack()} bill={bill}
      bar={<PayBar fields={fields} status={status} error={error} total={total} onLook={() => navigation.navigate("MyTours")} onPay={channel === "BANK" ? payBank : channel === "CARD" ? payCard : payMobileMoney} />}>
      <PayForm fields={fields} onTouch={() => setError(null)} />
    </PayPage>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center" }
});
