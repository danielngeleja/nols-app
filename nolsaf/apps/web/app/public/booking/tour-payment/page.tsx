"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { BedDouble, Compass } from "lucide-react";
import AccountStep from "@/components/booking/AccountStep";
import TicketLoader from "@/components/booking/TicketLoader";
import PayForm, { PayWaiting } from "@/components/booking/pay/PayForm";
import PayTicket, { PayPage } from "@/components/booking/pay/PayTicket";
import { Extra, Paid } from "@/components/booking/pay/States";
import { cleanPhone, isFullPhone, numberFits, PHONE_RULE, type Channel, type PaymentStatus } from "@/components/booking/pay/methods";
import { usePayFields } from "@/components/booking/pay/usePayFields";
import { usePaySteps } from "@/components/booking/pay/usePaySteps";
import { useRefusal } from "@/components/booking/pay/useRefusal";
import PageProblem from "@/components/ui/PageProblem";
import { fetchAccountSession } from "@/lib/accountSession";
import { forgetBookingDetails } from "@/lib/bookingDetails";
import { eventMoney } from "@/lib/eventStays";
import TourBill, { type TourToPay } from "./TourBill";

// ── Constants ─────────────────────────────────────────────────────────────────
const PAYMENT_WAIT_SECONDS = 4 * 60;
const PAYMENT_POLL_MAX_ATTEMPTS = 45;
const PAYMENT_POLL_FAST_DELAY_MS = 3000;
const PAYMENT_POLL_SLOW_DELAY_MS = 10000;
const PAYMENT_RETRY_LIMIT = 3;
const PAYMENT_RETRY_WINDOW_SECONDS = 5 * 60;
const CARD_VERIFICATION_FAILED_MESSAGE =
  "Card verification failed. No payment was taken. Please try again or choose another payment method.";

function isPaymentCooldownMessage(msg: string | null): boolean {
  return !!msg && msg.toLowerCase().includes("wait");
}

