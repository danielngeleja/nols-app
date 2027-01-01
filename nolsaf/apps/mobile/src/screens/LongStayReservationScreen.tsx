import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CalendarDays, ChevronRight, PackageOpen } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AppButton, AppText, CalendarRangeSheet, SafeScreen, ScreenHeader } from "../components";
import { OWN } from "../components/FurnitureLine";
import { StayPrice } from "../components/DisplayPrice";
import { MonthRing } from "../components/MonthRing";
import { RootStackParamList } from "../navigation/types";
import { quoteStay, requestStay, StayQuote } from "../properties/longStayApi";
import { formatStayDay, isStayDay, stayDateWindow } from "../properties/longStayDates";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "LongStayReservation">;

export function LongStayReservationScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  const { property, title, availableFrom, minTermMonths, maxTermMonths, roomCode, brings } = route.params;
  const { first, last } = stayDateWindow(availableFrom);
  const max = Math.max(minTermMonths, maxTermMonths ?? 24);
  const [day, setDay] = useState(first);
  const [term, setTerm] = useState(minTermMonths);
  const [calendar, setCalendar] = useState(false);
  /** The price of one lease length. Another length is another price. */
  const [priced, setPriced] = useState<{ term: number; quote: StayQuote } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const quote = priced?.term === term ? priced.quote : null;
  const valid = isStayDay(day) && day >= first && day <= last;

  // The price follows the ring, once the finger has settled.
  useEffect(() => {
    if (!token) return;
    let live = true;
    setFailed(false);
    const timer = setTimeout(() => {
      quoteStay(token, property, term, roomCode).then(({ quote }) => {
        if (live) setPriced({ term, quote });
      }).catch((failure) => {
        if (!live) return;
        setFailed(true);
        setError(failure instanceof Error ? failure.message : "The price could not be shown. Try again.");
      });
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [attempt, property, roomCode, term, token]);

  async function ask() {
    if (!token || !valid || !quote || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await requestStay(token, { property, moveInDate: day, termMonths: term, roomCode, quoteVersion: quote.quoteVersion });
      navigation.replace("LongStayBooking", { ref: result.ref });
    } catch (failure) {
      // The rent or the dates moved: show the new costs before asking again.
      if ((failure as { status?: number }).status === 409) { setPriced(null); setAttempt((n) => n + 1); }
      setError(failure instanceof Error ? failure.message : "Could not continue. Try again.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <SafeScreen contentStyle={styles.page}>
      <ScreenHeader title="Your time here" subtitle={title} onBack={() => navigation.goBack()} />
      <MonthRing moveIn={day} term={term} min={minTermMonths} max={max} disabled={busy} onChange={(next) => { setTerm(next); setError(""); }} />
      <Pressable accessibilityRole="button" accessibilityLabel={`Move in on ${formatStayDay(day)}. Change the day`} disabled={busy || first > last} onPress={() => setCalendar(true)} style={styles.day}>
        <CalendarDays size={20} color={colors.primary} />
        <AppText variant="bodySmall" tone="muted" style={styles.flex}>Move in on <AppText variant="bodySmall" weight="semiBold">{formatStayDay(day)}</AppText></AppText>
        <ChevronRight size={18} color={colors.primary} />
      </Pressable>
      <View accessibilityLiveRegion="polite" style={styles.money}>
        <Row label="Today"><AppText variant="bodySmall" weight="bold" tone="success">Nothing</AppText></Row>
        <Row label="After you both sign" note="Rent and our service fee, to NoLSAF"><Amount quote={quote} amount={quote?.bookingAmount} /></Row>
        {!quote || quote.balanceDue > 0 ? <Row label="When you get the keys" note="The rest of the first rent, to the landlord"><Amount quote={quote} amount={quote?.balanceDue} /></Row> : null}
        {quote && quote.upfrontMonths < term ? <Row label={`From month ${quote.upfrontMonths + 1}`} note="Each month, to the landlord"><Amount quote={quote} amount={quote.monthlyRent} /></Row> : null}
      </View>
      {brings?.length ? (
        <View style={styles.brings}>
          <PackageOpen size={20} color={OWN} />
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="semiBold" style={{ color: OWN }}>You bring</AppText>
            <AppText variant="label" tone="muted">{brings.join(", ")}</AppText>
          </View>
        </View>
      ) : null}
      <AppText variant="label" tone="muted">If the home asks for a deposit, the lease shows it before you sign.</AppText>
      {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
      {failed && !quote
        ? <AppButton title="Show the price again" onPress={() => { setError(""); setAttempt((n) => n + 1); }} />
        : <AppButton title="Ask the landlord" disabled={!token || !valid || !quote} loading={busy} onPress={() => void ask()} />}
      <CalendarRangeSheet visible={calendar} mode="single" title="The day you move in" checkIn={day} checkOut=""
        minimumDate={first} maximumDate={last} onClose={() => setCalendar(false)}
        onApply={(value) => { setDay(value); setError(""); setCalendar(false); }} />
    </SafeScreen>
  );
}

function Row({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="medium">{label}</AppText>
        {note ? <AppText variant="label" tone="muted">{note}</AppText> : null}
      </View>
      {children}
    </View>
  );
}

function Amount({ quote, amount }: { quote: StayQuote | null; amount?: number }) {
  if (!quote || amount == null) return <View accessibilityLabel="Loading the price" style={styles.wait} />;
  return <StayPrice amount={amount} currency={quote.currency} showSettlementNote={false} variant="bodySmall" weight="bold" />;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  page: { gap: spacing[4] },
  day: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm, backgroundColor: colors.card },
  brings: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  money: { gap: spacing[3] },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingBottom: spacing[3], borderBottomWidth: 1, borderColor: colors.brand[100] },
  wait: { width: 92, height: 14, borderRadius: 4, backgroundColor: colors.brand[100] }
});
