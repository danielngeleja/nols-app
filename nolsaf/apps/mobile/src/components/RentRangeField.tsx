import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { RENT_TOP, rentWords, type RentCurrency } from "../properties/rentRange";
import { colors, fonts } from "../theme";
import { AppText } from "./AppText";
import { PriceRangeSlider } from "./PriceRangeSlider";

type Props = {
  /** As typed; empty is no limit. */
  low: string;
  high: string;
  currency?: RentCurrency;
  onLow: (text: string) => void;
  onHigh: (text: string) => void;
  onCurrency: (currency?: RentCurrency) => void;
  /** Sorting by rent needs a currency, so it cannot be switched off. */
  needsCurrency: boolean;
  /** Only the currency is asked. */
  currencyOnly?: boolean;
};

const amount = (text: string) => Number(text.replace(/,/g, "")) || undefined;

/** The rent in words over one slider; an exact amount can be typed under each end. */
export function RentRangeField({ low, high, currency, onLow, onHigh, onCurrency, needsCurrency, currencyOnly }: Props) {
  const top = RENT_TOP[currency ?? "TZS"];
  const lowest = amount(low) ?? 0, highest = amount(high) ?? top;
  const settle = () => { if (!currency) onCurrency("TZS"); };

  return (
    <View>
      <View style={styles.head}>
        <AppText accessibilityLiveRegion="polite" variant="body" weight="semiBold" style={styles.flex}>
          {currencyOnly ? "Rent currency" : rentWords(amount(low), amount(high), currency ?? (low || high ? "TZS" : undefined))}
        </AppText>
        {(["TZS", "USD"] as const).map((value) => {
          const on = currency === value;
          return (
            <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onCurrency(on && !needsCurrency ? undefined : value)} style={styles.currency}>
              <View style={[styles.under, on && styles.underOn]}>
                <AppText variant="label" weight={on ? "semiBold" : "medium"} tone={on ? "primary" : "muted"}>{value}</AppText>
              </View>
            </Pressable>
          );
        })}
      </View>
      {currencyOnly ? null : (
        <>
          <PriceRangeSlider quiet min={0} max={top} valueMin={lowest} valueMax={highest} onChange={(lo, hi) => {
            settle();
            // Only the end that moved changes, so an exact typed amount at the other end stays.
            if (lo !== lowest) onLow(lo <= 0 ? "" : String(lo));
            if (hi !== highest) onHigh(hi >= top ? "" : String(hi));
          }} />
          <View style={styles.amounts}>
            <TextInput accessibilityLabel="Lowest monthly rent" placeholder="Lowest" placeholderTextColor={colors.softText} keyboardType="decimal-pad" maxLength={16}
              value={low} onChangeText={(text) => { settle(); onLow(text); }} style={styles.amount} />
            <TextInput accessibilityLabel="Highest monthly rent" placeholder="Highest" placeholderTextColor={colors.softText} keyboardType="decimal-pad" maxLength={16}
              value={high} onChangeText={(text) => { settle(); onHigh(text); }} style={[styles.amount, styles.right]} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 4 },
  currency: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  under: { borderBottomWidth: 2, borderColor: "transparent", paddingVertical: 3 },
  underOn: { borderColor: colors.primary },
  amounts: { flexDirection: "row", justifyContent: "space-between", gap: 16 },
  amount: { flex: 1, minHeight: 40, paddingHorizontal: 0, paddingVertical: 0, color: colors.ink, fontSize: 13, fontFamily: fonts.medium },
  right: { textAlign: "right" }
});
