import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useRef, useState } from "react";

import { useAuth } from "../auth";
import { AppButton, AppCard, AppInput, AppStack, AppText, CalendarRangeSheet, SafeScreen, ScreenHeader } from "../components";
import { StayPrice } from "../components/DisplayPrice";
import { RootStackParamList } from "../navigation/types";
import { quoteStay, requestStay, StayQuote } from "../properties/longStayApi";
import { formatStayDay, isStayDay, stayDateWindow } from "../properties/longStayDates";

type Props = NativeStackScreenProps<RootStackParamList, "LongStayReservation">;

export function LongStayReservationScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  const { property, title, availableFrom, minTermMonths, maxTermMonths } = route.params;
  const { first, last } = stayDateWindow(availableFrom);
  const max = maxTermMonths ?? 24;
  const [day, setDay] = useState(first);
  const [term, setTerm] = useState(String(minTermMonths));
  const [calendar, setCalendar] = useState(false);
  const [quote, setQuote] = useState<StayQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const termMonths = Number(term);
  const valid = isStayDay(day) && day >= first && day <= last
    && /^\d+$/.test(term) && termMonths >= minTermMonths && termMonths <= max;

  async function submit() {
    if (!token || !valid || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      if (!quote) {
        const result = await quoteStay(token, property, termMonths);
        setQuote(result.quote);
        return;
      }
      const result = await requestStay(token, { property, moveInDate: day, termMonths });
      navigation.replace("LongStayBooking", { ref: result.ref });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not continue. Try again.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <SafeScreen>
      <AppStack gap={4}>
        <ScreenHeader title="Move-in and lease" subtitle={title} onBack={() => navigation.goBack()} />
        <AppCard>
          <AppStack gap={3}>
            <AppText variant="caption" weight="bold">Move-in date</AppText>
            <AppButton variant="secondary" title={formatStayDay(day)} onPress={() => setCalendar(true)} disabled={busy || first > last} />
            <AppInput label={max === minTermMonths ? "Lease length (months)" : `Lease length (months, ${minTermMonths}–${max})`}
              value={term} keyboardType="number-pad" maxLength={2} editable={!busy && max !== minTermMonths}
              onChangeText={(value) => { setTerm(value); setQuote(null); setError(""); }} />
          </AppStack>
        </AppCard>
        {quote ? (
          <AppCard>
            <AppStack gap={2}>
              <AppText variant="titleSm" weight="bold">Your rental quote</AppText>
              <QuoteAmount label="Monthly rent" amount={quote.monthlyRent} currency={quote.currency} />
              <QuoteAmount label="First rent payment and service fee, after signing" amount={quote.bookingAmount} currency={quote.currency} />
              <QuoteAmount label="Remaining upfront rent paid to the landlord" amount={quote.balanceDue} currency={quote.currency} />
              <AppText variant="caption" tone="muted">Any refundable security deposit is shown in the lease.</AppText>
            </AppStack>
          </AppCard>
        ) : null}
        <AppText variant="bodySmall" tone="muted">The landlord reviews your request. You pay after both of you sign the lease.</AppText>
        {error ? <AppText tone="danger" accessibilityRole="alert">{error}</AppText> : null}
        <AppButton title={quote ? "Send reservation request" : "Review costs"} disabled={!token || !valid} loading={busy} onPress={() => void submit()} />
      </AppStack>
      <CalendarRangeSheet visible={calendar} mode="single" title="Choose move-in" checkIn={day} checkOut=""
        minimumDate={first} maximumDate={last} onClose={() => setCalendar(false)}
        onApply={(value) => { setDay(value); setQuote(null); setError(""); setCalendar(false); }} />
    </SafeScreen>
  );
}

function QuoteAmount({ label, amount, currency }: { label: string; amount: number; currency: string }) {
  return (
    <AppStack gap={1}>
      <AppText variant="caption" tone="muted">{label}</AppText>
      <StayPrice amount={amount} currency={currency} showSettlementNote={false} variant="body" weight="bold" />
    </AppStack>
  );
}
