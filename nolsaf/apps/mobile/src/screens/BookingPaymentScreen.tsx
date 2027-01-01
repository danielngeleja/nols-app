import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, House, ReceiptText, Ticket } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { useAuth } from "../auth";
import { fetchInvoice, initiateBankPayment, initiateCardPayment, initiateMnoPayment, type InvoiceData } from "../bookings";
import { AppButton, AppText, LoadProblem, PageLoading, RideAfterPaying, SafeScreen, ScreenHeader, StayReceiptSheet } from "../components";
import { EntryHold } from "../components/event/EntryHold";
import { PayForm } from "../components/pay/PayForm";
import { PayBar, PayPage, type BillLine } from "../components/pay/PayPage";
import { PayEnd, PayWaiting } from "../components/pay/PayStates";
import { payDays, payMoney } from "../components/pay/payWords";
import { usePayFields } from "../components/pay/usePayFields";
import { PAYMENT_WAIT_SECONDS, type PayStatus } from "../components/pay/ways";
import { entryWord } from "../events/eventEntry";
import { orderIn } from "../events/tickets";
import { ApiError } from "../lib/apiClient";
import { classifyCardCheckoutResult } from "../lib/cardCheckout";
import { normalizeTzPhone } from "../lib/phone";
import { useSecureScreen } from "../lib/secureScreen";
import { RootStackParamList } from "../navigation/types";
import { inspectTanzaniaMnoInput, withTanzaniaMnoCountryCode } from "../payments";
import { colors, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "BookingPayment">;

const CARD_RETURN_URL = "nolsaf://card-return";
const POLL_MAX_ATTEMPTS = 45;

export function BookingPaymentScreen({ navigation, route }: Props) {
  useSecureScreen();
  const { token } = useAuth();
  const { invoiceId, accessToken } = route.params;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);

  const fields = usePayFields();
  const { channel, provider, phone, bankCode, bankAccount, bankMobile, bankOtp } = fields;
  const [status, setStatus] = useState<PayStatus>("idle");
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentRef, setPaymentRef] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(PAYMENT_WAIT_SECONDS);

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
    return <SafeScreen scroll={false}><View style={styles.center}><PageLoading label="Loading your payment" /></View></SafeScreen>;
  }
  if (loadError || !invoice) {
    return <SafeScreen scroll={false}><ScreenHeader title="Payment" onBack={() => navigation.goBack()} /><View style={styles.center}><LoadProblem what="Your payment" message={loadError || "Invoice not found."} onRetry={load} /></View></SafeScreen>;
  }

  const { booking, property, event, priceBreakdown: cost } = invoice;
  const money = (amount: number) => payMoney(amount, invoice.currency || "TZS");
  const order = orderIn(event?.tickets), code = booking.bookingCode, total = money(invoice.totalAmount), full = event?.state === "FULL";
  const lines: BillLine[] = cost ? [
    { label: "The stay", amount: money(cost.accommodationSubtotal) },
    ...(cost.transportFare > 0 ? [{ label: "Transport", amount: money(cost.transportFare) }] : []),
    ...(event?.amount ? [{ label: `${entryWord(event.entries)}, ${event.title}`, amount: money(event.amount) }] : []),
    // Tax is always shown, even when there is none.
    { label: `Tax${cost.taxPercent ? ` (${cost.taxPercent}%)` : ""}`, amount: money(cost.taxAmount) },
    ...(cost.discount > 0 ? [{ label: "Discount", amount: money(cost.discount), less: true }] : [])
  ] : [{ label: "The stay", amount: total }];
  const bill = {
    title: property.title, photo: property.primaryImage, Blank: House, total, lines,
    about: [`${booking.nights} ${booking.nights === 1 ? "night" : "nights"}`, payDays(booking.checkIn, booking.checkOut), booking.roomCode].filter(Boolean).join(" · ")
  };
  const home = () => navigation.navigate("MyBookings", undefined, { pop: true });

  if (status === "success") {
    return (
      <PayPage status={status} bill={bill}>
        <PayEnd title="You are booked" text={code ? `Your stay at ${property.title} is confirmed.` : "Your booking code will be in My Bookings shortly."} code={code} codeNote="Show this code at check-in">
          {event?.entries ? (
            <View style={styles.entries}>
              <View style={styles.badge}><Ticket color={full ? "#8a4526" : colors.primary} size={20} /></View>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold">{full ? "Your entry money is coming back" : `${entryWord(event.entries)} for ${event.title}`}</AppText>
                <AppText variant="label" tone="muted">{full ? "The last entries had gone when your payment arrived. Your stay is confirmed." : "One ticket for each runner."}</AppText>
              </View>
            </View>
          ) : null}
          {order && event && !full ? <AppButton title="Open tickets" variant="secondary" icon={<Ticket color={colors.primary} size={18} />} onPress={() => navigation.navigate("EventTickets", { order })} /> : null}
          {booking.includeTransport !== false && token ? <RideAfterPaying token={token} stay={{ propertyId: property.id, checkIn: booking.checkIn, checkOut: booking.checkOut }} onOpen={(ride) => navigation.navigate("RideDetail", ride)} /> : null}
          <AppButton title="Go to My Bookings" icon={<ArrowRight color={colors.white} size={18} />} onPress={home} />
          {code && token ? <AppButton title="Download receipt" variant="secondary" icon={<ReceiptText color={colors.primary} size={18} />} onPress={() => setReceiptOpen(true)} /> : null}
          <AppButton title="Back to home" variant="ghost" onPress={() => navigation.navigate("Onboarding", undefined, { pop: true })} />
        </PayEnd>
        {receiptOpen && code && token ? (
          <StayReceiptSheet visible token={token} bookingKey={booking.id} bookingCode={code} propertyTitle={property.title} checkIn={booking.checkIn} checkOut={booking.checkOut}
            amountLabel={`${Number(invoice.totalAmount).toLocaleString()} ${invoice.currency || "TZS"}`} onClose={() => setReceiptOpen(false)} />
        ) : null}
      </PayPage>
    );
  }
  if (status === "pending") {
    return <PayPage status={status} onBack={() => navigation.goBack()} bill={bill}><PayWaiting fields={fields} seconds={remaining} reference={paymentRef} /></PayPage>;
  }
  return (
    <PayPage status={status} onBack={() => navigation.goBack()} bill={bill} over={event ? <EntryHold event={event} /> : null}
      bar={<PayBar fields={fields} status={status} error={error} total={total} onLook={home} onPay={channel === "BANK" ? handleBankPay : channel === "CARD" ? handleCardPay : handlePay} />}>
      <PayForm fields={fields} onTouch={() => setError(null)} />
    </PayPage>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { flex: 1, justifyContent: "center" },
  entries: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] }
});
