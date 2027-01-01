"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BedDouble, Ticket } from "lucide-react";
import AccountStep from "@/components/booking/AccountStep";
import EntryHold from "@/components/booking/EntryHold";
import TicketLoader from "@/components/booking/TicketLoader";
import PayForm, { PayWaiting } from "@/components/booking/pay/PayForm";
import PayTicket, { PayPage } from "@/components/booking/pay/PayTicket";
import { Extra, Paid } from "@/components/booking/pay/States";
import { cleanPhone, formatCountdown, isFullPhone, PHONE_RULE, type Channel, type PaymentStatus } from "@/components/booking/pay/methods";
import css from "@/components/booking/pay/pay.module.css";
import { usePayFields } from "@/components/booking/pay/usePayFields";
import { usePaySteps } from "@/components/booking/pay/usePaySteps";
import { useRefusal } from "@/components/booking/pay/useRefusal";
import PageProblem from "@/components/ui/PageProblem";
import { fetchAccountSession } from "@/lib/accountSession";
import { forgetBookingDetails } from "@/lib/bookingDetails";
import { entryWord } from "@/lib/eventEntry";
import { eventMoney } from "@/lib/eventStays";
import StayBill, { type InvoiceData } from "./StayBill";

const PAYMENT_WAIT_SECONDS = 4 * 60;
const PAYMENT_RETRY_WINDOW_SECONDS = 5 * 60;
const PAYMENT_RETRY_LIMIT = 3;
const PAYMENT_POLL_MAX_ATTEMPTS = 45;
const PAYMENT_POLL_FAST_DELAY_MS = 3000;
const PAYMENT_POLL_SLOW_DELAY_MS = 10000;
const CARD_VERIFICATION_FAILED_MESSAGE =
  "Card verification failed. No payment was taken. Please try again or choose another payment method.";

function toDisplayMessage(value: unknown, fallback: string) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || fallback;
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.message === "string" && record.message.trim()) return record.message.trim();
    if (typeof record.error === "string" && record.error.trim()) return record.error.trim();
  }

  return fallback;
}

function formatPaymentError(message?: unknown, retryAfterSeconds?: number) {
  const plainMessage = toDisplayMessage(message, "Failed to initiate payment. Please try again.");
  const normalized = plainMessage.trim().toLowerCase();
  if (normalized === "rate_limited" || normalized?.includes("too many payment requests")) {
    if (retryAfterSeconds && retryAfterSeconds > 0) {
      return `Too many payment requests. Try again in ${formatCountdown(retryAfterSeconds)}.`;
    }
    return "Too many payment requests. Please wait before trying again.";
  }

  if (normalized === "unauthorized" || normalized === "forbidden") {
    return "Payment service is not available yet. Please try again later.";
  }

  return plainMessage;
}

function isPaymentCooldownMessage(message: string | null) {
  return message?.toLowerCase().includes("too many payment requests") ?? false;
}

function getPaymentAttemptKey(invoiceId: number, phone: string) {
  return `nolsaf:payment-attempts:${invoiceId}:${phone}`;
}

function registerPaymentAttempt(invoiceId: number, phone: string) {
  if (typeof window === "undefined") return 0;

  const now = Date.now();
  const windowMs = PAYMENT_RETRY_WINDOW_SECONDS * 1000;
  const key = getPaymentAttemptKey(invoiceId, phone);

  try {
    const raw = window.localStorage.getItem(key);
    const current = raw ? JSON.parse(raw) as { startedAt: number; count: number } : null;
    const expired = !current || now - current.startedAt >= windowMs;

    if (expired) {
      window.localStorage.setItem(key, JSON.stringify({ startedAt: now, count: 1 }));
      return 0;
    }

    if (current.count >= PAYMENT_RETRY_LIMIT) {
      return Math.ceil((current.startedAt + windowMs - now) / 1000);
    }

    window.localStorage.setItem(key, JSON.stringify({ ...current, count: current.count + 1 }));
    return 0;
  } catch {
    return 0;
  }
}