function paymentApiMessage(payload: any, fallback: string): string {
  if (payload?.error === "payment_access_expired") {
    return "This draft payment link has expired. Please create a new booking to continue.";
  }
  return payload?.message || payload?.error || fallback;
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function TourPaymentPage() {
  const searchParams = useSearchParams();

  const tourBookingId = Number(searchParams?.get("tourBookingId") || 0);
  const accessToken   = searchParams?.get("accessToken") || "";

  const [booking, setBooking]   = useState<TourToPay | null>(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState<string | null>(null);

  // A price in another currency is paid by card only.
  const fields = usePayFields(Boolean(booking && (booking.currency || "TZS") !== "TZS"));
  const { isOpen, setChannel: setPaymentChannel, wallet, phone: phoneNumber } = fields;

  const [submitting, setSubmitting]                         = useState(false);
  const [paymentStatus, setPaymentStatus]                   = useState<PaymentStatus>("idle");
  const refusal = useRefusal();
  const [paymentRef, setPaymentRef]                        = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds]             = useState(PAYMENT_WAIT_SECONDS);
  const [paymentCooldownSeconds, setPaymentCooldownSeconds] = useState(0);
  const [retryCount, setRetryCount]                         = useState(0);
  const [retryWindowStart, setRetryWindowStart]             = useState<number | null>(null);

  const pollingIntervalRef   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Load booking ──────────────────────────────────────────────────────────
  const fetchBooking = useCallback(
    async (id: number, token: string) => {
      try {
        const url = new URL(`/api/public/tour-bookings/${id}/payment-status`, window.location.origin);
        url.searchParams.set("accessToken", token);
        const res  = await fetch(url.toString());
        const data = await res.json();
        if (!res.ok) throw new Error(paymentApiMessage(data, "Failed to load booking"));
        setBooking(data.booking);
        refusal.fresh(data.refusal);
        if (data.booking?.paymentStatus === "PAID") {
          setPaymentStatus("success");
        } else if (data.refusal && new URLSearchParams(window.location.search).get("cardReturn") === "failed") {
          setError(data.refusal.message);
        }
      } catch (err: any) {
        setError(err?.message || "Failed to load booking information.");
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Initial load + card return detection
  useEffect(() => {
    if (!tourBookingId || !accessToken) {
      setError("Missing booking information.");
      setLoading(false);
      return;
    }

    const cardReturn = searchParams?.get("cardReturn");
    const cardRef    = searchParams?.get("ref");

    if (cardReturn && cardRef) {
      // The address alone never counts as paid: the first poll shows it once the booking says PAID.
      if (cardReturn === "success" || cardReturn === "pending") {
        setPaymentRef(cardRef);
        setSubmitting(true);
        setPaymentStatus("pending");
        setPaymentChannel("CARD");
        startPolling();
      } else if (cardReturn === "failed") {
        setPaymentRef(cardRef);
        setSubmitting(false);
        setPaymentStatus("failed");
        setPaymentChannel("CARD");
        setError(CARD_VERIFICATION_FAILED_MESSAGE);
      }
    }

    fetchBooking(tourBookingId, accessToken);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourBookingId, accessToken]);

  // A tour that belongs to nobody yet: ask for the account before anything is typed, or its voucher could not be opened later.
  const [accountNeeded, setAccountNeeded] = useState(false);
  const unowned = Boolean(booking?.needsAccount) && booking?.paymentStatus !== "PAID";
  useEffect(() => {
    if (!unowned || paymentStatus !== "idle") return;
    let alive = true;
    fetchAccountSession({ cache: "no-store" }).then((session) => { if (alive && session.status === 401) setAccountNeeded(true); }).catch(() => {});
    return () => { alive = false; };
  }, [unowned, paymentStatus]);

  useEffect(() => {
    if (paymentStatus === "success") forgetBookingDetails();
  }, [paymentStatus]);

  // ── Countdown timer ───────────────────────────────────────────────────────
  useEffect(() => {
    if (paymentStatus !== "pending") {
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
      return;
    }
    setRemainingSeconds(PAYMENT_WAIT_SECONDS);
    const startedAt = Date.now();
    countdownIntervalRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      const next = PAYMENT_WAIT_SECONDS - elapsed;
      setRemainingSeconds(Math.max(0, next));
      if (next <= 0) {
        if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
        setPaymentStatus((cur) => (cur === "pending" ? "timeout" : cur));
        setSubmitting(false);
      }
    }, 1000);
    return () => { if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current); };
  }, [paymentStatus]);

  // ── Cooldown timer ────────────────────────────────────────────────────────
  useEffect(() => {
    if (paymentCooldownSeconds <= 0) return;
    const t = setInterval(() => {
      setPaymentCooldownSeconds((c) => {
        if (c <= 1) {
          setError((msg) => (isPaymentCooldownMessage(msg) ? null : msg));
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [paymentCooldownSeconds]);

  // ── Poll booking status ───────────────────────────────────────────────────
  function startPolling() {
    if (pollingIntervalRef.current) { clearTimeout(pollingIntervalRef.current); pollingIntervalRef.current = null; }

    let attempts = 0;

    const pollBooking = async (): Promise<boolean> => {
      const url = new URL(`/api/public/tour-bookings/${tourBookingId}/payment-status`, window.location.origin);
      url.searchParams.set("accessToken", accessToken);
      const res  = await fetch(url.toString(), { cache: "no-store" });
      if (!res.ok) throw new Error("Poll failed");
      const data = await res.json();
      setBooking(data.booking);
      if (data.booking?.paymentStatus === "PAID") {
        if (pollingIntervalRef.current) { clearTimeout(pollingIntervalRef.current); pollingIntervalRef.current = null; }
        setPaymentStatus("success");
        setSubmitting(false);
        return true;
      }
      // They cancelled, or had too little: say so now, not when the time is up.
      const refused = refusal.fresh(data.refusal);
      if (refused) {
        setError(refused.message);
        setPaymentStatus("failed");
        setSubmitting(false);
        return true;
      }
      return false;
    };

    const scheduleNext = () => {
      if (attempts >= PAYMENT_POLL_MAX_ATTEMPTS) return;
      const delay = attempts < 20 ? PAYMENT_POLL_FAST_DELAY_MS : PAYMENT_POLL_SLOW_DELAY_MS;
      pollingIntervalRef.current = setTimeout(runPoll, delay);
    };

    const runPoll = async () => {
      attempts++;
      try {
        const done = await pollBooking();
        if (!done) scheduleNext();
      } catch {
        scheduleNext();
      }
    };

    void pollBooking().catch(() => {});
    scheduleNext();
  }

  // ── Cleanup ───────────────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (pollingIntervalRef.current)   clearTimeout(pollingIntervalRef.current);
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    };
  }, []);

  function chooseChannel(channel: Channel) {
    setPaymentChannel(channel);
    setError(null);
    // What failed belonged to the other way of paying.
    if (paymentStatus === "failed") setPaymentStatus("idle");
  }

  // ── MNO payment ───────────────────────────────────────────────────────────
  async function handleMnoPayment() {
    if (paymentCooldownSeconds > 0) return;
    if (!wallet || !phoneNumber.trim() || !booking) {
      setError("Please select a payment method and enter your phone number.");
      return;
    }
    if (!isOpen(wallet.id)) {
      setError(fields.whyShut(wallet.id));
      return;
    }
    if (!isFullPhone(phoneNumber)) {
      setError("Please enter a valid Tanzanian phone number.");
      return;
    }
    if (!fields.moved && numberFits(wallet, phoneNumber) !== "OK") {
      setError(`This number does not belong to ${wallet.name}.`);
      return;
    }

    const now = Date.now();
    if (retryWindowStart && now - retryWindowStart < PAYMENT_RETRY_WINDOW_SECONDS * 1000) {
      if (retryCount >= PAYMENT_RETRY_LIMIT) {
        const waitSec = Math.ceil((PAYMENT_RETRY_WINDOW_SECONDS * 1000 - (now - retryWindowStart)) / 1000);
        setError(null);
        setPaymentCooldownSeconds(waitSec);
        return;
      }
    } else {
      setRetryWindowStart(now);
      setRetryCount(0);
    }

    setError(null);
    setSubmitting(true);
    setPaymentStatus("idle");

    try {
      const res = await fetch(`/api/public/tour-bookings/${tourBookingId}/initiate-payment`, {
        method:      "POST",
        credentials: "include",
        headers:     { "Content-Type": "application/json" },
        body:        JSON.stringify({ phoneNumber: cleanPhone(phoneNumber), provider: wallet.id, accessToken }),
      });

      const result = await res.json();

      if (!res.ok) {
        const retryAfterHeader = Number(res.headers.get("Retry-After") || 0);
        const retryAfterSec    = Number(result.retryAfterSeconds || retryAfterHeader || 0);
        if (res.status === 429 && retryAfterSec > 0) {
          setPaymentCooldownSeconds(retryAfterSec);
          setError(null);
          setSubmitting(false);
          setPaymentStatus("failed");
          return;
        }
        refusal.note(result);
        throw new Error(paymentApiMessage(result, "Payment initiation failed."));
      }

      // MNO is a USSD push to the phone — the handset is the payment surface.
      // We deliberately ignore any checkoutUrl the API might return; redirecting
      // here would yank the user off the "check your phone" prompt and break the
      // push flow. The status poll + webhook are the source of truth.
      setRetryCount((c) => c + 1);
      const ref = result.paymentRef || result.transactionId;
      setPaymentRef(ref || null);
      setPaymentStatus("pending");
      startPolling();
    } catch (err: any) {
      setError(err?.message || "Payment failed. Please try again.");
      setSubmitting(false);
      setPaymentStatus("failed");
    }
  }

  // ── Bank payment ──────────────────────────────────────────────────────────
  async function handleBankPayment() {
    if (paymentCooldownSeconds > 0) return;
    const { bankCode: selectedBankCode, bank: { account: bankAccountNumber, phone: bankMobileNumber, otp: bankOtp } } = fields;
    if (!booking || !selectedBankCode) {
      setError("Please select a bank.");
      return;
    }
    const cleanedBankMobile = cleanPhone(bankMobileNumber);
    if (!bankAccountNumber.trim()) {
      setError("Please enter the bank account number selected while generating the OTP.");
      return;
    }
    if (!PHONE_RULE.test(cleanedBankMobile)) {
      setError("Please enter the mobile number registered with your bank account.");
      return;
    }
    if (!bankOtp.trim()) {
      setError("Please enter the OTP generated from your bank menu.");
      return;
    }

    setError(null);
    setSubmitting(true);
    setPaymentStatus("idle");

    try {
      const res = await fetch(`/api/public/tour-bookings/${tourBookingId}/initiate-bank-payment`, {
        method:      "POST",
        credentials: "include",
        headers:     { "Content-Type": "application/json" },
        body:        JSON.stringify({
          bankCode:      selectedBankCode,
          accountNumber: bankAccountNumber.trim(),
          merchantMobileNumber: cleanedBankMobile,
          otp:           bankOtp.trim(),
          accessToken,
        }),
      });

      const result = await res.json();

      if (!res.ok) {
        const retryAfterHeader = Number(res.headers.get("Retry-After") || 0);
        const retryAfterSec    = Number(result.retryAfterSeconds || retryAfterHeader || 0);
        if (res.status === 429 && retryAfterSec > 0) {
          setPaymentCooldownSeconds(retryAfterSec);
          setError(null);
          setSubmitting(false);
          setPaymentStatus("failed");
          return;
        }
        refusal.note(result);
        throw new Error(paymentApiMessage(result, "Bank payment initiation failed."));
      }

      const ref = result.paymentRef || result.transactionId;
      setPaymentRef(ref || null);
      setPaymentStatus("pending");
      startPolling();
    } catch (err: any) {
      setError(err?.message || "Bank payment failed. Please try again.");
      setSubmitting(false);
      setPaymentStatus("failed");
    }
  }

  // ── Card payment ──────
  async function handleCardPayment() {
    if (!booking) return;

    setError(null);
    setSubmitting(true);
    setPaymentStatus("idle");

    try {
      const res = await fetch(`/api/public/tour-bookings/${tourBookingId}/initiate-card-payment`, {
        method:      "POST",
        credentials: "include",
        headers:     { "Content-Type": "application/json" },
        body:        JSON.stringify({ accessToken }),
      });

      const result = await res.json();

      if (!res.ok) {
        refusal.note(result);
        throw new Error(paymentApiMessage(result, "Card payment initiation failed."));
      }

      if (result.checkoutUrl) {
        // Browser navigates to hosted checkout; callback returns with ?cardReturn=
        window.location.href = result.checkoutUrl;
        return; // keep submitting=true — page is navigating away
      }

      throw new Error("The card page did not open, and nothing was taken. Try again, or pay another way.");
    } catch (err: any) {
      setError(err?.message || "Card payment failed. Please try again.");
      setSubmitting(false);
      setPaymentStatus("failed");
    }
  }

  usePaySteps(paymentStatus, { why: refusal.why, refused: searchParams?.get("cardReturn") === "failed", excused: accountNeeded || paymentCooldownSeconds > 0 });

  if (loading) return <TicketLoader kind="tour" />;
  if (!booking) {
    return <PayPage><div className="public-container"><PageProblem what="tour to pay" note={error} back={{ href: "/public/tour-packages", label: "See tours" }} /></div></PayPage>;
  }

  const paid = paymentStatus === "success" || booking.paymentStatus === "PAID", operator = booking.operatorSnapshot?.companyName;
  // A failure that is only a wait, or a missing account, is said there and not as a failure.
  const status: PaymentStatus = paid ? "success" : paymentStatus === "failed" && (accountNeeded || paymentCooldownSeconds > 0) ? "idle" : paymentStatus;
  const guestPhone = booking.guestPhone && isFullPhone(booking.guestPhone) ? booking.guestPhone : null;

  return (
    <PayPage>
      <PayTicket first={{ label: "Your tour", Icon: Compass }} status={status} bill={<TourBill booking={booking} paid={paid} />}>
        {paid ? (
          <Paid text={`Your payment arrived${operator ? ` and ${operator} is expecting you` : ""}. Your voucher and day-by-day plan are in your account.`} code={booking.bookingCode} codeNote="Your booking code"
            main={{ href: `/account/tour-packages/${encodeURIComponent(String(tourBookingId))}`, label: "My voucher" }} other={{ href: "/account/tour-packages", label: "All my tours" }}>
            <Extra Icon={BedDouble} title="Need a place to stay?" text={booking.destination ? `Verified stays near ${booking.destination}.` : "Verified stays for before or after your tour."} link={{ href: booking.destination ? `/public/properties?q=${encodeURIComponent(booking.destination)}` : "/public/properties", label: "See stays" }} />
          </Paid>
        ) : paymentStatus === "pending" ? (
          <PayWaiting fields={fields} seconds={remainingSeconds} all={PAYMENT_WAIT_SECONDS} reference={paymentRef} fallback={guestPhone} />
        ) : (
          <PayForm fields={fields} status={status} error={paymentCooldownSeconds > 0 ? null : error} blocked={accountNeeded} busy={submitting} wait={paymentCooldownSeconds} amount={eventMoney(booking.grossAmount, booking.currency || "TZS")} suggested={guestPhone} bookings={{ href: "/account/tour-packages", label: "My tours" }}
            onChannel={chooseChannel} onPhone={(phone) => { fields.typePhone(phone); setError(null); }} onPay={{ MNO: handleMnoPayment, BANK: handleBankPayment, CARD: handleCardPayment }} />
        )}
      </PayTicket>
      {accountNeeded ? <AccountStep next={`/public/booking/tour-payment?${searchParams?.toString() ?? ""}`} name={booking.title ?? ""} /> : null}
    </PayPage>
  );
}
