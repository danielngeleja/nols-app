import { Check, Clock3, Wallet, X } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, spacing } from "../theme";
import { rideAt, rideEnd, type RideEnd, type RideListItem, rideWhen } from "../transport";
import { AmountText } from "./AmountText";
import { AppText } from "./AppText";
import { rideFrom, rideTo } from "./RideCard";

const ICONS = { done: Check, cancelled: X, unpaid: Wallet, passed: Clock3 } satisfies Record<RideEnd["kind"], unknown>;

/** One stop on the line of past rides. `month` is given for the first ride of each month. */
export function PastRide({ ride, month, last, onOpen }: { ride: RideListItem; month: string | null; last: boolean; onOpen: () => void }) {
  const end = rideEnd(ride);
  const done = end.kind === "done";
  const Icon = ICONS[end.kind];
  return (
    <View>
      {month ? <AppText accessibilityRole="header" variant="label" weight="bold" style={styles.month}>{month}</AppText> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`${end.words}. Ride to ${rideTo(ride)}, ${rideWhen(rideAt(ride))}`} onPress={onOpen} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <View style={styles.rail}>
          <View style={[styles.mark, done && styles.markDone]}><Icon color={done ? colors.white : colors.mutedText} size={14} strokeWidth={2.4} /></View>
          {last ? null : <View style={styles.line} />}
        </View>
        <View style={styles.words}>
          <View style={styles.pair}>
            <AppText variant="bodySmall" weight="semiBold" numberOfLines={1} style={styles.flex}>{rideTo(ride)}</AppText>
            {ride.amount != null && (done || end.kind === "passed") ? <AmountText amount={ride.amount} variant="label" weight="semiBold" tone={done ? "default" : "muted"} /> : null}
          </View>
          <AppText variant="caption" tone="muted" numberOfLines={1}>{`From ${rideFrom(ride)}`}</AppText>
          <View style={styles.pair}>
            <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>{rideWhen(rideAt(ride))}</AppText>
            <AppText variant="caption" weight="semiBold" tone={done ? "primary" : "muted"}>{end.words}</AppText>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  month: { paddingTop: spacing[3], paddingBottom: spacing[2] },
  row: { flexDirection: "row", gap: spacing[3] },
  pressed: { backgroundColor: colors.brand[50] },
  rail: { width: 28, alignItems: "center" },
  mark: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.brand[200], alignItems: "center", justifyContent: "center", backgroundColor: colors.card },
  markDone: { borderColor: colors.primary, backgroundColor: colors.primary },
  line: { flex: 1, width: 2, backgroundColor: colors.brand[100] },
  words: { flex: 1, minWidth: 0, gap: 1, paddingTop: 3, paddingBottom: spacing[4] },
  pair: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  flex: { flex: 1, minWidth: 0 }
});
