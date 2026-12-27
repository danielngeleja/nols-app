import { ArrowRight, CalendarDays, Moon, RotateCw, Tags } from "lucide-react-native";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { convertFromTzs, formatCurrency, useCurrency } from "../currency";
import { barDay, barNights, barWords, stayBarState } from "../properties";
import { colors } from "../theme";
import { AmountText } from "./AmountText";
import { AppText } from "./AppText";

type StayBookingBarProps = {
  checkIn: string;
  checkOut: string;
  /** Rooms left on those dates: undefined before asking, null when the answer did not come. */
  left: number | null | undefined;
  loading: boolean;
  /** What the guest pays for one night, or null when the price is on request. */
  pricePerNight: number | null;
  currency: string;
  sells: "place" | "unit" | "room";
  discount?: string | null;
  onPickDates: () => void;
  onRetry: () => void;
  onBook: () => void;
};

const SELLS = { place: { what: "entire place", book: "Book place" }, unit: { what: "whole unit", book: "Book unit" }, room: { what: "one room", book: "Book room" } };

/**
 * Dates, price and the one thing to do next, as a single piece. The button is
 * always the next step: pick dates, book, choose other dates or ask again.
 */
export function StayBookingBar({ checkIn, checkOut, left, loading, pricePerNight, currency, sells, discount, onPickDates, onRetry, onBook }: StayBookingBarProps) {
  const state = stayBarState(checkIn, checkOut, loading, left);
  const nights = state === "none" ? 1 : barNights(checkIn, checkOut);
  // A total only for a stay that can be booked; the review page multiplies the same way.
  const whole = state === "free" || state === "checking";
  const amount = pricePerNight == null ? null : Math.round(pricePerNight * (whole ? nights : 1) * 100) / 100;
  const { what, book } = SELLS[sells];
  const taken = state === "taken";
  const next = {
    none: { label: "Pick dates", Icon: CalendarDays, act: onPickDates },
    checking: { label: "Checking", Icon: null, act: undefined },
    free: { label: book, Icon: ArrowRight, act: onBook },
    taken: { label: "Other dates", Icon: CalendarDays, act: onPickDates },
    unknown: { label: "Try again", Icon: RotateCw, act: onRetry }
  }[state];
  const words = barWords(state, nights, left, sells === "place");

  return (
    <View style={styles.bar}>
      <Pressable accessibilityRole="button" onPress={onPickDates} style={({ pressed }) => [styles.dates, pressed && styles.datesPressed]}
        accessibilityLabel={state === "none" ? "Pick your dates" : `Arrive ${barDay(checkIn)}, leave ${barDay(checkOut)}, ${words}. Change dates`}>
        <View>
          <AppText variant="caption" tone="muted">Arrive</AppText>
          <AppText variant="bodySmall" weight="semiBold" numberOfLines={1} maxFontSizeMultiplier={1.15}>{barDay(checkIn)}</AppText>
        </View>
        <View style={styles.middle}>
          <View style={[styles.line, state === "free" && styles.lineFree, taken && styles.lineTaken]} />
          <View accessibilityLiveRegion="polite" style={[styles.nights, state === "free" && styles.nightsFree, taken && styles.nightsTaken]}>
            {taken || state === "unknown" ? null : <Moon color={state === "free" ? colors.white : colors.primary} size={12} />}
            <AppText variant="caption" weight="medium" numberOfLines={1} maxFontSizeMultiplier={1.1} tone={state === "free" ? "inverse" : "primary"} style={taken && styles.takenText}>{words}</AppText>
          </View>
        </View>
        <View style={styles.end}>
          <AppText variant="caption" tone="muted">Leave</AppText>
          <AppText variant="bodySmall" weight="semiBold" numberOfLines={1} maxFontSizeMultiplier={1.15}>{barDay(checkOut)}</AppText>
        </View>
      </Pressable>

      <View style={styles.pay}>
        <View style={styles.price}>
          {amount == null ? (
            <AppText variant="bodySmall" weight="semiBold" tone="muted">Price on request</AppText>
          ) : (
            <Price amount={amount} currency={currency} per={whole && nights > 1 ? `for ${nights} nights` : "a night"} what={taken ? "Not free for these dates" : state === "unknown" ? "We could not check these dates" : what} sayTzs={!taken && state !== "unknown"} />
          )}
          {discount ? <View style={styles.discount}><Tags color={colors.success} size={11} /><AppText variant="caption" weight="semiBold" tone="success">{discount}</AppText></View> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !next.act, busy: state === "checking" }} disabled={!next.act} onPress={next.act}
          style={({ pressed }) => [styles.go, pressed && styles.goPressed]}>
          {next.Icon ? null : <ActivityIndicator color={colors.white} size="small" />}
          <AppText variant="bodySmall" weight="semiBold" tone="inverse" numberOfLines={1} maxFontSizeMultiplier={1.15}>{next.label}</AppText>
          {next.Icon ? <next.Icon color={colors.white} size={16} /> : null}
        </Pressable>
      </View>
    </View>
  );
}

/** The traveller's own currency large; the TZS under it is what is charged. */
function Price({ amount, currency, per, what, sayTzs }: { amount: number; currency: string; per: string; what: string; sayTzs: boolean }) {
  const { currency: shown, tzsPerUnit } = useCurrency();
  const inTzs = currency.toUpperCase() === "TZS";
  const converted = inTzs && shown !== "TZS" ? convertFromTzs(amount, shown, tzsPerUnit) : null;
  const under = converted != null && sayTzs ? `${formatCurrency(amount, "TZS")}, ${what}` : what.charAt(0).toUpperCase() + what.slice(1);
  return (
    <>
      <View style={styles.amount}>
        {inTzs
          ? <AppText variant="titleSm" weight="bold" tone="primary">{converted != null ? formatCurrency(converted, shown) : formatCurrency(amount, "TZS")}</AppText>
          : <AmountText amount={amount} currency={currency} variant="titleSm" weight="bold" tone="primary" />}
        <AppText variant="caption" tone="muted">{per}</AppText>
      </View>
      <AppText variant="caption" tone="muted">{under}</AppText>
    </>
  );
}

const styles = StyleSheet.create({
  bar: { overflow: "hidden", borderWidth: 1, borderColor: "#d3e4de", borderRadius: 10, backgroundColor: colors.white },
  dates: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 12, paddingVertical: 9 },
  datesPressed: { backgroundColor: "#f1f9f6" },
  middle: { flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center" },
  line: { position: "absolute", left: 0, right: 0, height: 2, backgroundColor: "#d3e4de" },
  lineFree: { backgroundColor: colors.primary },
  lineTaken: { backgroundColor: "#e0a58c" },
  nights: { maxWidth: "94%", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: "#a9dcca", borderRadius: 6, backgroundColor: colors.white },
  nightsFree: { borderColor: colors.primary, backgroundColor: colors.primary },
  nightsTaken: { borderColor: "#e0a58c" },
  takenText: { color: "#96482a" },
  end: { alignItems: "flex-end" },
  pay: { flexDirection: "row", alignItems: "stretch", borderTopWidth: 1, borderTopColor: "#dcebe6" },
  price: { flex: 1, minWidth: 0, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 9 },
  amount: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  discount: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  go: { minWidth: 118, minHeight: 58, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 14, backgroundColor: colors.primary },
  goPressed: { backgroundColor: colors.primaryDark }
});