export default function PaymentPage() {
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);

  const fields = usePayFields();
  const { isOpen: isProviderEnabled, whyShut: providerDisabledReason, setChannel: setPaymentChannel, wallet: selectedMethod, phone: phoneNumber, bankCode: selectedBankCode } = fields;
  const { account: bankAccountNumber, phone: bankMobileNumber, otp: bankOtp } = fields.bank;

  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("idle");
  const refusal = useRefusal();
  const [authRequired, setAuthRequired] = useState(false);
  const [paymentRef, setPaymentRef] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(PAYMENT_WAIT_SECONDS);
  const [paymentCooldownSeconds, setPaymentCooldownSeconds] = useState(0);

  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const countdownIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const paymentReturnQuery = searchParams?.toString();
  const paymentReturnPath = `/public/booking/payment${paymentReturnQuery ? `?${paymentReturnQuery}` : ""}`;

  const fetchInvoice = useCallback(
    async (invoiceId: number, accessToken: string) => {
      try {
        const url = new URL(`/api/public/invoices/${invoiceId}`, window.location.origin);
        url.searchParams.set("accessToken", accessToken);
        const response = await fetch(url.toString());

        if (!response.ok) {
          throw new Error("Failed to fetch invoice");
        }

        const data = await response.json();

        if (!data || !data.property || !data.property.id) {
          throw new Error("Invoice data is incomplete. Property information is missing.");
        }

        setInvoice(data);
        refusal.fresh(data.refusal);

        if (data.status === "PAID") {
          setPaymentStatus("success");
        } else if (data.refusal && new URLSearchParams(window.location.search).get("cardReturn") === "failed") {
          setError(data.refusal.message);
        }
      } catch (err: any) {
        setError(toDisplayMessage(err, "Failed to load invoice"));
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Initial load + card return detection
  useEffect(() => {
    const invoiceIdParam = searchParams?.get("invoiceId");
    const accessToken    = searchParams?.get("accessToken");
    const cardReturn     = searchParams?.get("cardReturn");
    const cardRef        = searchParams?.get("ref");

    if (!invoiceIdParam) {
      setError("Missing invoice ID");
      setLoading(false);
      return;
    }

    if (!accessToken) {
      setError("Missing invoice access token");
      setLoading(false);
      return;
    }

    const invoiceIdNum = Number(invoiceIdParam);

    // Card return detection — AzamPay redirected back from hosted page
    if (cardReturn && cardRef) {
      // The address alone never counts as paid: the first poll shows it once the invoice says PAID.
      if (cardReturn === "success" || cardReturn === "pending") {
        setPaymentRef(cardRef);
        setSubmitting(true);
        setPaymentStatus("pending");
        setPaymentChannel("CARD");
        startPolling(cardRef, invoiceIdNum);
      } else if (cardReturn === "failed") {
        setPaymentRef(cardRef);
        setSubmitting(false);
        setPaymentStatus("failed");
        setPaymentChannel("CARD");
        setError(CARD_VERIFICATION_FAILED_MESSAGE);
      }
    }

    fetchInvoice(invoiceIdNum, accessToken);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, fetchInvoice]);

  // Paying needs an account. Ask before a wallet number or a bank code is typed, not after.
  const unpaid = Boolean(invoice && invoice.status !== "PAID");
  useEffect(() => {
    if (!unpaid || paymentStatus !== "idle") return;
    let alive = true;
    fetchAccountSession({ cache: "no-store" }).then((session) => { if (alive && session.status === 401) setAuthRequired(true); }).catch(() => {});
    return () => { alive = false; };
  }, [unpaid, paymentStatus]);

  // Paid: the details kept for this booking are not needed any more.
  useEffect(() => {
    if (paymentStatus === "success") forgetBookingDetails();
  }, [paymentStatus]);

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (pollingIntervalRef.current) {
        clearTimeout(pollingIntervalRef.current);
      }
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
      }
    };
  }, []);

  // Countdown timer for pending state
  useEffect(() => {
    if (paymentStatus !== "pending") {
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
      return;
    }

    setRemainingSeconds(PAYMENT_WAIT_SECONDS);
    const startedAt = Date.now();
    countdownIntervalRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      const nextRemaining = PAYMENT_WAIT_SECONDS - elapsed;
      setRemainingSeconds(Math.max(0, nextRemaining));
      if (nextRemaining <= 0) {
        if (countdownIntervalRef.current) {
          clearInterval(countdownIntervalRef.current);
          countdownIntervalRef.current = null;
        }
        setPaymentStatus((current) => (current === "pending" ? "timeout" : current));
        setSubmitting(false);
      }
    }, 1000);

    return () => {
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
      }
    };
  }, [paymentStatus]);

  // Cooldown timer (MNO rate-limit)
  useEffect(() => {
    if (paymentCooldownSeconds <= 0) return;

    const cooldownTimer = setInterval(() => {
      setPaymentCooldownSeconds((current) => {
        if (current <= 1) {
          setError((message) => (isPaymentCooldownMessage(message) ? null : message));
          return 0;
        }
        return current - 1;
      });
    }, 1000);

    return () => clearInterval(cooldownTimer);
  }, [paymentCooldownSeconds]);

  // ── Polling ──────────────────────────────────────────────────────────────────
  function startPolling(ref: string, overrideInvoiceId?: number) {
    if (pollingIntervalRef.current) {
      clearTimeout(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }

    // Allow overrideInvoiceId for card-return scenarios where invoice state hasn't loaded yet
    const invoiceId   = overrideInvoiceId ?? invoice?.id;
    const accessToken = searchParams?.get("accessToken");
    if (!invoiceId || !accessToken) return;

    const pollInvoice = async () => {
      const url = new URL(`/api/public/invoices/${invoiceId}`, window.location.origin);
      url.searchParams.set("accessToken", accessToken);
      const response = await fetch(url.toString(), { cache: "no-store" });
      if (!response.ok) {
        throw new Error("Failed to check invoice status");
      }
      const data = await response.json();
      setInvoice(data);

      if (data.status === "PAID") {
        if (pollingIntervalRef.current) {
          clearTimeout(pollingIntervalRef.current);
          pollingIntervalRef.current = null;
        }
        setPaymentStatus("success");
        setSubmitting(false);
        setError(null);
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

    void pollInvoice().catch((err) => {
      console.error("Initial payment polling error:", err);
    });

    let attempts = 0;
    const scheduleNextPoll = () => {
      if (attempts >= PAYMENT_POLL_MAX_ATTEMPTS) {
        pollingIntervalRef.current = null;
        return;
      }
      const delay = attempts < 20 ? PAYMENT_POLL_FAST_DELAY_MS : PAYMENT_POLL_SLOW_DELAY_MS;
      pollingIntervalRef.current = setTimeout(runPoll, delay);
    };

    const runPoll = async () => {
      attempts++;

      try {
        const completed = await pollInvoice();
        if (completed) {
          return;
        }
      } catch (err) {
        console.error("Payment polling error:", err, ref);
      }

      scheduleNextPoll();
    };

    scheduleNextPoll();
  }

  // ── Payment handlers ─────────────────────────────────────────────────────────

  async function handleMnoPayment() {
    if (paymentCooldownSeconds > 0) {
      setError(null);
      return;
    }

    if (!selectedMethod || !phoneNumber.trim() || !invoice) {
      setError("Please select a mobile network and enter your phone number");
      return;
    }
    if (!isProviderEnabled(selectedMethod.id)) {
      setError(providerDisabledReason(selectedMethod.id));
      return;
    }

    const cleanedPhone = cleanPhone(phoneNumber);
    if (!PHONE_RULE.test(cleanedPhone)) {
      setError("Please enter a valid phone number (e.g., +255 XXX XXX XXX)");
      return;
    }

    const localRetryAfter = registerPaymentAttempt(invoice.id, cleanedPhone);
    if (localRetryAfter > 0) {
      setPaymentCooldownSeconds(localRetryAfter);
      setPaymentStatus("failed");
      setError(null);
      return;
    }

    setError(null);
    setAuthRequired(false);
    setSubmitting(true);
    setPaymentStatus("pending");
    setPaymentRef(null);
    setRemainingSeconds(PAYMENT_WAIT_SECONDS);

    try {
      const response = await fetch(`/api/payments/azampay/initiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: invoice.id,
          phoneNumber: cleanedPhone,
          provider: selectedMethod.id,
          accessToken: searchParams?.get("accessToken") || undefined,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        if (response.status === 401) {
          setAuthRequired(true);
          setError(null);
          setSubmitting(false);
          setPaymentStatus("failed");
          return;
        }
        const retryAfterHeader = Number(response.headers.get("Retry-After"));
        const retryAfterSeconds = Number(result.retryAfterSeconds || retryAfterHeader || 0);
        const message = formatPaymentError(result.message ?? result.error, retryAfterSeconds);
        if (response.status === 429 && retryAfterSeconds > 0) {
          setPaymentCooldownSeconds(retryAfterSeconds);
          setError(null);
          setSubmitting(false);
          setPaymentStatus("failed");
          return;
        }
        refusal.note(result);
        throw new Error(message);
      }

      // MNO is a USSD push to the phone — the handset is the payment surface.
      // We deliberately ignore any checkoutUrl the API might return; redirecting
      // here would yank the user off the "check your phone" prompt and break the
      // push flow. The status poll + webhook are the source of truth.
      const ref = result.paymentRef || result.transactionId || invoice.paymentRef;
      setPaymentCooldownSeconds(0);
      setPaymentRef(ref);
      startPolling(ref);
    } catch (err: any) {
      setError(formatPaymentError(err));
      setSubmitting(false);
      setPaymentStatus("failed");
    }
  }

  async function handleBankPayment() {
    if (!invoice || !selectedBankCode) {
      setError("Please select a bank");
      return;
    }
    if (!isProviderEnabled(`BANK_${selectedBankCode}`)) {
      setError(providerDisabledReason(`BANK_${selectedBankCode}`));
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
    setAuthRequired(false);
    setSubmitting(true);
    setPaymentStatus("pending");
    setPaymentRef(null);
    setRemainingSeconds(PAYMENT_WAIT_SECONDS);

    try {
      const response = await fetch(`/api/payments/azampay/bank/initiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId:     invoice.id,
          bankCode:      selectedBankCode,
          accountNumber: bankAccountNumber.trim(),
          merchantMobileNumber: cleanedBankMobile,
          otp:           bankOtp.trim(),
          accessToken:   searchParams?.get("accessToken") || undefined,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        if (response.status === 401) {
          setAuthRequired(true);
          setError(null);
          setSubmitting(false);
          setPaymentStatus("failed");
          return;
        }
        refusal.note(result);
        throw new Error(formatPaymentError(result.message ?? result.error));
      }

      const ref = result.paymentRef || result.transactionId;
      setPaymentRef(ref);
      setPaymentCooldownSeconds(0);
      startPolling(ref);
    } catch (err: any) {
      setError(formatPaymentError(err));
      setSubmitting(false);
      setPaymentStatus("failed");
    }
  }

  async function handleCardPayment() {
    if (!invoice) return;
    if (!isProviderEnabled("CARD")) {
      setError(providerDisabledReason("CARD"));
      return;
    }

    setError(null);
    setAuthRequired(false);
    setSubmitting(true);
    setPaymentStatus("pending");

    try {
      const response = await fetch(`/api/payments/coralcommerce/card/initiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId:   invoice.id,
          idempotencyKey: `coral-card-${invoice.id}-${Date.now()}`,
          accessToken: searchParams?.get("accessToken") || undefined,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        if (response.status === 401) {
          setAuthRequired(true);
          setError(null);
          setSubmitting(false);
          setPaymentStatus("failed");
          return;
        }
        refusal.note(result);
        throw new Error(formatPaymentError(result.message ?? result.error));
      }

      if (result.checkoutUrl) {
        // Browser navigates to hosted checkout; callback returns with ?cardReturn=
        window.location.href = result.checkoutUrl;
        return; // keep submitting=true — page is navigating away
      }

      throw new Error("The card page did not open, and nothing was taken. Try again, or pay another way.");
    } catch (err: any) {
      setError(formatPaymentError(err));
      setSubmitting(false);
      setPaymentStatus("failed");
    }
  }

  function chooseChannel(channel: Channel) {
    setPaymentChannel(channel);
    setError(null);
    // What failed belonged to the other way of paying.
    if (paymentStatus === "failed") setPaymentStatus("idle");
  }

  usePaySteps(paymentStatus, { why: refusal.why, refused: searchParams?.get("cardReturn") === "failed", excused: authRequired || paymentCooldownSeconds > 0, gone: Boolean(invoice?.draftAvailability && !invoice.draftAvailability.available) });

  if (loading) return <TicketLoader kind="stay" />;
  if (!invoice) {
    return <PayPage><div className="public-container"><PageProblem what="booking to pay" note={error} back={{ href: "/public/properties", label: "See stays" }} /></div></PayPage>;
  }

  const { event, draftAvailability: draft, property } = invoice, gone = Boolean(draft && !draft.available), paid = paymentStatus === "success";
  // A failure that is only a wait, or a missing account, is said there and not as a failure.
  const status: PaymentStatus = paymentStatus === "failed" && (authRequired || paymentCooldownSeconds > 0) ? "idle" : paymentStatus;
  const guestPhone = invoice.booking.guestPhone && isFullPhone(invoice.booking.guestPhone) ? invoice.booking.guestPhone : null;

  return (
    <PayPage>
      <PayTicket first={{ label: gone ? "Room gone" : "Your stay", Icon: BedDouble, gone }} status={status} bill={<StayBill invoice={invoice} paid={paid} />}>
        {event && !paid && !gone ? <div className={css.hold}><EntryHold event={event} /></div> : null}
        {paid ? (
          <Paid text={`Your payment arrived and ${property.title} is expecting you.`} code={invoice.booking.bookingCode} codeNote="Show this code when you check in" small={invoice.invoiceNumber ? `Invoice ${invoice.invoiceNumber}` : null}
            main={{ href: "/account/bookings", label: "My bookings" }} other={{ href: `/account/bookings?receiptBookingId=${invoice.booking.id}`, label: "View receipt" }}>
            {event?.entries ? (event.state === "FULL"
              ? <Extra Icon={Ticket} title="Your entry money is coming back" text="The last entries had gone when your payment arrived. Your stay is confirmed." link={event.tickets ? { href: event.tickets, label: "See" } : null} />
              : <Extra Icon={Ticket} title={`${entryWord(event.entries)} for ${event.title}`} text="One ticket for each runner." link={event.tickets ? { href: event.tickets, label: "Open tickets" } : null} />) : null}
          </Paid>
        ) : paymentStatus === "pending" ? (
          <PayWaiting fields={fields} seconds={remainingSeconds} all={PAYMENT_WAIT_SECONDS} reference={paymentRef} fallback={guestPhone} />
        ) : gone ? (
          <div className={css.gone} role="alert">
            <h1>This room was just taken</h1><p>{draft?.message || "Please select another room or choose a different property before paying."}</p>
            <p><b>{draft?.availableRooms ?? 0}</b> free of {draft?.requestedRooms ?? 1} you asked for</p>
            <Link href={property.slug ? `/public/properties/${encodeURIComponent(property.slug)}` : "/public/properties"}>Choose another room</Link>
          </div>
        ) : (
          <PayForm fields={fields} status={status} error={isPaymentCooldownMessage(error) ? null : error} blocked={authRequired} busy={submitting} wait={paymentCooldownSeconds} amount={eventMoney(invoice.totalAmount, invoice.currency)} suggested={guestPhone} bookings={{ href: "/account/bookings", label: "My bookings" }}
            onChannel={chooseChannel} onPhone={(phone) => { fields.typePhone(phone); setError(null); }} onPay={{ MNO: handleMnoPayment, BANK: handleBankPayment, CARD: handleCardPayment }} />
        )}
      </PayTicket>
      {authRequired ? <AccountStep next={paymentReturnPath} name={property.title} /> : null}
    </PayPage>
  );
}
